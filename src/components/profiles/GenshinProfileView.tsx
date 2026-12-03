import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  Compass,
  Copy,
  RefreshCw,
} from "../icons";
import { cn } from "../../lib/utils";
import { halcyonToast } from "../../lib/halcyonToast";
import {
  collapseRevealVariants,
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
} from "../../lib/buildRating";
import {
  fetchHoyoCharacterDetail,
  type EndgameModeEntry,
  type HoyoCharacter,
  type HoyoMiniAvatar,
  type HoyoProfile,
} from "../../lib/tauri";
import { MaskedUid } from "../AccountConnectPrimitives";
import { DotMatrixBar } from "../DotMatrixBar";
import { type SelectOption } from "../HalcyonSelect";
import { PixelLoader } from "../PixelLoader";
import { SegmentedControl } from "../SegmentedControl";
import { GenshinElementIcon } from "./GameElementIcons";
import {
  AsciiHalftoneAccent,
  CORNER_DITHER_BR_MASK,
  CORNER_DITHER_TR_MASK,
  DotMatrixIncomeLedger,
  DossierMetricValue,
  EndgameClearDrawer,
  EndgameSquadStrip,
  InspectorPagerControls,
  PortraitFrame,
  ProfileDitherOverlay,
  ProfileTabPanel,
  ProfileTabs,
  ProgressionPips,
  RosterToolbar,
  SafeIcon,
  getDistinctSubtitle,
  getGenshinElementPalette,
  getInteractiveCardStyle,
  hashProfileDitherOffset,
  openProfileExternal,
  useTabDirection,
  type EndgameCycleItem,
  type EndgameSquadMember,
  type ProfileTabOption,
  type RosterFilterGroup,
} from "./ProfilePrimitives";

const GI_ELEMENTS = [
  "Pyro",
  "Hydro",
  "Anemo",
  "Electro",
  "Dendro",
  "Cryo",
  "Geo",
] as const;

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
type GiRosterSort =
  | "level"
  | "rarity"
  | "constellation"
  | "friendship"
  | "name";
const GI_TAB_ORDER: readonly GiTab[] = ["overview", "characters", "world"];

function isTravelerUnit(ch: HoyoCharacter): boolean {
  if (ch.id === 10000005 || ch.id === 10000007) return true;
  const lo = ch.name.trim().toLowerCase();
  return lo === "traveler" || lo === "aether" || lo === "lumine";
}

function getGiPieceCvColor(cv: number): string {
  if (cv >= 40) return "#efd28d";
  if (cv >= 30) return "var(--gi-geo)";
  if (cv >= 20) return "var(--tone-success)";
  return "var(--text-muted)";
}

function getGiPieceCvTierName(cv: number): string {
  if (cv >= 40) return "Exceptional";
  if (cv >= 30) return "High";
  if (cv >= 20) return "Solid";
  return "Standard";
}

function getGiBuildCvColor(cv: number): string {
  if (cv >= 210) return "#efd28d";
  if (cv >= 175) return "var(--gi-geo)";
  if (cv >= 130) return "var(--tone-success)";
  return "var(--text-muted)";
}

function classifyGiSubstat(
  name: string,
  value: string
): "crit" | "useful" | "flat" {
  if (classifyCritStat(name) !== null) return "crit";
  const lo = name.trim().toLowerCase();
  if (
    lo === "energy recharge" ||
    lo === "er" ||
    lo === "elemental mastery" ||
    lo === "em"
  ) {
    return "useful";
  }
  const isPercent = name.includes("%") || value.trim().endsWith("%");
  if (
    lo === "hp" ||
    lo === "hp%" ||
    lo === "max hp" ||
    lo === "flat hp" ||
    lo === "atk" ||
    lo === "atk%" ||
    lo === "attack" ||
    lo === "flat atk" ||
    lo === "def" ||
    lo === "def%" ||
    lo === "defense" ||
    lo === "flat def"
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
  if (
    lo === "crit dmg" ||
    lo === "critical dmg" ||
    lo === "crit damage" ||
    lo === "critical damage"
  ) {
    return "CRIT DMG";
  }
  if (lo === "atk" || lo === "attack" || lo === "atk%" || lo === "flat atk") {
    return isPercent ? "ATK%" : "Flat ATK";
  }
  if (lo === "hp" || lo === "max hp" || lo === "hp%" || lo === "flat hp") {
    return isPercent ? "HP%" : "Flat HP";
  }
  if (lo === "def" || lo === "defense" || lo === "def%" || lo === "flat def") {
    return isPercent ? "DEF%" : "Flat DEF";
  }
  return trimmed;
}

function shortenGiStatLabel(raw: string): string {
  const trimmed = raw.trim();
  const lo = trimmed.toLowerCase();
  if (lo === "energy recharge" || lo === "er") return "ER";
  if (lo === "elemental mastery" || lo === "em") return "EM";
  if (lo === "crit rate" || lo === "critical rate") return "CRIT Rate";
  if (
    lo === "crit dmg" ||
    lo === "critical dmg" ||
    lo === "crit damage" ||
    lo === "critical damage"
  ) {
    return "CRIT DMG";
  }
  if (lo === "healing bonus") return "Healing";
  if (lo === "incoming healing bonus") return "Inc. Healing";
  if (lo === "shield strength") return "Shield Str.";
  if (lo === "cd reduction") return "CD Red.";
  if (/\bdmg\s+bonus$/i.test(trimmed)) {
    return trimmed.replace(/\s+bonus$/i, "");
  }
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
  switch (slot) {
    case 1:
      return "Flower";
    case 2:
      return "Plume";
    case 3:
      return "Sands";
    case 4:
      return "Goblet";
    case 5:
      return "Circlet";
    default: {
      const lo = slotName.trim().toLowerCase();
      if (lo.includes("flower")) return "Flower";
      if (lo.includes("plume") || lo.includes("feather")) return "Plume";
      if (lo.includes("sands")) return "Sands";
      if (lo.includes("goblet")) return "Goblet";
      if (lo.includes("circlet")) return "Circlet";
      return slotName;
    }
  }
}

function parseNumericStat(raw: string): number {
  const cleaned = raw.replace(/,/g, "").replace(/[%,+\s]/g, "");
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function formatStatBreakdownTitle(st: HoyoCharacter["stats"][number]): string {
  if (st.base && st.bonus && st.bonus !== "0" && st.bonus !== "+0") {
    const bonusStr =
      st.bonus.startsWith("+") || st.bonus.startsWith("-")
        ? st.bonus
        : `+${st.bonus}`;
    return `${st.name}: ${st.total} (${st.base} ${bonusStr})`;
  }
  return `${st.name}: ${st.total}`;
}

interface GiCoreKpiEntry {
  stat: HoyoCharacter["stats"][number];
  label: string;
  priority: number;
  tone: "crit" | "dmg" | "neutral";
}

/**
 * Naturally prioritizes Genshin combat stats per character archetype:
 * - Crit-built DPS/Sub-DPS: CRIT Rate, CRIT DMG, natural scaling stat (DEF/HP/EM/ATK), then Own-Element DMG / ER.
 * - Pure EM or HP support builds (low crit investment): EM/HP + ER ahead of base 5%/50% crit.
 */
function sortGiCombatStats(ch: HoyoCharacter): GiCoreKpiEntry[] {
  const charEl = ch.element.trim().toLowerCase();
  let crVal = 0;
  let cdVal = 0;
  let atkVal = 0;
  let hpVal = 0;
  let defVal = 0;
  let emVal = 0;
  let erVal = 0;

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
  const prefersHp =
    !prefersDef && (hpVal >= 28000 || (hpVal >= 24000 && atkVal < 1700));
  const prefersEm = !prefersDef && !prefersHp && emVal >= 450 && atkVal < 1750;
  const highEr = erVal >= 175;

  const entries: GiCoreKpiEntry[] = [];
  for (const st of ch.stats) {
    const lo = st.name.trim().toLowerCase();
    if (lo.includes("stamina")) continue;
    const num = parseNumericStat(st.total);
    if (num <= 0) continue;

    const critKind = classifyCritStat(st.name);
    if (critKind === "cr") {
      entries.push({
        stat: st,
        label: "CRIT Rate",
        priority: isPureEmSupport || isPureHpSupport ? 6 : 1,
        tone: "crit",
      });
    } else if (critKind === "cd") {
      entries.push({
        stat: st,
        label: "CRIT DMG",
        priority: isPureEmSupport || isPureHpSupport ? 6.5 : 2,
        tone: "crit",
      });
    } else if (lo === "elemental mastery" || lo === "em") {
      entries.push({
        stat: st,
        label: "EM",
        priority: isPureEmSupport ? 1 : prefersEm ? 3 : emVal >= 220 ? 4.4 : 7,
        tone: "neutral",
      });
    } else if (lo === "max hp" || lo === "hp") {
      entries.push({
        stat: st,
        label: "Max HP",
        priority: isPureHpSupport ? 1 : prefersHp ? 3 : 5.2,
        tone: "neutral",
      });
    } else if (lo === "def" || lo === "defense") {
      entries.push({
        stat: st,
        label: "DEF",
        priority: prefersDef ? 3 : 7.5,
        tone: "neutral",
      });
    } else if (lo === "atk" || lo === "attack") {
      entries.push({
        stat: st,
        label: "ATK",
        priority: !prefersDef && !prefersHp && !prefersEm && !isPureEmSupport && !isPureHpSupport ? 3 : 5.4,
        tone: "neutral",
      });
    } else if (/\bdmg(\s+bonus)?$/i.test(lo)) {
      const matchesOwnElement = charEl.length > 0 && lo.includes(charEl);
      entries.push({
        stat: st,
        label: shortenGiStatLabel(st.name),
        priority: matchesOwnElement ? 4 : 5.8,
        tone: "dmg",
      });
    } else if (lo === "energy recharge" || lo === "er") {
      entries.push({
        stat: st,
        label: "ER",
        priority:
          isPureEmSupport || isPureHpSupport
            ? 2
            : highEr
            ? 4.2
            : 4.8,
        tone: "neutral",
      });
    } else if (lo === "healing bonus") {
      entries.push({
        stat: st,
        label: "Healing",
        priority: isPureHpSupport ? 3 : 7.2,
        tone: "neutral",
      });
    } else {
      entries.push({
        stat: st,
        label: shortenGiStatLabel(st.name),
        priority: 8,
        tone: "neutral",
      });
    }
  }

  return entries.sort((a, b) => a.priority - b.priority);
}

interface CritRatioInsight {
  crText: string;
  cdText: string;
  ratioText: string;
  balanced: boolean;
  cue: string | null;
  tooltip: string;
}

function computeGiCritInsight(
  stats: HoyoCharacter["stats"]
): CritRatioInsight | null {
  let crStat: HoyoCharacter["stats"][number] | null = null;
  let cdStat: HoyoCharacter["stats"][number] | null = null;
  for (const st of stats) {
    const kind = classifyCritStat(st.name);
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
  const balanced = isCapped
    ? cd >= 140
    : cr >= 45 && ratio >= 1.7 && ratio <= 2.35;
  const cue = isCapped
    ? "CR capped"
    : balanced
    ? "Near 1:2"
    : cr >= 15 && cr < 85 && ratio > 2.4
    ? "CR-light"
    : cr >= 50 && ratio < 1.65
    ? "CD-light"
    : null;
  const tooltip = isCapped
    ? `Crit Ratio 1 : ${ratioText} (${crStat.total} CR / ${cdStat.total} CD · CRIT Rate at cap)`
    : `Crit Ratio 1 : ${ratioText} (${crStat.total} CR / ${cdStat.total} CD · ideal ~1 : 2.0)`;

  return {
    crText: crStat.total,
    cdText: cdStat.total,
    ratioText,
    balanced,
    cue,
    tooltip,
  };
}

function buildGiDiscordSummary(
  ch: HoyoCharacter,
  substatCv: number,
  crit: CritRatioInsight | null
): string {
  const parts: string[] = [`${ch.name} C${ch.rank} Lv.${ch.level}`];
  if (ch.weapon) {
    parts.push(`${ch.weapon.name} R${ch.weapon.refinement}`);
  }
  if (crit) {
    parts.push(`${crit.crText} CR / ${crit.cdText} CD`);
  }
  if (ch.set_bonuses.length > 0) {
    const sets = ch.set_bonuses
      .map((sb) => `${sb.count >= 4 ? 4 : sb.count >= 2 ? 2 : sb.count}pc ${sb.name}`)
      .join(" + ");
    if (sets) parts.push(sets);
  }
  const combatSkills = ch.skills.slice(0, 3);
  if (combatSkills.length > 0 && combatSkills.some((s) => s.level > 0)) {
    parts.push(`Talents ${combatSkills.map((s) => s.level).join("/")}`);
  }
  if (substatCv > 0) {
    parts.push(`${substatCv.toFixed(1)} CV`);
  }
  return parts.join(" · ");
}

function formatCompactEndgameTimer(
  endUnix: number,
  isPrevious?: boolean
): {
  label: string;
  tone: "calm" | "amber" | "crimson";
} {
  if (isPrevious) {
    if (!endUnix || endUnix <= 0) {
      return { label: "Previous cycle", tone: "calm" };
    }
    try {
      const dt = new Date(endUnix * 1000);
      return {
        label: `Ended ${dt.toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
        })}`,
        tone: "calm",
      };
    } catch {
      return { label: "Previous cycle", tone: "calm" };
    }
  }
  if (!endUnix || endUnix <= 0) {
    return { label: "Active", tone: "calm" };
  }
  const diff = Math.max(0, endUnix - Math.floor(Date.now() / 1000));
  if (diff <= 0) {
    return { label: "Resetting", tone: "crimson" };
  }
  const days = Math.floor(diff / 86400);
  const hrs = Math.floor((diff % 86400) / 3600);
  const mins = Math.floor((diff % 3600) / 60);
  const tone: "calm" | "amber" | "crimson" =
    diff < 12 * 3600 ? "crimson" : diff < 48 * 3600 ? "amber" : "calm";
  if (days >= 2) {
    return { label: `${days}d left`, tone };
  }
  if (days === 1) {
    return { label: hrs > 0 ? `1d ${hrs}h left` : "1d left", tone };
  }
  if (hrs > 0) {
    return { label: `${hrs}h left`, tone };
  }
  return { label: `${Math.max(1, mins)}m left`, tone };
}

const GI_PORTRAIT_DEFAULT_FOCAL = "50% 14%";
/**
 * Empirically audited `object-position` overrides for Genshin 5:4 full-body
 * portraits whose upper body / head sits off-center due to asymmetric poses,
 * companions, or sweeping outfits.
 */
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

function getGenshinPortraitFocal(id: number): string {
  return GI_PORTRAIT_FOCAL_OVERRIDES[id] ?? GI_PORTRAIT_DEFAULT_FOCAL;
}

function toGiSquadMembers(avatars: HoyoMiniAvatar[]): EndgameSquadMember[] {
  return avatars.map((av) => ({
    id: av.id,
    name: av.name || `Lv. ${av.level}`,
    iconUrl: av.icon_url,
    badge:
      av.rank != null
        ? `C${av.rank}`
        : av.level > 0
        ? `Lv.${av.level}`
        : null,
    accentColor: av.element
      ? getGenshinElementPalette(av.element).bright
      : undefined,
    rarity: av.rarity,
  }));
}

function getRegionElement(name: string): string {
  const k = name.trim().toLowerCase();
  if (k.includes("mondstadt") || k.includes("windrest")) return "Anemo";
  if (k.includes("liyue") || k.includes("chenyu") || k.includes("chasm")) return "Geo";
  if (k.includes("inazuma") || k.includes("enkanomiya") || k.includes("temple of space")) {
    return "Electro";
  }
  if (k.includes("sumeru")) return "Dendro";
  if (k.includes("fontaine") || k.includes("sea of bygone")) return "Hydro";
  if (k.includes("natlan") || k.includes("ancient sacred mountain")) return "Pyro";
  if (k.includes("nod-krai") || k.includes("snezhnaya") || k.includes("dragonspine")) {
    return "Cryo";
  }
  return "Geo";
}

function getRegionAccent(name: string): string {
  return getGenshinElementPalette(getRegionElement(name)).cssVar;
}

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
    src && failedSrc !== src
      ? src
      : fallbackIconUrl && failedFallback !== fallbackIconUrl
      ? fallbackIconUrl
      : null;

  if (activeSrc) {
    return (
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[#131215]">
        <img
          src={activeSrc}
          alt={name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => {
            if (activeSrc === src) setFailedSrc(src ?? null);
            else setFailedFallback(fallbackIconUrl ?? null);
          }}
          className="h-6 w-6 object-contain"
        />
      </div>
    );
  }

  return (
    <div
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)]"
      style={{
        backgroundColor: `color-mix(in srgb, ${accent} 14%, #131215)`,
      }}
    >
      <GenshinElementIcon
        element={getRegionElement(name)}
        className="h-4 w-4"
        style={{ color: accent }}
      />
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

function formatStatDisplay(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^([+-]?)(\d{4,})(\.\d+)?(%?)$/);
  if (!match) return raw;
  const [, sign, intPart, frac = "", suffix = ""] = match;
  return `${sign}${Number(intPart).toLocaleString("en-US")}${frac}${suffix}`;
}

export function GenshinProfileView({
  profile,
  fallbackModes,
}: {
  profile: HoyoProfile;
  fallbackModes: EndgameModeEntry[];
}) {
  const { enableAnimations, showDitherTextures } = useVisualPrefs();
  const [activeTab, setActiveTab] = useState<GiTab>("overview");
  const [returnTab, setReturnTab] = useState<GiTab>("overview");
  const [cyclePeriod, setCyclePeriod] = useState<"current" | "previous">(
    "current"
  );
  const [selectedElements, setSelectedElements] = useState<string[]>([]);
  const [selectedRarities, setSelectedRarities] = useState<string[]>([]);
  const [rosterSort, setRosterSort] = useState<GiRosterSort>("level");
  const [rosterSearch, setRosterSearch] = useState("");
  const deferredRosterSearch = useDeferredValue(rosterSearch);
  const [visibleRosterCount, setVisibleRosterCount] = useState(36);

  const [spotlightId, setSpotlightId] = useState<number | null>(null);
  const [spotlightDir, setSpotlightDir] = useState<1 | -1>(1);
  const [studioCharId, setStudioCharId] = useState<number | null>(null);
  const [studioDir, setStudioDir] = useState<1 | -1>(1);

  const [loadedDetails, setLoadedDetails] = useState<
    Record<number, HoyoCharacter>
  >({});
  const [loadingDetailId, setLoadingDetailId] = useState<number | null>(null);
  const [detailErrors, setDetailErrors] = useState<Record<number, string>>({});
  const [expandedCycleId, setExpandedCycleId] = useState<string | null>(null);
  const [expandedOfferingsIds, setExpandedOfferingsIds] = useState<
    Record<number, boolean>
  >({});
  const [expandedSubAreaIds, setExpandedSubAreaIds] = useState<
    Record<number, boolean>
  >({});
  const [failedBannerUrl, setFailedBannerUrl] = useState<string | null>(null);
  const [spotlightCopied, setSpotlightCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  // Reset per-account interactive states cleanly when switching accounts
  useEffect(() => {
    setStudioCharId(null);
    setSpotlightId(null);
    setExpandedCycleId(null);
    setLoadedDetails({});
    setLoadingDetailId(null);
    setDetailErrors({});
    setFailedBannerUrl(null);
    setVisibleRosterCount(36);
  }, [profile.player.uid]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  /** Unified deduplicated character pool (prefers richer build records & loaded details). */
  const allCharacters = useMemo(() => {
    const map = new Map<number, HoyoCharacter>();
    for (const c of profile.roster) {
      map.set(c.id, loadedDetails[c.id] ?? c);
    }
    for (const c of profile.showcase) {
      const resolved = loadedDetails[c.id] ?? c;
      const existing = map.get(c.id);
      if (
        !existing ||
        resolved.gear.length > existing.gear.length ||
        resolved.stats.length > existing.stats.length ||
        (resolved.detail_loaded && !existing.detail_loaded)
      ) {
        map.set(c.id, resolved);
      }
    }
    return Array.from(map.values());
  }, [profile.roster, profile.showcase, loadedDetails]);

  const showcaseChars = useMemo(() => {
    if (profile.showcase.length > 0) {
      return profile.showcase.slice(0, 8).map((c) => loadedDetails[c.id] ?? c);
    }
    return [...allCharacters]
      .sort(
        (a, b) =>
          b.level - a.level ||
          b.rarity - a.rarity ||
          b.rank - a.rank ||
          b.gear.length - a.gear.length
      )
      .slice(0, 8);
  }, [profile.showcase, allCharacters, loadedDetails]);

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

  const spotlightPalette = useMemo(
    () =>
      spotlightChar
        ? getGenshinElementPalette(spotlightChar.element)
        : getGenshinElementPalette("Geo"),
    [spotlightChar]
  );

  const spotlightCv = useMemo(
    () => computeCharacterCv(spotlightChar, "GenshinImpact"),
    [spotlightChar]
  );

  const spotlightCrit = useMemo(
    () => (spotlightChar ? computeGiCritInsight(spotlightChar.stats) : null),
    [spotlightChar]
  );

  const spotlightPrimaryKpis = useMemo(
    () => (spotlightChar ? sortGiCombatStats(spotlightChar).slice(0, 4) : []),
    [spotlightChar]
  );

  const spotlightCombatTalents = useMemo(
    () => (spotlightChar ? spotlightChar.skills.slice(0, 3) : []),
    [spotlightChar]
  );

  const spotlightBuildSummary = useMemo(
    () =>
      spotlightChar
        ? buildGiDiscordSummary(
            spotlightChar,
            spotlightCv.totalSubstatCv,
            spotlightCrit
          )
        : null,
    [spotlightChar, spotlightCv.totalSubstatCv, spotlightCrit]
  );

  const handleCopySpotlightBuild = useCallback(async () => {
    if (!spotlightBuildSummary) return;
    try {
      await navigator.clipboard.writeText(spotlightBuildSummary);
      setSpotlightCopied(true);
      halcyonToast.success("Build summary copied", {
        category: "Profiles",
        description: "Ready to paste into Discord or notes.",
      });
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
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

  const selectSpotlight = useCallback(
    (nextId: number) => {
      const curIdx = showcaseChars.findIndex(
        (c) => c.id === (spotlightId ?? showcaseChars[0]?.id)
      );
      const nextIdx = showcaseChars.findIndex((c) => c.id === nextId);
      setSpotlightDir(nextIdx >= curIdx ? 1 : -1);
      setSpotlightId(nextId);
    },
    [showcaseChars, spotlightId]
  );

  const loadCharacterDetail = useCallback(async (id: number) => {
    setLoadingDetailId(id);
    setDetailErrors((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    try {
      const res = await fetchHoyoCharacterDetail("GenshinImpact", id);
      if (res.character) {
        setLoadedDetails((prev) => ({ ...prev, [id]: res.character! }));
      } else if (res.error) {
        setDetailErrors((prev) => ({ ...prev, [id]: res.error! }));
      }
    } catch (e) {
      setDetailErrors((prev) => ({
        ...prev,
        [id]:
          e instanceof Error
            ? e.message
            : "Could not load full build from HoYoLAB.",
      }));
    } finally {
      setLoadingDetailId((cur) => (cur === id ? null : cur));
    }
  }, []);

  const hasFriendship = useMemo(
    () => allCharacters.some((c) => c.friendship !== null),
    [allCharacters]
  );

  const toggleElement = useCallback((el: string) => {
    setSelectedElements((prev) =>
      prev.includes(el) ? prev.filter((item) => item !== el) : [...prev, el]
    );
    setVisibleRosterCount(36);
  }, []);

  const toggleRarity = useCallback((rarity: string) => {
    setSelectedRarities((prev) =>
      prev.includes(rarity)
        ? prev.filter((item) => item !== rarity)
        : [...prev, rarity]
    );
    setVisibleRosterCount(36);
  }, []);

  const handleRosterSearchChange = useCallback((val: string) => {
    setRosterSearch(val);
    setVisibleRosterCount(36);
  }, []);

  const handleRosterSortChange = useCallback((val: string) => {
    setRosterSort(val as GiRosterSort);
    setVisibleRosterCount(36);
  }, []);

  const clearRosterFilters = useCallback(() => {
    setSelectedElements([]);
    setSelectedRarities([]);
    setRosterSearch("");
    setVisibleRosterCount(36);
  }, []);

  const hasActiveRosterFilters =
    rosterSearch.trim().length > 0 ||
    selectedElements.length > 0 ||
    selectedRarities.length > 0;

  const giSortOptions = useMemo<SelectOption[]>(
    () => [
      { value: "level", label: "Sort: Level" },
      { value: "rarity", label: "Sort: Rarity" },
      { value: "constellation", label: "Sort: Constellation" },
      ...(hasFriendship
        ? [{ value: "friendship", label: "Sort: Friendship" }]
        : []),
      { value: "name", label: "Sort: A–Z" },
    ],
    [hasFriendship]
  );

  const rosterFilterGroups = useMemo<RosterFilterGroup[]>(
    () => [
      {
        id: "element",
        label: "Element",
        options: GI_ELEMENTS.map((el) => {
          const pal = getGenshinElementPalette(el);
          return {
            id: el,
            label: el,
            accent: pal.cssVar,
            icon: (
              <GenshinElementIcon
                element={el}
                className="h-3 w-3 shrink-0"
                style={{ color: pal.cssVar }}
              />
            ),
          };
        }),
        selected: selectedElements,
        onToggle: toggleElement,
        onClear: () => {
          setSelectedElements([]);
          setVisibleRosterCount(36);
        },
      },
      {
        id: "rarity",
        label: "Rarity",
        options: [
          { id: "5", label: "5★", accent: "var(--gi-geo)" },
          { id: "4", label: "4★", accent: "var(--gi-electro)" },
        ],
        selected: selectedRarities,
        onToggle: toggleRarity,
        onClear: () => {
          setSelectedRarities([]);
          setVisibleRosterCount(36);
        },
      },
    ],
    [selectedElements, selectedRarities, toggleElement, toggleRarity]
  );

  const characterCvMap = useMemo(() => {
    const map = new Map<number, CharacterCvSummary>();
    for (const ch of allCharacters) {
      map.set(ch.id, computeCharacterCv(ch, "GenshinImpact"));
    }
    return map;
  }, [allCharacters]);

  const filteredRoster = useMemo(() => {
    const q = deferredRosterSearch.trim().toLowerCase();
    const elementSet =
      selectedElements.length > 0
        ? new Set(selectedElements.map((e) => e.toLowerCase()))
        : null;
    const list = allCharacters.filter((c) => {
      if (elementSet && !elementSet.has(c.element.toLowerCase())) {
        return false;
      }
      if (selectedRarities.length > 0) {
        const key = c.rarity >= 5 ? "5" : "4";
        if (!selectedRarities.includes(key)) return false;
      }
      if (q) {
        const matchesName = c.name.toLowerCase().includes(q);
        const matchesRole = c.role.toLowerCase().includes(q);
        const matchesEl = c.element.toLowerCase().includes(q);
        const matchesWeapon =
          c.weapon?.name.toLowerCase().includes(q) ?? false;
        if (!matchesName && !matchesRole && !matchesEl && !matchesWeapon) {
          return false;
        }
      }
      return true;
    });

    if (rosterSort === "name") {
      return [...list].sort((a, b) => a.name.localeCompare(b.name));
    }
    if (rosterSort === "rarity") {
      return [...list].sort(
        (a, b) =>
          b.rarity - a.rarity ||
          b.level - a.level ||
          b.rank - a.rank ||
          a.name.localeCompare(b.name)
      );
    }
    if (rosterSort === "constellation") {
      return [...list].sort(
        (a, b) =>
          b.rank - a.rank ||
          b.rarity - a.rarity ||
          b.level - a.level ||
          a.name.localeCompare(b.name)
      );
    }
    if (rosterSort === "friendship") {
      return [...list].sort(
        (a, b) =>
          (b.friendship ?? -1) - (a.friendship ?? -1) ||
          b.level - a.level ||
          b.rarity - a.rarity ||
          a.name.localeCompare(b.name)
      );
    }
    return [...list].sort(
      (a, b) =>
        b.level - a.level ||
        b.rarity - a.rarity ||
        b.rank - a.rank ||
        a.name.localeCompare(b.name)
    );
  }, [
    allCharacters,
    selectedElements,
    selectedRarities,
    deferredRosterSearch,
    rosterSort,
  ]);

  const visibleRoster = useMemo(
    () => filteredRoster.slice(0, visibleRosterCount),
    [filteredRoster, visibleRosterCount]
  );

  const hasWorldOrTcg =
    profile.explorations.length > 0 ||
    Boolean(profile.tcg) ||
    profile.homes.length > 0;

  const worldAvgExploration = useMemo(() => {
    if (profile.explorations.length === 0) return null;
    const sum = profile.explorations.reduce(
      (acc, e) => acc + Math.min(100, e.percent),
      0
    );
    return sum / profile.explorations.length;
  }, [profile.explorations]);

  const tabOptions = useMemo<ProfileTabOption<GiTab>[]>(() => {
    const opts: ProfileTabOption<GiTab>[] = [
      { id: "overview", label: "Summary" },
      { id: "characters", label: "Characters", count: allCharacters.length },
    ];
    if (hasWorldOrTcg) {
      opts.push({
        id: "world",
        label: profile.tcg ? "World & TCG" : "World",
      });
    }
    return opts;
  }, [allCharacters.length, hasWorldOrTcg, profile.tcg]);

  const effectiveTab: GiTab = tabOptions.some((t) => t.id === activeTab)
    ? activeTab
    : "overview";
  const tabDir = useTabDirection(effectiveTab, GI_TAB_ORDER);

  /* ===========================
     CHARACTER BUILD STUDIO STATE
  =========================== */

  const openStudio = useCallback(
    (charId: number, fromTab: GiTab) => {
      setReturnTab(fromTab);
      setStudioCharId(charId);
      const match =
        loadedDetails[charId] ??
        allCharacters.find((c) => c.id === charId) ??
        null;
      if (match && !match.detail_loaded) {
        void loadCharacterDetail(charId);
      }
    },
    [loadedDetails, allCharacters, loadCharacterDetail]
  );

  const closeStudio = useCallback(() => {
    setStudioCharId(null);
    setActiveTab(returnTab);
  }, [returnTab]);

  useEffect(() => {
    if (studioCharId === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) {
        return;
      }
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
    const primary =
      returnTab === "characters" ? filteredRoster : showcaseChars;
    if (studioCharId !== null && primary.some((c) => c.id === studioCharId)) {
      return primary;
    }
    return allCharacters.length > 0 ? allCharacters : showcaseChars;
  }, [returnTab, filteredRoster, showcaseChars, allCharacters, studioCharId]);

  const studioNavIndex = useMemo(
    () =>
      studioCharId !== null
        ? studioNavList.findIndex((c) => c.id === studioCharId)
        : -1,
    [studioNavList, studioCharId]
  );

  const navigateStudio = useCallback(
    (delta: -1 | 1) => {
      if (studioNavList.length <= 1 || studioNavIndex < 0) return;
      const nextIdx =
        (studioNavIndex + delta + studioNavList.length) % studioNavList.length;
      const nextChar = studioNavList[nextIdx];
      if (!nextChar) return;
      setStudioDir(delta);
      setStudioCharId(nextChar.id);
      if (returnTab === "characters") {
        setVisibleRosterCount((cur) => Math.max(cur, nextIdx + 1));
      } else if (showcaseChars.some((c) => c.id === nextChar.id)) {
        setSpotlightDir(delta);
        setSpotlightId(nextChar.id);
      }
      const resolved = loadedDetails[nextChar.id] ?? nextChar;
      if (!resolved.detail_loaded) {
        void loadCharacterDetail(nextChar.id);
      }
    },
    [
      studioNavList,
      studioNavIndex,
      returnTab,
      showcaseChars,
      loadedDetails,
      loadCharacterDetail,
    ]
  );

  const handlePrevStudioChar = useCallback(
    () => navigateStudio(-1),
    [navigateStudio]
  );
  const handleNextStudioChar = useCallback(
    () => navigateStudio(1),
    [navigateStudio]
  );

  const studioPalette = useMemo(
    () =>
      studioChar
        ? getGenshinElementPalette(studioChar.element)
        : getGenshinElementPalette("Geo"),
    [studioChar]
  );

  const studioCv = useMemo(
    () => computeCharacterCv(studioChar, "GenshinImpact"),
    [studioChar]
  );

  const studioCritInsight = useMemo(
    () => (studioChar ? computeGiCritInsight(studioChar.stats) : null),
    [studioChar]
  );

  const studioBuildSummary = useMemo(
    () =>
      studioChar
        ? buildGiDiscordSummary(
            studioChar,
            studioCv.totalSubstatCv,
            studioCritInsight
          )
        : null,
    [studioChar, studioCv.totalSubstatCv, studioCritInsight]
  );

  const studioDetailError =
    studioChar !== null ? detailErrors[studioChar.id] : undefined;

  /* ===========================
     HEADER METRICS + INVESTMENT MICRO-RAIL
  =========================== */

  const headerMetrics = useMemo(() => {
    if (profile.summary_stats.length > 0) {
      return profile.summary_stats.slice(0, 4).map((s) => ({
        label: s.label,
        value: s.value,
      }));
    }
    const fallback: { label: string; value: string | number }[] = [];
    if (profile.player.active_days > 0) {
      fallback.push({ label: "Active days", value: profile.player.active_days });
    }
    if (profile.player.achievements > 0) {
      fallback.push({
        label: "Achievements",
        value: profile.player.achievements,
      });
    }
    if (profile.player.character_count > 0) {
      fallback.push({
        label: "Characters",
        value: profile.player.character_count,
      });
    }
    return fallback;
  }, [profile.summary_stats, profile.player]);

  const investmentMicroStats = useMemo(() => {
    const total = allCharacters.length;
    if (total === 0) return null;

    const fiveStars = allCharacters.filter((c) => c.rarity >= 5);
    const lv90Count = allCharacters.filter((c) => c.level >= 90).length;
    const lv80PlusCount = allCharacters.filter((c) => c.level >= 80).length;
    const c1PlusLimited = fiveStars.filter(
      (c) =>
        c.rank >= 1 &&
        !isTravelerUnit(c) &&
        !GI_STANDARD_5STAR_IDS.has(c.id)
    );
    const c6Count = allCharacters.filter((c) => c.rank >= 6).length;
    const maxFriendshipCount = allCharacters.filter(
      (c) => (c.friendship ?? 0) >= 10
    ).length;

    const cvPool = showcaseChars.length > 0 ? showcaseChars : allCharacters;
    const rated = cvPool
      .map((c) => ({
        char: c,
        cv: computeCharacterCv(c, "GenshinImpact"),
      }))
      .filter((entry) => entry.cv.totalSubstatCv > 0);

    const avgCv =
      rated.length > 0
        ? rated.reduce((sum, r) => sum + r.cv.totalSubstatCv, 0) / rated.length
        : null;
    const bestCv =
      rated.length > 0
        ? rated.reduce((top, cur) =>
            cur.cv.totalSubstatCv > top.cv.totalSubstatCv ? cur : top
          )
        : null;

    return {
      fiveStarCount: fiveStars.length,
      total,
      lv90Count,
      lv80PlusCount,
      c1PlusLimitedCount: c1PlusLimited.length,
      c1PlusTooltip:
        c1PlusLimited.length > 0
          ? `C1+ Limited 5★: ${c1PlusLimited
              .sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name))
              .map((c) => `${c.name} C${c.rank}`)
              .join(", ")}`
          : "Limited 5★ characters with Constellations unlocked / total C6 characters",
      c6Count,
      maxFriendshipCount,
      avgCv,
      avgCvColor: avgCv !== null ? getGiBuildCvColor(avgCv) : undefined,
      bestCvLabel: bestCv
        ? `Peak ${Math.round(bestCv.cv.totalSubstatCv)} CV · ${
            bestCv.char.short_name || bestCv.char.name
          }`
        : undefined,
    };
  }, [allCharacters, showcaseChars]);

  /* ===========================
     ENDGAME CYCLES & MONTHLY LEDGER RAIL
  =========================== */

  const hasPreviousEndgame = (profile.previous_endgame?.length ?? 0) > 0;
  const sourceCycles =
    cyclePeriod === "previous" && hasPreviousEndgame
      ? profile.previous_endgame ?? []
      : profile.endgame;

  const endgameItems: EndgameCycleItem[] = useMemo(() => {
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
        accentColor:
          c.id === "imaginarium_theater"
            ? "var(--gi-electro)"
            : c.id === "stygian_onslaught"
            ? "var(--gi-pyro)"
            : "var(--gi-geo)",
        secondaryMetric:
          c.total_battles && c.total_battles > 0
            ? `${c.total_battles} battles`
            : undefined,
        hasDetails: c.stages.length > 0 || c.highlights.length > 0,
        detailsLabel:
          c.stages.length > 0
            ? `${c.stages.length} stage clear${c.stages.length === 1 ? "" : "s"}`
            : "Battle highlights",
      }));
    }
    if (cyclePeriod === "previous") return [];
    return fallbackModes.map((m) => ({
      id: m.id,
      name: m.name,
      subtitle: "Current cycle",
      progress: m.progress,
      maxProgress: m.max_progress,
      progressLabel: m.progress_label,
      cleared: m.cleared,
      endTime: m.end_time,
      accentColor: "var(--gi-geo)",
      hasDetails: false,
    }));
  }, [sourceCycles, cyclePeriod, fallbackModes]);

  const clearedEndgameCount = useMemo(
    () => endgameItems.filter((item) => item.cleared).length,
    [endgameItems]
  );

  const activeCycle =
    sourceCycles.find((c) => c.id === expandedCycleId) ?? null;

  const ledgerData = useMemo(() => {
    const ledger = profile.ledger;
    if (!ledger) return null;
    const primary = ledger.currencies[0] ?? null;
    const secondary = ledger.currencies.slice(1);
    if (!primary && ledger.breakdown.length === 0) return null;

    const topSources = ledger.breakdown.slice(0, 5);
    const restSources = ledger.breakdown.slice(5);
    const restAmount = restSources.reduce((acc, s) => acc + s.amount, 0);
    const restPercent = restSources.reduce((acc, s) => acc + s.percent, 0);
    const barSegments =
      restSources.length > 0 && (restAmount > 0 || restPercent > 0)
        ? [
            ...topSources,
            { label: "Other", amount: restAmount, percent: restPercent },
          ]
        : topSources;
    const totalPct = barSegments.reduce(
      (sum, x) => sum + Math.max(0, x.percent),
      0
    );
    const totalAmt = barSegments.reduce(
      (sum, x) => sum + Math.max(0, x.amount),
      0
    );

    return {
      monthLabel: ledger.month_label,
      pullsEquiv: ledger.pulls_equiv,
      primary,
      secondary,
      barSegments,
      totalPct,
      totalAmt,
    };
  }, [profile.ledger]);

  const showHeaderBanner =
    Boolean(profile.player.banner_url) &&
    failedBannerUrl !== profile.player.banner_url;

  const serverLabel = profile.player.region_name || profile.player.region;

  /* ===========================
     CHARACTER BUILD STUDIO RENDERER
  =========================== */

  const renderCharacterBuildStudio = () => {
    if (!studioChar) return null;

    const sortedKpis = sortGiCombatStats(studioChar);
    const primaryKpis = sortedKpis.slice(0, 4);
    const secondaryKpis = sortedKpis.slice(4);
    const sortedGear = [...studioChar.gear].sort((a, b) => a.slot - b.slot);
    const combatSkills = studioChar.skills.slice(0, 3);
    const hasWeapon = Boolean(studioChar.weapon);
    const hasSetBonuses = studioChar.set_bonuses.length > 0;
    const hasTalents = combatSkills.length > 0;
    const hasTotalCv =
      studioCv.totalSubstatCv > 0 || studioCv.totalMainStatCv > 0;
    const totalCvColor = getGiBuildCvColor(studioCv.totalSubstatCv);
    const totalCvLabel = cvTierLabel(studioCv.tier);
    const avgPieceCv =
      sortedGear.length > 0 && studioCv.totalSubstatCv > 0
        ? studioCv.totalSubstatCv / sortedGear.length
        : 0;
    const totalGridCells = sortedGear.length === 5 ? 6 : sortedGear.length;
    const lastRowStartIdx =
      totalGridCells > 0
        ? totalGridCells - (totalGridCells % 2 === 0 ? 2 : 1)
        : 0;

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
              <span>
                {returnTab === "characters"
                  ? "Back to Characters"
                  : "Back to Summary"}
              </span>
            </button>

            <span
              aria-hidden="true"
              className="h-4 w-px shrink-0 bg-white/[0.09]"
            />

            <h2 className="font-display text-[20px] font-semibold tracking-[-0.02em] leading-none text-[var(--text-primary)] truncate">
              {studioChar.name}
            </h2>

            <div className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1">
                <GenshinElementIcon
                  element={studioChar.element}
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: studioPalette.cssVar }}
                />
                <span style={{ color: studioPalette.cssVar }}>
                  {studioChar.element || studioPalette.label}
                </span>
              </span>
              {studioChar.role && (
                <>
                  <span
                    aria-hidden="true"
                    className="text-[var(--text-subtle)]/65"
                  >
                    ·
                  </span>
                  <span>{studioChar.role}</span>
                </>
              )}
              <span
                aria-hidden="true"
                className="text-[var(--text-subtle)]/65"
              >
                ·
              </span>
              <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                Lv. {studioChar.level}
              </span>
              <span
                aria-hidden="true"
                className="text-[var(--text-subtle)]/65"
              >
                ·
              </span>
              <ProgressionPips
                count={studioChar.rank}
                max={6}
                shape="diamond"
                color={studioPalette.cssVar}
                label={`C${studioChar.rank}`}
                compact
              />
              {studioChar.friendship !== null && (
                <>
                  <span
                    aria-hidden="true"
                    className="text-[var(--text-subtle)]/65"
                  >
                    ·
                  </span>
                  <span className="tabular-nums-ui text-[11.5px] text-[var(--text-subtle)]">
                    Friendship {studioChar.friendship}
                  </span>
                </>
              )}
            </div>
          </div>

          <InspectorPagerControls
            index={studioNavIndex >= 0 ? studioNavIndex : 0}
            total={studioNavIndex >= 0 ? studioNavList.length : 1}
            onPrev={handlePrevStudioChar}
            onNext={handleNextStudioChar}
            buildSummaryText={studioBuildSummary}
          />
        </div>

        {/* Full-Stage Enka/Akasha-Style Genshin Artifact Poster Canvas */}
        <div className="mt-4 surface-card-lifted rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[520px]">
          {/* Left — Full-Height Seamless Character Art Plate (Overlapped Directional Slide) */}
          <div
            className="relative min-h-[340px] lg:min-h-[520px] lg:col-span-4 overflow-hidden bg-[var(--bg-notes-card)] transition-[background] duration-300"
            style={{
              background: `radial-gradient(circle at 46% 26%, color-mix(in srgb, ${studioPalette.bright} 22%, transparent), var(--bg-notes-card) 76%)`,
            }}
          >
            <AnimatePresence initial={false} custom={studioDir}>
              <motion.div
                key={studioChar.id}
                custom={studioDir}
                initial={
                  enableAnimations
                    ? { opacity: 0, x: studioDir * 30, scale: 1.035 }
                    : false
                }
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={
                  enableAnimations
                    ? { opacity: 0, x: studioDir * -24, scale: 0.975 }
                    : undefined
                }
                transition={enableAnimations ? deckSpring : instantTransition}
                className="absolute inset-0 z-10"
              >
                <PortraitFrame
                  src={studioChar.portrait_url || studioChar.icon_url}
                  fallbackSrc={studioChar.icon_url}
                  alt={studioChar.name}
                  variant="bust"
                  focalPosition={getGenshinPortraitFocal(studioChar.id)}
                  scrim={false}
                  accentColor={studioPalette.bright}
                  className="!absolute inset-0 h-full w-full !bg-transparent"
                />
              </motion.div>
            </AnimatePresence>

            {/* Soft right-edge dissolve into --bg-notes-card */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-20 hidden lg:block"
              style={{
                background:
                  "linear-gradient(to right, transparent 62%, color-mix(in srgb, var(--bg-notes-card) 68%, transparent) 85%, var(--bg-notes-card) 100%)",
              }}
            />
            {/* Soft bottom vignette */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-28"
              style={{
                background:
                  "linear-gradient(to top, var(--bg-notes-card) 0%, color-mix(in srgb, var(--bg-notes-card) 72%, transparent) 38%, transparent 100%)",
              }}
            />
            {/* Quiet translucent bottom-left poster watermark */}
            <div className="pointer-events-none absolute bottom-4 left-4 z-30 flex flex-col gap-0.5 select-none">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]/85">
                <GenshinElementIcon
                  element={studioChar.element}
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: studioPalette.bright }}
                />
                <span>
                  {studioChar.role || studioChar.element || studioPalette.label}
                </span>
              </div>
              {studioChar.rarity > 0 && (
                <div
                  aria-label={`${studioChar.rarity} star`}
                  className="text-[11px] leading-none tracking-[0.14em] text-[var(--gi-geo)]/80"
                >
                  {"★".repeat(Math.min(5, studioChar.rarity))}
                </div>
              )}
            </div>
          </div>

          {/* Right — Seamless Hairline Genshin Build Sheet (5 Artifacts + Loadout Summary Beside Art) */}
          <motion.div
            key={`studio-sheet-${studioChar.id}`}
            initial={
              enableAnimations ? { opacity: 0, x: studioDir * 14 } : false
            }
            animate={{ opacity: 1, x: 0 }}
            transition={
              enableAnimations
                ? { duration: 0.22, ease: gentleEase }
                : instantTransition
            }
            className={cn(
              "lg:col-span-8 relative z-10 flex flex-col divide-y divide-white/[0.06] overflow-hidden",
              showDitherTextures && "surface-dot-grid"
            )}
          >
            <ProfileDitherOverlay
              className="right-0 top-0 h-28 w-52 max-w-[45%] opacity-[0.22]"
              style={{
                maskImage: CORNER_DITHER_TR_MASK,
                WebkitMaskImage: CORNER_DITHER_TR_MASK,
                backgroundPosition: hashProfileDitherOffset(
                  `studio:${studioChar.id}`
                ),
              }}
            />

            {loadingDetailId === studioChar.id && (
              <div className="relative z-10 flex items-center gap-2 bg-[var(--bg-recessed)]/85 px-5 py-2 text-[11.5px] text-[var(--text-muted)]">
                <PixelLoader variant="verifying" size={13} />
                <span>Loading full build from HoYoLAB…</span>
              </div>
            )}

            {studioDetailError && loadingDetailId !== studioChar.id && (
              <div className="relative z-10 flex items-center justify-between gap-3 bg-[var(--bg-recessed)]/85 px-5 py-2 text-[11.5px] text-[var(--text-muted)]">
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

            {/* Band A — Combat Profile */}
            {primaryKpis.length > 0 && (
              <div className="relative z-10 px-5 py-3.5 space-y-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-[11px] font-medium text-[var(--text-subtle)]">
                    Combat profile
                  </span>
                  {(studioCritInsight || studioCv.totalSubstatCv > 0) && (
                    <div
                      className="tabular-nums-ui inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px]"
                      title={studioCritInsight?.tooltip}
                    >
                      {studioCritInsight && (
                        <>
                          <span className="text-[var(--text-subtle)]">
                            Crit Ratio
                          </span>
                          <span
                            className={cn(
                              "font-semibold",
                              studioCritInsight.balanced
                                ? "text-[var(--tone-success)]"
                                : "text-[var(--text-secondary)]"
                            )}
                          >
                            1 : {studioCritInsight.ratioText}
                          </span>
                          {studioCritInsight.cue && (
                            <span
                              className={cn(
                                "text-[11px]",
                                studioCritInsight.balanced
                                  ? "text-[var(--tone-success)]/85"
                                  : "text-[var(--text-muted)]"
                              )}
                            >
                              · {studioCritInsight.cue}
                            </span>
                          )}
                        </>
                      )}
                      {studioCv.totalSubstatCv > 0 && (
                        <span
                          className="font-semibold"
                          style={{ color: totalCvColor }}
                        >
                          {studioCritInsight ? "· " : ""}
                          {studioCv.totalSubstatCv.toFixed(1)} CV
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* 4 Roomy Hero Stats */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-2.5 sm:divide-x sm:divide-white/[0.06]">
                  {primaryKpis.map(({ stat, label, tone }, idx) => (
                    <div
                      key={stat.name}
                      title={formatStatBreakdownTitle(stat)}
                      className={cn(
                        "min-w-0",
                        idx > 0 && "sm:pl-4",
                        idx < primaryKpis.length - 1 && "sm:pr-3"
                      )}
                    >
                      <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                        {label}
                      </div>
                      <div className="mt-1 flex items-baseline gap-1.5">
                        <div
                          className="font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]"
                          style={
                            tone === "crit"
                              ? { color: "var(--gi-geo)" }
                              : tone === "dmg"
                              ? { color: studioPalette.cssVar }
                              : undefined
                          }
                        >
                          <DossierMetricValue value={stat.total} />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Compact inline rail for remaining combat stats */}
                {secondaryKpis.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-white/[0.05] pt-2 text-[11.5px]">
                    {secondaryKpis.map(({ stat, label, tone }) => (
                      <span
                        key={stat.name}
                        title={formatStatBreakdownTitle(stat)}
                        className="inline-flex items-baseline gap-1.5"
                      >
                        <span className="text-[var(--text-subtle)]">
                          {label}
                        </span>
                        <span
                          className="tabular-nums-ui font-medium text-[var(--text-primary)]"
                          style={
                            tone === "dmg"
                              ? { color: studioPalette.cssVar }
                              : undefined
                          }
                        >
                          {formatStatDisplay(stat.total)}
                        </span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Band B — Weapon & Active Sets | Borderless Talents */}
            {(hasWeapon || hasSetBonuses || hasTalents) && (
              <div className="relative z-10 grid grid-cols-1 sm:grid-cols-12 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06]">
                {(hasWeapon || hasSetBonuses) && (
                  <div
                    className={cn(
                      "px-5 py-3 flex items-center gap-3 min-w-0",
                      hasTalents ? "sm:col-span-7" : "sm:col-span-12"
                    )}
                  >
                    {studioChar.weapon && (
                      <SafeIcon
                        src={studioChar.weapon.icon_url}
                        alt={studioChar.weapon.name}
                        fit="contain"
                        className="h-11 w-11 shrink-0 rounded-md bg-white/[0.03] p-1"
                      />
                    )}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      {studioChar.weapon && (
                        <>
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span
                              className="text-[13px] font-semibold text-[var(--text-primary)] truncate"
                              title={studioChar.weapon.name}
                            >
                              {studioChar.weapon.name}
                            </span>
                            <span className="tabular-nums-ui text-[11px] font-medium text-[var(--gi-geo)] shrink-0">
                              Lv. {studioChar.weapon.level} · R
                              {studioChar.weapon.refinement}
                              {studioChar.weapon.rarity > 0
                                ? ` · ${studioChar.weapon.rarity}★`
                                : ""}
                            </span>
                          </div>
                          {(studioChar.weapon.main_stat ||
                            studioChar.weapon.sub_stat) && (
                            <div className="tabular-nums-ui flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-subtle)]">
                              {studioChar.weapon.main_stat && (
                                <span className="inline-flex items-baseline gap-1">
                                  <span>
                                    {shortenGiStatLabel(
                                      studioChar.weapon.main_stat.name
                                    )}
                                  </span>
                                  <span className="font-medium text-[var(--text-secondary)]">
                                    {studioChar.weapon.main_stat.value}
                                  </span>
                                </span>
                              )}
                              {studioChar.weapon.sub_stat && (
                                <span className="inline-flex items-baseline gap-1">
                                  <span>
                                    {shortenGiStatLabel(
                                      studioChar.weapon.sub_stat.name
                                    )}
                                  </span>
                                  <span className="font-medium text-[var(--text-secondary)]">
                                    {studioChar.weapon.sub_stat.value}
                                  </span>
                                </span>
                              )}
                            </div>
                          )}
                        </>
                      )}

                      {hasSetBonuses && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 pt-0.5 text-[11px]">
                          {studioChar.set_bonuses.map((sb) => {
                            const activePc =
                              sb.count >= 4 ? 4 : sb.count >= 2 ? 2 : sb.count;
                            return (
                              <span
                                key={sb.name}
                                title={
                                  sb.desc
                                    ? `${activePc}pc ${sb.name}\n\n${sb.desc}`
                                    : `${activePc}pc ${sb.name}`
                                }
                                className="inline-flex items-baseline gap-1 min-w-0"
                              >
                                <span className="tabular-nums-ui font-semibold shrink-0 text-[var(--gi-geo)]">
                                  {activePc}pc
                                </span>
                                <span className="truncate text-[var(--text-muted)]">
                                  {sb.name}
                                </span>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {hasTalents && (
                  <div
                    className={cn(
                      "px-5 py-3 flex flex-col justify-center gap-1",
                      hasWeapon || hasSetBonuses
                        ? "sm:col-span-5"
                        : "sm:col-span-12"
                    )}
                  >
                    <div className="text-[10.5px] font-medium text-[var(--text-subtle)]">
                      Talents
                    </div>
                    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[11.5px]">
                      {combatSkills.map((sk, idx) => {
                        const isCrowned = sk.level >= 10;
                        const shortKind = shortenGiTalentKind(sk.kind);
                        return (
                          <span
                            key={`${sk.kind}-${sk.name}-${idx}`}
                            title={`${sk.name} · ${sk.display_level}`}
                            className="inline-flex items-baseline gap-1.5 whitespace-nowrap"
                          >
                            <span className="text-[var(--text-subtle)]">
                              {shortKind}
                            </span>
                            <span
                              className={cn(
                                "font-display tabular-nums-ui text-[14.5px] font-semibold leading-none",
                                isCrowned
                                  ? "text-[var(--gi-geo)]"
                                  : "text-[var(--text-primary)]"
                              )}
                            >
                              {sk.level > 0 ? sk.level : sk.display_level}
                            </span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Band C — 2×3 Hairline Architectural Artifact Sheet (5 Artifacts + 6th Loadout Summary Cell) */}
            <div className="relative z-10 flex-1 flex flex-col bg-black/15">
              <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2 border-b border-white/[0.06]">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    Artifacts
                  </span>
                  <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                    ({sortedGear.length}/5)
                  </span>
                </div>

                {hasTotalCv && (
                  <span
                    className="tabular-nums-ui inline-flex items-baseline gap-1.5 text-[11.5px] font-semibold"
                    style={{ color: totalCvColor }}
                    title={`Artifact substat Crit Value (2×CR + CD)${
                      studioCv.totalMainStatCv > 0
                        ? ` · +${studioCv.totalMainStatCv.toFixed(1)} from circlet main stat`
                        : ""
                    }`}
                  >
                    <span>{studioCv.totalSubstatCv.toFixed(1)} CV</span>
                    {totalCvLabel && (
                      <span className="font-medium opacity-85">
                        · {totalCvLabel}
                      </span>
                    )}
                    {studioCv.totalMainStatCv > 0 && (
                      <span className="text-[10.5px] font-normal text-[var(--text-muted)]">
                        (+{studioCv.totalMainStatCv.toFixed(0)} main)
                      </span>
                    )}
                  </span>
                )}
              </div>

              {sortedGear.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 flex-1">
                  {sortedGear.map((piece, pieceIdx) => {
                    const pCv = studioCv.bySlot[piece.slot];
                    const pieceCvVal = pCv?.substatCv ?? 0;
                    const pieceCvColor = getGiPieceCvColor(pieceCvVal);
                    const isUnicornPiece = pieceCvVal >= 40;
                    const slotShort = shortenArtifactSlot(
                      piece.slot,
                      piece.slot_name
                    );
                    return (
                      <div
                        key={`${piece.slot}-${piece.name}`}
                        className={cn(
                          "px-4 py-2.5 space-y-1.5 border-b border-white/[0.05] sm:odd:border-r last:border-b-0",
                          pieceIdx >= lastRowStartIdx && "sm:border-b-0"
                        )}
                        style={
                          isUnicornPiece
                            ? {
                                backgroundColor:
                                  "color-mix(in srgb, #efd28d 3.5%, transparent)",
                              }
                            : undefined
                        }
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <SafeIcon
                              src={piece.icon_url}
                              alt={slotShort}
                              className="h-[26px] w-[26px] shrink-0 rounded bg-white/[0.03] p-0.5"
                            />
                            <div className="min-w-0">
                              <div
                                className="text-[11.5px] font-medium text-[var(--text-primary)] truncate"
                                title={
                                  piece.name
                                    ? `${piece.name}${
                                        piece.set_name
                                          ? ` · ${piece.set_name}`
                                          : ""
                                      }`
                                    : piece.slot_name
                                }
                              >
                                {slotShort}
                              </div>
                              {piece.main_stat && (
                                <div
                                  className="tabular-nums-ui mt-0.5 flex items-baseline gap-1.5 text-[11px] leading-tight"
                                  title={`${piece.main_stat.name} ${piece.main_stat.value}`}
                                >
                                  <span className="text-[var(--text-muted)] truncate">
                                    {shortenGiStatLabel(piece.main_stat.name)}
                                  </span>
                                  <span className="shrink-0 font-semibold text-[var(--gi-geo)]">
                                    {piece.main_stat.value}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-col items-end gap-0.5 shrink-0">
                            <span className="tabular-nums-ui text-[10px] font-medium text-[var(--text-subtle)]">
                              +{piece.level}
                            </span>
                            {pieceCvVal > 0 && (
                              <span
                                className="tabular-nums-ui text-[10.5px] font-semibold leading-none"
                                style={{ color: pieceCvColor }}
                                title={`${pieceCvVal.toFixed(1)} CV · ${getGiPieceCvTierName(pieceCvVal)} tier (2×CR + CD)`}
                              >
                                {pieceCvVal.toFixed(1)} CV
                              </span>
                            )}
                          </div>
                        </div>

                        {piece.sub_stats.length > 0 && (
                          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 pt-0.5 text-[11px]">
                            {piece.sub_stats.map((sub, si) => {
                              const tier = classifyGiSubstat(
                                sub.name,
                                sub.value
                              );
                              const shortSub = formatGiSubstatLabel(
                                sub.name,
                                sub.value
                              );
                              const upgradeCount =
                                sub.rolls && sub.rolls > 1
                                  ? sub.rolls - 1
                                  : 0;
                              const isHighCritRoll =
                                tier === "crit" && upgradeCount >= 2;
                              return (
                                <div
                                  key={`${sub.name}-${si}`}
                                  title={
                                    sub.rolls && sub.rolls > 1
                                      ? `${sub.name} ${sub.value} (${sub.rolls} rolls · +${upgradeCount} upgrades)`
                                      : `${sub.name} ${sub.value}`
                                  }
                                  className="flex items-baseline justify-between gap-1 min-w-0"
                                >
                                  <span
                                    className={cn(
                                      "truncate",
                                      tier === "crit"
                                        ? "font-medium text-[var(--text-primary)]"
                                        : tier === "useful"
                                        ? "text-[var(--text-secondary)]"
                                        : "text-[var(--text-subtle)]"
                                    )}
                                  >
                                    {shortSub}
                                  </span>
                                  <span className="tabular-nums-ui inline-flex items-baseline gap-1 shrink-0">
                                    {upgradeCount > 0 && tier !== "flat" && (
                                      <span
                                        className={cn(
                                          "text-[9.5px] font-medium leading-none",
                                          tier === "crit"
                                            ? "text-[var(--gi-geo)]/75"
                                            : "text-[var(--text-muted)]/75"
                                        )}
                                      >
                                        +{upgradeCount}
                                      </span>
                                    )}
                                    <span
                                      className={cn(
                                        tier === "crit"
                                          ? "font-semibold"
                                          : tier === "useful"
                                          ? "font-medium text-[var(--text-primary)]"
                                          : "text-[var(--text-subtle)]"
                                      )}
                                      style={
                                        tier === "crit"
                                          ? {
                                              color: isHighCritRoll
                                                ? "#efd28d"
                                                : "var(--gi-geo)",
                                            }
                                          : undefined
                                      }
                                    >
                                      {sub.value}
                                    </span>
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Zero-orphan 6th Artifact Loadout Summary Cell completing the 2×3 hairline grid */}
                  {sortedGear.length === 5 && (
                    <div className="px-4 py-2.5 flex flex-col justify-between bg-white/[0.015] border-b border-white/[0.05] sm:border-b-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[11px] font-medium text-[var(--text-subtle)]">
                          Artifact loadout
                        </span>
                        {totalCvLabel && hasTotalCv && (
                          <span
                            className="text-[10.5px] font-semibold"
                            style={{ color: totalCvColor }}
                          >
                            {totalCvLabel}
                          </span>
                        )}
                      </div>

                      <div className="my-1">
                        {hasTotalCv ? (
                          <div className="flex items-baseline gap-2">
                            <span
                              className="font-display tabular-nums-ui text-[19px] font-semibold leading-none tracking-[-0.02em]"
                              style={{ color: totalCvColor }}
                            >
                              {studioCv.totalSubstatCv.toFixed(1)}
                            </span>
                            <span className="text-[11px] font-medium text-[var(--text-muted)]">
                              substat CV
                            </span>
                          </div>
                        ) : (
                          <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                            5 pieces equipped
                          </div>
                        )}
                        {avgPieceCv > 0 && (
                          <div className="tabular-nums-ui mt-1 text-[10.5px] text-[var(--text-subtle)]">
                            Avg {avgPieceCv.toFixed(1)} CV / piece
                            {studioCv.totalMainStatCv > 0
                              ? ` · +${studioCv.totalMainStatCv.toFixed(0)} circlet`
                              : ""}
                          </div>
                        )}
                      </div>

                      {studioChar.set_bonuses.length > 0 && (
                        <div className="border-t border-white/[0.05] pt-1.5 text-[10.5px] text-[var(--text-muted)] truncate">
                          {studioChar.set_bonuses
                            .map(
                              (sb) =>
                                `${
                                  sb.count >= 4 ? 4 : sb.count >= 2 ? 2 : sb.count
                                }pc ${sb.name}`
                            )
                            .join(" + ")}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="px-5 py-6 text-[12px] text-[var(--text-muted)]">
                  {loadingDetailId === studioChar.id
                    ? "Fetching artifacts & constellation nodes…"
                    : studioDetailError
                    ? "Build details could not be loaded right now."
                    : "No artifacts equipped on this character."}
                </div>
              )}

              {/* Whisper-quiet borderless Constellations rail (hover for full description) */}
              {studioChar.ranks.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 border-t border-white/[0.06] px-5 py-2 text-[10.5px]">
                  <span className="text-[var(--text-subtle)] font-medium">
                    Constellations
                  </span>
                  {studioChar.ranks.map((rn) => (
                    <span
                      key={rn.pos}
                      title={
                        rn.desc
                          ? `C${rn.pos} · ${rn.name}\n\n${rn.desc}`
                          : `C${rn.pos} · ${rn.name}`
                      }
                      className={cn(
                        "inline-flex items-baseline gap-1 min-w-0 max-w-[160px]",
                        rn.unlocked
                          ? "text-[var(--text-secondary)]"
                          : "text-[var(--text-subtle)]"
                      )}
                    >
                      <span
                        className="tabular-nums-ui font-semibold shrink-0"
                        style={
                          rn.unlocked
                            ? { color: studioPalette.cssVar }
                            : undefined
                        }
                      >
                        C{rn.pos}
                      </span>
                      <span className="truncate">{rn.name}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      </section>
    );
  };

  return (
    <div className="mt-2 space-y-4">
      {/* 1. Compact Single-Row Framed Namecard Header (Vivid Genshin Namecard Inside Clean Rounded Card) */}
      <header className="surface-card-lifted relative overflow-hidden rounded-2xl border-white/[0.07] px-5 py-3.5">
        {/* Soft left atmospheric tint + whisper dither grain echoing sidebar */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(380px 140px at 14% 50%, color-mix(in srgb, var(--gi-geo) 11%, transparent), transparent 74%)",
          }}
        />
        <ProfileDitherOverlay
          className="inset-y-0 left-0 w-44 opacity-[0.22]"
          style={{
            maskImage:
              "linear-gradient(to right, black 0%, rgba(0,0,0,0.45) 48%, transparent 100%)",
            WebkitMaskImage:
              "linear-gradient(to right, black 0%, rgba(0,0,0,0.45) 48%, transparent 100%)",
            backgroundPosition: hashProfileDitherOffset(
              `hdr:${profile.player.uid || profile.player.nickname}`
            ),
          }}
        />

        {/* Vivid Namecard flush to right/top/bottom inside the card border (-inset-y-px -right-px = zero 1px dark sliver at 125% DPI) */}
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
            {/* Readability scrim behind the right stat rail and mid-banner metadata */}
            <div
              className="absolute inset-0"
              style={{
                background:
                  "linear-gradient(to left, rgba(16,15,20,0.84) 0%, rgba(16,15,20,0.64) 44%, rgba(16,15,20,0.30) 74%, rgba(16,15,20,0.08) 100%)",
              }}
            />
          </div>
        )}

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          {/* Left Identity */}
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <PortraitFrame
              src={profile.player.avatar_url}
              alt={profile.player.nickname}
              fallbackText={profile.player.nickname}
              variant="avatar"
              shape="circle"
              isCroppedFace
              accentColor="var(--gi-geo)"
              className="h-[52px] w-[52px] shrink-0 rounded-full border-0 ring-1 ring-white/[0.12]"
            />

            <div className="min-w-0 flex-1 [text-shadow:0_1px_8px_rgba(12,11,14,0.92)]">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <h1 className="font-display text-[24px] font-semibold tracking-[-0.02em] leading-tight text-[var(--text-primary)] truncate">
                  {profile.player.nickname}
                </h1>
              </div>

              {/* Clean dot-separated metadata rail */}
              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-[var(--text-muted)]">
                <span className="tabular-nums-ui font-medium text-[var(--gi-geo)]">
                  AR {profile.player.level}
                </span>
                {profile.player.world_level !== null && (
                  <>
                    <span
                      aria-hidden="true"
                      className="text-[var(--text-subtle)]/65"
                    >
                      ·
                    </span>
                    <span className="tabular-nums-ui text-[var(--text-secondary)]">
                      WL {profile.player.world_level}
                    </span>
                  </>
                )}
                {serverLabel && (
                  <>
                    <span
                      aria-hidden="true"
                      className="text-[var(--text-subtle)]/65"
                    >
                      ·
                    </span>
                    <span>{serverLabel}</span>
                  </>
                )}
                {profile.player.uid && (
                  <>
                    <span
                      aria-hidden="true"
                      className="text-[var(--text-subtle)]/65"
                    >
                      ·
                    </span>
                    <MaskedUid
                      uid={profile.player.uid}
                      prefix="UID"
                      copyLabel="Genshin UID"
                    />
                  </>
                )}
                {profile.player.uid && (
                  <>
                    <span
                      aria-hidden="true"
                      className="text-[var(--text-subtle)]/65"
                    >
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        openProfileExternal(
                          `https://enka.network/u/${profile.player.uid}/`
                        )
                      }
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

          {/* Right Compact Inline Architectural Stat Metrics */}
          {headerMetrics.length > 0 && (
            <div className="flex items-center divide-x divide-white/[0.1] shrink-0 [text-shadow:0_1px_8px_rgba(12,11,14,0.9)]">
              {headerMetrics.map((m) => (
                <div
                  key={m.label}
                  className="px-3 first:pl-0 last:pr-0 text-left"
                >
                  <div className="text-[10.5px] font-medium leading-none text-[var(--text-primary)]/80 whitespace-nowrap">
                    {m.label}
                  </div>
                  <div className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)] whitespace-nowrap">
                    <DossierMetricValue value={m.value} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </header>

      {/* Full-Bleed Character Build Studio OR Tabbed Profile Body (Fluid View Swap) */}
      <AnimatePresence mode="wait" initial={false}>
        {studioChar ? (
          <motion.div
            key="gi-build-studio"
            initial={
              enableAnimations ? { opacity: 0, y: 10, scale: 0.99 } : false
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              enableAnimations
                ? { opacity: 0, y: -6, scale: 0.992 }
                : undefined
            }
            transition={
              enableAnimations
                ? { duration: 0.22, ease: gentleEase }
                : instantTransition
            }
          >
            {renderCharacterBuildStudio()}
          </motion.div>
        ) : (
          <motion.div
            key="gi-tabbed-body"
            initial={enableAnimations ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={enableAnimations ? { opacity: 0, y: -6 } : undefined}
            transition={
              enableAnimations
                ? { duration: 0.18, ease: gentleEase }
                : instantTransition
            }
            className="space-y-4"
          >
            {/* Gliding Spring Underline Tabs */}
            {tabOptions.length > 1 && (
              <ProfileTabs
                accentColor="var(--gi-geo)"
                value={effectiveTab}
                options={tabOptions}
                onChange={(next) => {
                  setActiveTab(next);
                  setExpandedCycleId(null);
                }}
              />
            )}

            <ProfileTabPanel
              tabKey={effectiveTab}
              direction={tabDir}
              className="space-y-4"
            >
              {/* 2. SUMMARY TAB — Full-Width Live Showcase Stage + Endgame Cycles + Ledger & Investment */}
              {effectiveTab === "overview" && (
                <div className="space-y-5">
                  {/* BAND 1 — Full-Width Interactive LIVE SHOWCASE SPOTLIGHT */}
                  {spotlightChar ? (
                    <div>
                      <section
                        aria-label="Live character showcase spotlight"
                        className="surface-card relative rounded-2xl overflow-hidden transition-[background-image] duration-300"
                        style={{
                          backgroundImage: `radial-gradient(560px 360px at 18% 30%, color-mix(in srgb, ${spotlightPalette.bright} 16%, transparent), transparent 74%)`,
                        }}
                      >
                        <div className="grid grid-cols-1 md:grid-cols-12 min-h-[310px]">
                          {/* Left Art Plate — Overlapped Simultaneous Directional Slide (Zero Blank Flash!) */}
                          <div
                            className="relative min-h-[250px] md:min-h-[316px] md:col-span-4 overflow-hidden"
                            style={{
                              maskImage:
                                "linear-gradient(to right, black 56%, transparent 100%)",
                              WebkitMaskImage:
                                "linear-gradient(to right, black 56%, transparent 100%)",
                            }}
                          >
                            <AnimatePresence
                              initial={false}
                              custom={spotlightDir}
                            >
                              <motion.div
                                key={spotlightChar.id}
                                custom={spotlightDir}
                                initial={
                                  enableAnimations
                                    ? {
                                        opacity: 0,
                                        x: spotlightDir * 30,
                                        scale: 1.035,
                                      }
                                    : false
                                }
                                animate={{ opacity: 1, x: 0, scale: 1 }}
                                exit={
                                  enableAnimations
                                    ? {
                                        opacity: 0,
                                        x: spotlightDir * -24,
                                        scale: 0.975,
                                      }
                                    : undefined
                                }
                                transition={
                                  enableAnimations
                                    ? deckSpring
                                    : instantTransition
                                }
                                className="absolute inset-0 z-10"
                              >
                                <PortraitFrame
                                  src={
                                    spotlightChar.portrait_url ||
                                    spotlightChar.icon_url
                                  }
                                  fallbackSrc={spotlightChar.icon_url}
                                  alt={spotlightChar.name}
                                  variant="bust"
                                  focalPosition={getGenshinPortraitFocal(
                                    spotlightChar.id
                                  )}
                                  scrim={false}
                                  accentColor={spotlightPalette.bright}
                                  className="!absolute inset-0 h-full w-full !bg-transparent"
                                />
                              </motion.div>
                            </AnimatePresence>
                            {/* Soft bottom fade */}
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
                            key={`spotlight-sheet-${spotlightChar.id}`}
                            initial={
                              enableAnimations
                                ? { opacity: 0, x: spotlightDir * 14 }
                                : false
                            }
                            animate={{ opacity: 1, x: 0 }}
                            transition={
                              enableAnimations
                                ? { duration: 0.21, ease: gentleEase }
                                : instantTransition
                            }
                            className={cn(
                              "md:col-span-8 relative z-20 px-6 py-5 flex flex-col justify-between gap-4 overflow-hidden",
                              showDitherTextures && "surface-dot-grid"
                            )}
                          >
                            {/* Subtle Halcyon dither bloom in open right negative space */}
                            <ProfileDitherOverlay
                              className="right-0 top-0 h-32 w-56 max-w-[52%] opacity-[0.24]"
                              style={{
                                maskImage: CORNER_DITHER_TR_MASK,
                                WebkitMaskImage: CORNER_DITHER_TR_MASK,
                                backgroundPosition: hashProfileDitherOffset(
                                  `spot:${spotlightChar.id}`
                                ),
                              }}
                            />

                            {/* Header: Name + Friendship + Element/Weapon/Lv/C-Pips */}
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em] leading-tight text-[var(--text-primary)] truncate">
                                  {spotlightChar.name}
                                </h2>
                                {spotlightChar.friendship !== null && (
                                  <span className="tabular-nums-ui shrink-0 text-[10.5px] font-medium text-[var(--text-subtle)]">
                                    Friendship {spotlightChar.friendship}
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--text-muted)]">
                                <span className="inline-flex items-center gap-1">
                                  <GenshinElementIcon
                                    element={spotlightChar.element}
                                    className="h-3.5 w-3.5 shrink-0"
                                    style={{ color: spotlightPalette.cssVar }}
                                  />
                                  <span
                                    className="font-medium"
                                    style={{ color: spotlightPalette.cssVar }}
                                  >
                                    {spotlightChar.element ||
                                      spotlightPalette.label}
                                  </span>
                                </span>
                                {spotlightChar.role && (
                                  <>
                                    <span
                                      aria-hidden="true"
                                      className="text-[var(--text-subtle)]/65"
                                    >
                                      ·
                                    </span>
                                    <span>{spotlightChar.role}</span>
                                  </>
                                )}
                                <span
                                  aria-hidden="true"
                                  className="text-[var(--text-subtle)]/65"
                                >
                                  ·
                                </span>
                                <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                                  Lv. {spotlightChar.level}
                                </span>
                                <span
                                  aria-hidden="true"
                                  className="text-[var(--text-subtle)]/65"
                                >
                                  ·
                                </span>
                                <ProgressionPips
                                  count={spotlightChar.rank}
                                  max={6}
                                  shape="diamond"
                                  color={spotlightPalette.cssVar}
                                  label={`C${spotlightChar.rank}`}
                                  compact
                                />
                              </div>
                            </div>

                            {/* 4 Headline Combat Stats + Borderless Crit Ratio / CV Readout */}
                            {spotlightPrimaryKpis.length > 0 && (
                              <div className="space-y-2">
                                {(spotlightCrit ||
                                  spotlightCv.totalSubstatCv > 0) && (
                                  <div
                                    className="tabular-nums-ui flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-[11.5px]"
                                    title={spotlightCrit?.tooltip}
                                  >
                                    {spotlightCrit && (
                                      <>
                                        <span className="text-[var(--text-subtle)]">
                                          Crit Ratio
                                        </span>
                                        <span
                                          className={cn(
                                            "font-semibold",
                                            spotlightCrit.balanced
                                              ? "text-[var(--tone-success)]"
                                              : "text-[var(--text-secondary)]"
                                          )}
                                        >
                                          1 : {spotlightCrit.ratioText}
                                        </span>
                                      </>
                                    )}
                                    {spotlightCv.totalSubstatCv > 0 && (
                                      <span
                                        className="font-semibold"
                                        style={{
                                          color: getGiBuildCvColor(
                                            spotlightCv.totalSubstatCv
                                          ),
                                        }}
                                      >
                                        {spotlightCrit ? "· " : ""}
                                        {spotlightCv.totalSubstatCv.toFixed(1)}{" "}
                                        CV
                                      </span>
                                    )}
                                  </div>
                                )}

                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-3 sm:divide-x sm:divide-white/[0.06] pt-0.5">
                                  {spotlightPrimaryKpis.map(
                                    ({ stat, label, tone }, idx) => (
                                      <div
                                        key={stat.name}
                                        title={formatStatBreakdownTitle(stat)}
                                        className={cn(
                                          "min-w-0",
                                          idx > 0 && "sm:pl-4",
                                          idx <
                                            spotlightPrimaryKpis.length - 1 &&
                                            "sm:pr-3"
                                        )}
                                      >
                                        <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                                          {label}
                                        </div>
                                        <div className="mt-1 flex items-baseline gap-1.5">
                                          <span
                                            className="font-display tabular-nums-ui text-[21px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)] whitespace-nowrap"
                                            style={
                                              tone === "crit"
                                                ? { color: "var(--gi-geo)" }
                                                : tone === "dmg"
                                                ? {
                                                    color:
                                                      spotlightPalette.cssVar,
                                                  }
                                                : undefined
                                            }
                                          >
                                            <DossierMetricValue
                                              value={stat.total}
                                            />
                                          </span>
                                        </div>
                                      </div>
                                    )
                                  )}
                                </div>
                              </div>
                            )}

                            {/* Compact Weapon, Artifact Sets & Talents Row */}
                            {(spotlightChar.weapon ||
                              spotlightChar.set_bonuses.length > 0 ||
                              spotlightCombatTalents.length > 0) && (
                              <div className="border-t border-white/[0.06] pt-3 space-y-2">
                                {(spotlightChar.weapon ||
                                  spotlightChar.set_bonuses.length > 0) && (
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    {spotlightChar.weapon && (
                                      <SafeIcon
                                        src={spotlightChar.weapon.icon_url}
                                        alt={spotlightChar.weapon.name}
                                        fit="contain"
                                        className="h-9 w-9 shrink-0 rounded bg-white/[0.03] p-0.5"
                                      />
                                    )}
                                    <div className="min-w-0 flex-1 space-y-0.5">
                                      {spotlightChar.weapon && (
                                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                          <span
                                            className="text-[12.5px] font-medium text-[var(--text-primary)] truncate"
                                            title={spotlightChar.weapon.name}
                                          >
                                            {spotlightChar.weapon.name}
                                          </span>
                                          <span className="tabular-nums-ui shrink-0 text-[11px] font-medium text-[var(--gi-geo)]">
                                            Lv. {spotlightChar.weapon.level} · R
                                            {spotlightChar.weapon.refinement}
                                            {spotlightChar.weapon.rarity > 0
                                              ? ` · ${spotlightChar.weapon.rarity}★`
                                              : ""}
                                          </span>
                                        </div>
                                      )}
                                      {spotlightChar.set_bonuses.length > 0 && (
                                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px]">
                                          {spotlightChar.set_bonuses.map(
                                            (sb) => {
                                              const activePc =
                                                sb.count >= 4
                                                  ? 4
                                                  : sb.count >= 2
                                                  ? 2
                                                  : sb.count;
                                              return (
                                                <span
                                                  key={sb.name}
                                                  title={
                                                    sb.desc
                                                      ? `${activePc}pc ${sb.name}\n\n${sb.desc}`
                                                      : `${activePc}pc ${sb.name}`
                                                  }
                                                  className="inline-flex items-baseline gap-1 min-w-0"
                                                >
                                                  <span className="tabular-nums-ui font-semibold shrink-0 text-[var(--gi-geo)]">
                                                    {activePc}pc
                                                  </span>
                                                  <span className="truncate text-[var(--text-muted)]">
                                                    {sb.name}
                                                  </span>
                                                </span>
                                              );
                                            }
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                )}

                                {spotlightCombatTalents.length > 0 && (
                                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11.5px]">
                                    <span className="text-[var(--text-subtle)]">
                                      Talents
                                    </span>
                                    <span className="tabular-nums-ui inline-flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                                      {spotlightCombatTalents.map((sk, idx) => (
                                        <span
                                          key={`${sk.kind}-${sk.name}-${idx}`}
                                          title={`${sk.name} · ${sk.display_level}`}
                                          className="inline-flex items-baseline gap-1.5"
                                        >
                                          {idx > 0 && (
                                            <span
                                              aria-hidden="true"
                                              className="text-[var(--text-subtle)]/50"
                                            >
                                              /
                                            </span>
                                          )}
                                          <span className="inline-flex items-baseline gap-1">
                                            <span className="text-[var(--text-muted)]">
                                              {shortenGiTalentKind(sk.kind)}
                                            </span>
                                            <span
                                              className={cn(
                                                "font-semibold",
                                                sk.level >= 10
                                                  ? "text-[var(--gi-geo)]"
                                                  : "text-[var(--text-primary)]"
                                              )}
                                            >
                                              {sk.level > 0
                                                ? sk.level
                                                : sk.display_level}
                                            </span>
                                          </span>
                                        </span>
                                      ))}
                                    </span>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Action Footer */}
                            <div className="border-t border-white/[0.06] pt-3 flex flex-wrap items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  openStudio(spotlightChar.id, "overview")
                                }
                                className="btn-tactile btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)]"
                              >
                                <span>Inspect full build</span>
                                <ArrowUpRight
                                  aria-hidden="true"
                                  className="h-3.5 w-3.5"
                                />
                              </button>

                              {spotlightBuildSummary && (
                                <button
                                  type="button"
                                  onClick={handleCopySpotlightBuild}
                                  title="Copy concise build summary to clipboard"
                                  className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-medium text-[var(--text-muted)] transition-colors hover:bg-white/[0.05] hover:text-[var(--text-primary)]"
                                >
                                  {spotlightCopied ? (
                                    <Check
                                      aria-hidden="true"
                                      className="h-3.5 w-3.5 text-[var(--tone-success)]"
                                    />
                                  ) : (
                                    <Copy
                                      aria-hidden="true"
                                      className="h-3.5 w-3.5"
                                    />
                                  )}
                                  <span>
                                    {spotlightCopied ? "Copied" : "Copy build"}
                                  </span>
                                </button>
                              )}
                            </div>
                          </motion.div>
                        </div>
                      </section>

                      {/* Spacious 4-Across Showcase Selector (~225px per card, untruncated full names) */}
                      {showcaseChars.length > 1 && (
                        <div
                          role="listbox"
                          aria-label="Showcase characters"
                          className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2.5"
                        >
                          {showcaseChars.map((ch) => {
                            const pal = getGenshinElementPalette(ch.element);
                            const isActive = ch.id === spotlightChar.id;
                            const cv =
                              characterCvMap.get(ch.id) ??
                              computeCharacterCv(ch, "GenshinImpact");
                            const isMaxFriend =
                              ch.friendship !== null && ch.friendship >= 10;

                            return (
                              <motion.button
                                key={ch.id}
                                type="button"
                                role="option"
                                aria-selected={isActive}
                                whileHover={
                                  enableAnimations ? { y: -1.5 } : undefined
                                }
                                whileTap={
                                  enableAnimations
                                    ? { scale: 0.985 }
                                    : undefined
                                }
                                transition={snappySpring}
                                title={`${ch.name} · Lv. ${ch.level} · C${ch.rank}${
                                  cv.totalSubstatCv > 0
                                    ? ` · ${cv.totalSubstatCv.toFixed(1)} CV`
                                    : ""
                                }${
                                  ch.friendship !== null
                                    ? ` · Friendship ${ch.friendship}`
                                    : ""
                                }`}
                                onClick={() => selectSpotlight(ch.id)}
                                style={
                                  isActive
                                    ? {
                                        backgroundColor: `color-mix(in srgb, ${pal.cssVar} 11%, var(--bg-elevated))`,
                                      }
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
                                    layoutId="gi-spotlight-active-frame"
                                    aria-hidden="true"
                                    transition={
                                      enableAnimations
                                        ? pillSpring
                                        : instantTransition
                                    }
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
                                      {ch.name}
                                    </span>
                                    {isMaxFriend && (
                                      <span
                                        title="Max Friendship 10"
                                        className="tabular-nums-ui shrink-0 text-[9.5px] font-medium text-[var(--text-subtle)]"
                                      >
                                        F10
                                      </span>
                                    )}
                                  </div>
                                  <div className="mt-1 flex items-baseline gap-1.5 tabular-nums-ui whitespace-nowrap text-[11px] leading-none">
                                    <span
                                      className="font-semibold"
                                      style={{ color: pal.cssVar }}
                                    >
                                      C{ch.rank}
                                    </span>
                                    <span
                                      aria-hidden="true"
                                      className="text-[var(--text-subtle)]/50"
                                    >
                                      ·
                                    </span>
                                    <span
                                      className="font-medium"
                                      style={{
                                        color:
                                          cv.totalSubstatCv > 0
                                            ? getGiBuildCvColor(
                                                cv.totalSubstatCv
                                              )
                                            : "var(--text-subtle)",
                                      }}
                                    >
                                      {cv.totalSubstatCv > 0
                                        ? `${Math.round(cv.totalSubstatCv)} CV`
                                        : `Lv. ${ch.level}`}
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
                      No showcase characters available for this account.
                    </div>
                  )}

                  {/* BAND 2 — Spacious Full-Width Endgame Cycles */}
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
                              {clearedEndgameCount}/{endgameItems.length}{" "}
                              cleared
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
                            const timer = formatCompactEndgameTimer(
                              item.endTime,
                              item.isPrevious
                            );
                            const expanded = expandedCycleId === item.id;
                            const pct =
                              item.maxProgress > 0
                                ? Math.min(
                                    100,
                                    Math.round(
                                      (item.progress / item.maxProgress) * 100
                                    )
                                  )
                                : 0;
                            const barColor = item.cleared
                              ? "var(--tone-success)"
                              : item.accentColor;

                            const cellBody = (
                              <>
                                <ProfileDitherOverlay
                                  className={cn(
                                    "right-0 bottom-0 h-20 w-36 max-w-[60%]",
                                    item.progress === 0
                                      ? "opacity-[0.26]"
                                      : "opacity-[0.16]"
                                  )}
                                  style={{
                                    maskImage: CORNER_DITHER_BR_MASK,
                                    WebkitMaskImage: CORNER_DITHER_BR_MASK,
                                    backgroundPosition: hashProfileDitherOffset(
                                      `eg:${item.id}:${item.name}`
                                    ),
                                  }}
                                />
                                <div className="relative z-10 flex items-center justify-between gap-2 min-w-0">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span
                                      aria-hidden="true"
                                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                                      style={{ backgroundColor: barColor }}
                                    />
                                    <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                                      {item.name}
                                    </span>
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
                                    <DossierMetricValue
                                      value={item.progressLabel}
                                      mutedDenominator
                                    />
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
                                          expanded &&
                                            "rotate-180 text-[var(--text-primary)]"
                                        )}
                                      />
                                    )}
                                  </div>
                                </div>

                                {item.maxProgress > 0 && (
                                  <div className="relative z-10 mt-3 h-[3px] w-full overflow-hidden rounded-full bg-white/[0.06]">
                                    <div
                                      className="h-full rounded-full transition-[width] duration-300 ease-[var(--ease-out)]"
                                      style={{
                                        width: `${pct}%`,
                                        backgroundColor: barColor,
                                      }}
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
                                  onClick={() =>
                                    setExpandedCycleId((cur) =>
                                      cur === item.id ? null : item.id
                                    )
                                  }
                                  style={
                                    expanded
                                      ? {
                                          backgroundColor: `color-mix(in srgb, ${barColor} 7%, transparent)`,
                                        }
                                      : undefined
                                  }
                                  className="relative overflow-hidden flex flex-col justify-between p-4 text-left transition-colors hover:bg-white/[0.025]"
                                >
                                  {cellBody}
                                </button>
                              );
                            }

                            return (
                              <div
                                key={item.id}
                                className="relative overflow-hidden flex flex-col justify-between p-4"
                              >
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
                        title={
                          activeCycle
                            ? `${activeCycle.name} — ${activeCycle.progress_label}`
                            : ""
                        }
                        accentColor={
                          activeCycle?.cleared
                            ? "var(--tone-success)"
                            : activeCycle?.id === "imaginarium_theater"
                            ? "var(--gi-electro)"
                            : activeCycle?.id === "stygian_onslaught"
                            ? "var(--gi-pyro)"
                            : "var(--gi-geo)"
                        }
                        onClose={() => setExpandedCycleId(null)}
                      >
                        {activeCycle && (
                          <div className="divide-y divide-[var(--border-hairline)] bg-[var(--bg-recessed)]">
                            {activeCycle.highlights.length > 0 && (
                              <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-[var(--border-hairline)]">
                                {activeCycle.highlights.map((hl) => (
                                  <div
                                    key={hl.label}
                                    className="flex items-center gap-2.5 bg-[var(--bg-surface)] px-3.5 py-2.5"
                                  >
                                    {hl.avatar_icon && (
                                      <SafeIcon
                                        src={hl.avatar_icon}
                                        alt=""
                                        fit="cover"
                                        className="h-8 w-8 shrink-0 rounded-lg bg-[var(--bg-icon-well)] object-top"
                                      />
                                    )}
                                    <div className="min-w-0">
                                      <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                                        {hl.label}
                                      </div>
                                      <div className="tabular-nums-ui text-[13px] font-semibold text-[var(--text-primary)]">
                                        {Number.isFinite(Number(hl.value))
                                          ? Number(hl.value).toLocaleString()
                                          : hl.value}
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
                                      getDistinctSubtitle(
                                        st.name,
                                        st.boss_name
                                      ) ||
                                      `Battle ${
                                        idx === 0
                                          ? "I"
                                          : idx === 1
                                          ? "II"
                                          : idx === 2
                                          ? "III"
                                          : idx + 1
                                      }`;
                                    const squadMembers = toGiSquadMembers(
                                      st.sides.flatMap((side) => side.avatars)
                                    );
                                    return (
                                      <div
                                        key={`${st.name}-${idx}`}
                                        className="relative flex flex-col overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
                                      >
                                        <div
                                          className="relative border-b border-[var(--border-subtle)] p-3.5 pb-3"
                                          style={{
                                            background:
                                              "radial-gradient(220px 110px at 94% 6%, color-mix(in srgb, var(--gi-pyro) 12%, transparent), transparent 72%)",
                                          }}
                                        >
                                          <div className="flex items-center justify-between gap-2">
                                            <span className="text-[10.5px] font-medium text-[var(--text-muted)] truncate">
                                              {battleLabel}
                                            </span>
                                            {st.rating && (
                                              <span className="tabular-nums-ui shrink-0 text-[12px] font-semibold text-[var(--gi-geo)]">
                                                {st.rating}
                                              </span>
                                            )}
                                          </div>

                                          <div className="mt-2.5 flex items-center gap-3">
                                            {st.boss_icon && (
                                              <div
                                                className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[#131215] p-1"
                                                style={{
                                                  background:
                                                    "radial-gradient(circle at 50% 62%, color-mix(in srgb, var(--gi-pyro) 22%, transparent), #131215 74%)",
                                                }}
                                              >
                                                <SafeIcon
                                                  src={st.boss_icon}
                                                  alt={st.name}
                                                  fit="contain"
                                                  className="h-full w-full"
                                                />
                                              </div>
                                            )}
                                            <div
                                              className="font-display min-w-0 text-[13.5px] font-semibold leading-[1.25] text-[var(--text-primary)] line-clamp-2"
                                              title={st.name}
                                            >
                                              {st.name}
                                            </div>
                                          </div>
                                        </div>

                                        {squadMembers.length > 0 && (
                                          <div className="mt-auto p-3">
                                            <EndgameSquadStrip
                                              members={squadMembers}
                                              layout="row"
                                              compact
                                            />
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : activeCycle.id === "spiral_abyss" ||
                                activeCycle.stages.some(
                                  (st) => st.sides.length >= 2
                                ) ? (
                                <div className="divide-y divide-[var(--border-hairline)] bg-[var(--bg-recessed)]">
                                  {activeCycle.stages.map((st, idx) => {
                                    const subtitle = getDistinctSubtitle(
                                      st.name,
                                      st.boss_name
                                    );
                                    return (
                                      <div
                                        key={`${st.name}-${idx}`}
                                        className="bg-[var(--bg-surface)]"
                                      >
                                        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-2.5">
                                          <div className="flex items-baseline gap-2 min-w-0">
                                            <span className="text-[12.5px] font-semibold text-[var(--text-primary)] truncate">
                                              {st.name}
                                            </span>
                                            {subtitle && (
                                              <span className="text-[11px] text-[var(--text-muted)] truncate">
                                                {subtitle}
                                              </span>
                                            )}
                                          </div>
                                          {st.rating && (
                                            <span className="tabular-nums-ui shrink-0 text-[12px] font-semibold text-[var(--gi-geo)]">
                                              {st.rating}
                                            </span>
                                          )}
                                        </div>
                                        {st.sides.length > 0 && (
                                          <div
                                            className={cn(
                                              "grid grid-cols-1 divide-y divide-[var(--border-subtle)]",
                                              st.sides.length >= 2 &&
                                                "md:grid-cols-2 md:divide-y-0 md:divide-x"
                                            )}
                                          >
                                            {st.sides.map((side, si) => (
                                              <div
                                                key={`${side.label}-${si}`}
                                                className="p-3.5 space-y-2"
                                              >
                                                {st.sides.length > 1 && (
                                                  <div className="text-[11px] font-medium text-[var(--text-muted)]">
                                                    {side.label}
                                                  </div>
                                                )}
                                                <EndgameSquadStrip
                                                  members={toGiSquadMembers(
                                                    side.avatars
                                                  )}
                                                  columns={4}
                                                />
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
                                    const isArcana =
                                      st.name.startsWith("Arcana");
                                    const isStella =
                                      st.rating.includes("★") ||
                                      st.rating
                                        .toLowerCase()
                                        .includes("stella");
                                    const subtitle = getDistinctSubtitle(
                                      st.name,
                                      st.boss_name
                                    );
                                    const squadMembers = toGiSquadMembers(
                                      st.sides.flatMap((side) => side.avatars)
                                    );
                                    return (
                                      <div
                                        key={`${st.name}-${idx}`}
                                        style={
                                          isArcana
                                            ? {
                                                backgroundImage:
                                                  "linear-gradient(135deg, color-mix(in srgb, var(--gi-electro) 8%, transparent), transparent 58%)",
                                              }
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
                                              <div
                                                className={cn(
                                                  "text-[12.5px] font-semibold leading-tight truncate",
                                                  isArcana
                                                    ? "text-[var(--gi-electro)]"
                                                    : "text-[var(--text-primary)]"
                                                )}
                                              >
                                                {st.name}
                                              </div>
                                              {subtitle && (
                                                <div className="mt-0.5 text-[11px] text-[var(--text-muted)] truncate">
                                                  {subtitle}
                                                </div>
                                              )}
                                            </div>
                                          </div>
                                          {st.rating && (
                                            <span
                                              className={cn(
                                                "tabular-nums-ui shrink-0 text-[11.5px] font-semibold",
                                                isStella
                                                  ? "text-[var(--gi-geo)]"
                                                  : "text-[var(--text-muted)]"
                                              )}
                                            >
                                              {st.rating}
                                            </span>
                                          )}
                                        </div>
                                        {squadMembers.length > 0 && (
                                          <EndgameSquadStrip
                                            members={squadMembers}
                                            columns={4}
                                            compact
                                          />
                                        )}
                                      </div>
                                    );
                                  })}
                                  {activeCycle.stages.length % 2 === 1 && (
                                    <div
                                      aria-hidden="true"
                                      className="hidden lg:block bg-[var(--bg-surface)]/40"
                                    />
                                  )}
                                </div>
                              ))}
                          </div>
                        )}
                      </EndgameClearDrawer>
                    </section>
                  )}

                  {/* BAND 3 — Monthly Income Ledger + Traveler Investment & World Strip */}
                  {(ledgerData || investmentMicroStats || hasWorldOrTcg) && (
                    <div
                      className={cn(
                        "grid gap-4",
                        ledgerData && (investmentMicroStats || hasWorldOrTcg)
                          ? "grid-cols-1 lg:grid-cols-12"
                          : "grid-cols-1"
                      )}
                    >
                      {ledgerData && profile.ledger && (
                        <DotMatrixIncomeLedger
                          ledger={profile.ledger}
                          accentColor="var(--gi-geo)"
                          className={
                            investmentMicroStats || hasWorldOrTcg
                              ? "lg:col-span-7"
                              : ""
                          }
                        />
                      )}

                      {(investmentMicroStats || hasWorldOrTcg) && (
                        <section
                          className={cn(
                            "surface-card relative rounded-2xl overflow-hidden flex flex-col justify-between",
                            showDitherTextures && "surface-dot-grid",
                            ledgerData ? "lg:col-span-5" : ""
                          )}
                        >
                          <ProfileDitherOverlay
                            className="right-0 top-0 h-20 w-44 max-w-[45%] opacity-[0.22]"
                            style={{
                              maskImage: CORNER_DITHER_TR_MASK,
                              WebkitMaskImage: CORNER_DITHER_TR_MASK,
                              backgroundPosition: hashProfileDitherOffset(
                                `inv:${profile.player.uid || "gi"}`
                              ),
                            }}
                          />
                          <div
                            className={cn(
                              "relative z-10 grid divide-white/[0.06] flex-1",
                              ledgerData
                                ? "grid-cols-2 divide-x divide-y"
                                : hasWorldOrTcg || hasFriendship
                                ? "grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x"
                                : "grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x"
                            )}
                          >
                            {investmentMicroStats && (
                              <>
                                <div className="px-4 py-3.5">
                                  <div className="text-[11px] text-[var(--text-subtle)]">
                                    5★ Roster
                                  </div>
                                  <div className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold text-[var(--gi-geo)]">
                                    {investmentMicroStats.fiveStarCount}
                                    <span className="text-[12.5px] font-normal text-[var(--text-subtle)]">
                                      {" "}
                                      / {investmentMicroStats.total}
                                    </span>
                                  </div>
                                </div>
                                <div
                                  title={`${investmentMicroStats.lv90Count} at Lv. 90+ (${investmentMicroStats.lv80PlusCount} at Lv. 80+)`}
                                  className="px-4 py-3.5"
                                >
                                  <div className="text-[11px] text-[var(--text-subtle)]">
                                    Lv. 90+ Built
                                  </div>
                                  <div className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold text-[var(--text-primary)]">
                                    {investmentMicroStats.lv90Count}
                                  </div>
                                </div>
                                <div
                                  title={investmentMicroStats.c1PlusTooltip}
                                  className="px-4 py-3.5"
                                >
                                  <div className="text-[11px] text-[var(--text-subtle)]">
                                    C1+ Limited · C6
                                  </div>
                                  <div className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold text-[var(--text-primary)]">
                                    {investmentMicroStats.c1PlusLimitedCount}
                                    <span className="ml-0.5 text-[11px] font-medium text-[var(--text-subtle)]">
                                      C1+
                                    </span>
                                    <span className="mx-1.5 text-[var(--text-subtle)]/60">
                                      ·
                                    </span>
                                    {investmentMicroStats.c6Count}
                                    <span className="ml-0.5 text-[11px] font-medium text-[var(--text-subtle)]">
                                      C6
                                    </span>
                                  </div>
                                </div>
                                <div
                                  title={
                                    investmentMicroStats.avgCv !== null
                                      ? investmentMicroStats.bestCvLabel
                                      : `${investmentMicroStats.maxFriendshipCount} of ${investmentMicroStats.total} at Friendship 10`
                                  }
                                  className="px-4 py-3.5"
                                >
                                  <div className="text-[11px] text-[var(--text-subtle)]">
                                    {investmentMicroStats.avgCv !== null
                                      ? "Avg Showcase CV"
                                      : "Max Friendship"}
                                  </div>
                                  <div
                                    className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold"
                                    style={{
                                      color:
                                        investmentMicroStats.avgCv !== null
                                          ? investmentMicroStats.avgCvColor
                                          : "var(--text-primary)",
                                    }}
                                  >
                                    {investmentMicroStats.avgCv !== null
                                      ? `${investmentMicroStats.avgCv.toFixed(1)} CV`
                                      : `${investmentMicroStats.maxFriendshipCount} F10`}
                                  </div>
                                </div>
                              </>
                            )}

                            {!ledgerData &&
                              (hasWorldOrTcg ? (
                                <button
                                  type="button"
                                  onClick={() => setActiveTab("world")}
                                  className="btn-press flex flex-col justify-center px-4 py-3.5 text-left transition-colors hover:bg-white/[0.03]"
                                >
                                  <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-subtle)]">
                                    <span>World Exploration</span>
                                    <ArrowUpRight
                                      aria-hidden="true"
                                      className="h-3 w-3"
                                    />
                                  </div>
                                  <div className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold text-[var(--gi-geo)]">
                                    {worldAvgExploration !== null
                                      ? `${worldAvgExploration.toFixed(0)}% avg`
                                      : profile.tcg
                                      ? `TCG Lv. ${profile.tcg.level}`
                                      : `${profile.homes.length} realms`}
                                  </div>
                                </button>
                              ) : hasFriendship && investmentMicroStats ? (
                                <div className="px-4 py-3.5">
                                  <div className="text-[11px] text-[var(--text-subtle)]">
                                    Max Friendship
                                  </div>
                                  <div className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold text-[var(--text-primary)]">
                                    {investmentMicroStats.maxFriendshipCount}
                                    <span className="text-[12.5px] font-normal text-[var(--text-subtle)]">
                                      {" "}
                                      F10
                                    </span>
                                  </div>
                                </div>
                              ) : null)}
                          </div>

                          {ledgerData &&
                            (hasWorldOrTcg ? (
                              <button
                                type="button"
                                onClick={() => setActiveTab("world")}
                                className="relative z-10 btn-press flex w-full items-center justify-between gap-2 border-t border-white/[0.06] px-4 py-2.5 text-left text-[11.5px] transition-colors hover:bg-white/[0.03]"
                              >
                                <span className="text-[var(--text-muted)]">
                                  World Exploration
                                  {hasFriendship &&
                                  investmentMicroStats &&
                                  investmentMicroStats.maxFriendshipCount > 0
                                    ? ` · ${investmentMicroStats.maxFriendshipCount} F10`
                                    : ""}
                                </span>
                                <span className="tabular-nums-ui inline-flex items-center gap-1 font-medium text-[var(--text-primary)]">
                                  <span>
                                    {worldAvgExploration !== null
                                      ? `${worldAvgExploration.toFixed(0)}% across ${profile.explorations.length} regions`
                                      : profile.tcg
                                      ? `TCG Lv. ${profile.tcg.level}`
                                      : `${profile.homes.length} realms`}
                                  </span>
                                  <ArrowUpRight
                                    aria-hidden="true"
                                    className="h-3 w-3 text-[var(--text-subtle)]"
                                  />
                                </span>
                              </button>
                            ) : hasFriendship && investmentMicroStats ? (
                              <div className="relative z-10 flex w-full items-center justify-between gap-2 border-t border-white/[0.06] px-4 py-2.5 text-[11.5px]">
                                <span className="text-[var(--text-muted)]">
                                  Max Friendship
                                </span>
                                <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                                  {investmentMicroStats.maxFriendshipCount} /{" "}
                                  {investmentMicroStats.total} F10
                                </span>
                              </div>
                            ) : null)}
                        </section>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* 3. CHARACTERS TAB — Multi-Select Roster Toolbar + Build Studio Launch */}
              {effectiveTab === "characters" && (
                <section className="space-y-3.5">
                  <RosterToolbar
                    search={rosterSearch}
                    onSearchChange={handleRosterSearchChange}
                    searchPlaceholder="Search name, weapon, element…"
                    sortValue={rosterSort}
                    sortOptions={giSortOptions}
                    onSortChange={handleRosterSortChange}
                    filterGroups={rosterFilterGroups}
                    totalCount={allCharacters.length}
                    filteredCount={filteredRoster.length}
                    itemLabel="characters"
                    hasActiveFilters={hasActiveRosterFilters}
                    onClearAll={clearRosterFilters}
                  />

                  {filteredRoster.length > 0 ? (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
                        {visibleRoster.map((ch) => {
                          const pal = getGenshinElementPalette(ch.element);
                          const loadedCv =
                            ch.gear.length > 0
                              ? (characterCvMap.get(ch.id)?.totalSubstatCv ?? 0)
                              : 0;
                          return (
                            <button
                              key={ch.id}
                              type="button"
                              title={
                                ch.weapon
                                  ? `${ch.name} · ${ch.weapon.name} R${ch.weapon.refinement}`
                                  : ch.name
                              }
                              onClick={() => openStudio(ch.id, "characters")}
                              style={getInteractiveCardStyle(pal.cssVar, false)}
                              className="surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl border-white/[0.06] text-left"
                            >
                              <div
                                className="relative aspect-[3/3.45] w-full overflow-hidden bg-[#131215]"
                                style={{
                                  background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${pal.bright} 20%, transparent), #131215 76%)`,
                                }}
                              >
                                <PortraitFrame
                                  src={ch.portrait_url || ch.icon_url}
                                  fallbackSrc={ch.icon_url}
                                  alt={ch.name}
                                  variant="bust"
                                  focalPosition={getGenshinPortraitFocal(ch.id)}
                                  scrim={false}
                                  accentColor={pal.bright}
                                  hoverScale
                                  className="relative z-10 h-full w-full !bg-transparent"
                                />
                                <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex items-center justify-between gap-1">
                                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#131215]/92 ring-1 ring-white/12">
                                    <GenshinElementIcon
                                      element={ch.element}
                                      className="h-3.5 w-3.5"
                                      style={{ color: pal.bright }}
                                    />
                                  </span>
                                  <span
                                    className="tabular-nums-ui rounded bg-[#131215]/92 px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-white/10"
                                    style={{ color: pal.bright }}
                                  >
                                    C{ch.rank}
                                  </span>
                                </div>

                                {loadedCv > 0 && (
                                  <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-baseline justify-end bg-gradient-to-t from-[#131215]/90 via-[#131215]/45 to-transparent px-2 pt-5 pb-1.5 text-[10px] font-semibold tabular-nums-ui leading-none">
                                    <span
                                      style={{
                                        color: getGiBuildCvColor(loadedCv),
                                      }}
                                    >
                                      {Math.round(loadedCv)} CV
                                    </span>
                                  </div>
                                )}
                              </div>
                              <div className="space-y-0.5 border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-2.5 py-2">
                                <div className="flex items-baseline justify-between gap-1.5 min-w-0">
                                  <span
                                    className="truncate text-[12px] font-medium leading-[1.2] text-[var(--text-primary)]"
                                    title={ch.name}
                                  >
                                    {ch.name}
                                  </span>
                                  <span className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--text-secondary)]">
                                    Lv. {ch.level}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-1.5 text-[10.5px]">
                                  <span className="inline-flex items-center gap-1 min-w-0 truncate text-[var(--text-muted)]">
                                    <span
                                      className="tabular-nums-ui shrink-0 font-medium"
                                      style={{
                                        color:
                                          ch.rarity >= 5
                                            ? "var(--gi-geo)"
                                            : "var(--gi-electro)",
                                      }}
                                    >
                                      {ch.rarity}★
                                    </span>
                                    <span className="truncate">
                                      {ch.role || ch.element || pal.label}
                                    </span>
                                  </span>
                                  {ch.friendship !== null && (
                                    <span className="tabular-nums-ui shrink-0 text-[var(--text-subtle)]">
                                      F{ch.friendship}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                      {filteredRoster.length > visibleRoster.length && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                            Showing {visibleRoster.length} of{" "}
                            {filteredRoster.length} characters
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setVisibleRosterCount((c) => c + 36)
                              }
                              className="btn-press rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11.5px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
                            >
                              Show{" "}
                              {Math.min(
                                36,
                                filteredRoster.length - visibleRoster.length
                              )}{" "}
                              more
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setVisibleRosterCount(filteredRoster.length)
                              }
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
                      <span>No characters match the current filters.</span>
                      <button
                        type="button"
                        onClick={clearRosterFilters}
                        className="btn-press text-[var(--text-primary)] underline-offset-2 hover:underline"
                      >
                        Clear filters
                      </button>
                    </div>
                  )}
                </section>
              )}

              {/* 4. WORLD & TCG TAB */}
              {effectiveTab === "world" && (
                <div className="space-y-4">
                  {/* Genius Invokation TCG */}
                  {profile.tcg && (
                    <section
                      className={cn(
                        "surface-card relative rounded-2xl overflow-hidden border-white/[0.06]",
                        showDitherTextures && "surface-dot-grid"
                      )}
                    >
                      <ProfileDitherOverlay
                        className="right-0 top-0 h-24 w-48 max-w-[45%] opacity-[0.22]"
                        style={{
                          maskImage: CORNER_DITHER_TR_MASK,
                          WebkitMaskImage: CORNER_DITHER_TR_MASK,
                          backgroundPosition: hashProfileDitherOffset(
                            `tcg:${profile.player.uid || "gi"}`
                          ),
                        }}
                      />
                      <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.06]">
                        <div className="lg:col-span-4 px-4 py-3.5 flex flex-col justify-between gap-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                              Genius Invokation TCG
                            </span>
                            <AsciiHalftoneAccent
                              variant="rail"
                              className="opacity-80"
                            />
                          </div>
                          <div>
                            <div className="font-display tabular-nums-ui text-[24px] font-semibold leading-none tracking-[-0.02em] text-[var(--gi-geo)]">
                              <DossierMetricValue
                                value={`Lv. ${profile.tcg.level}`}
                              />
                            </div>
                            <div className="mt-1 text-[11px] text-[var(--text-subtle)]">
                              Player level
                            </div>
                          </div>
                        </div>

                        <div
                          className={cn(
                            "px-4 py-3.5 space-y-3",
                            profile.tcg.covers.length > 0
                              ? "lg:col-span-5"
                              : "lg:col-span-8"
                          )}
                        >
                          {[
                            {
                              label: "Character cards",
                              gained: profile.tcg.avatar_cards_gained,
                              total: profile.tcg.avatar_cards_total,
                            },
                            {
                              label: "Action cards",
                              gained: profile.tcg.action_cards_gained,
                              total: profile.tcg.action_cards_total,
                            },
                          ].map((row) => {
                            const pct =
                              row.total > 0
                                ? Math.min(
                                    100,
                                    Math.round((row.gained / row.total) * 100)
                                  )
                                : 0;
                            return (
                              <div key={row.label} className="space-y-1.5">
                                <div className="flex items-baseline justify-between gap-2 text-[11.5px]">
                                  <span className="text-[var(--text-secondary)]">
                                    {row.label}
                                  </span>
                                  <span className="tabular-nums-ui inline-flex items-baseline gap-1.5 font-medium text-[var(--text-primary)]">
                                    <span>
                                      {row.gained}
                                      {row.total > 0 && (
                                        <span className="text-[var(--text-muted)]">
                                          {" "}
                                          / {row.total}
                                        </span>
                                      )}
                                    </span>
                                    {row.total > 0 && (
                                      <span className="text-[10.5px] text-[var(--text-subtle)]">
                                        ({pct}%)
                                      </span>
                                    )}
                                  </span>
                                </div>
                                <DotMatrixBar
                                  percent={pct}
                                  color="var(--gi-geo)"
                                  size="xs"
                                  ariaLabel={row.label}
                                />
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
                  {profile.homes.length > 0 &&
                    (() => {
                      const maxTrustLevel = Math.max(
                        ...profile.homes.map((h) => h.level)
                      );
                      const peakHome = profile.homes.reduce(
                        (best, cur) => (cur.comfort > best.comfort ? cur : best),
                        profile.homes[0]
                      );
                      const maxFurnishings = Math.max(
                        ...profile.homes.map((h) => h.item_num)
                      );
                      const totalVisits = Math.max(
                        ...profile.homes.map((h) => h.visit_num)
                      );

                      return (
                        <section
                          className={cn(
                            "surface-card relative rounded-2xl overflow-hidden border-white/[0.06]",
                            showDitherTextures && "surface-dot-grid"
                          )}
                        >
                          <ProfileDitherOverlay
                            className="right-0 bottom-0 h-24 w-44 max-w-[45%] opacity-[0.20]"
                            style={{
                              maskImage: CORNER_DITHER_BR_MASK,
                              WebkitMaskImage: CORNER_DITHER_BR_MASK,
                              backgroundPosition: hashProfileDitherOffset(
                                `pot:${profile.player.uid || "gi"}`
                              ),
                            }}
                          />
                          <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.06]">
                            <div className="lg:col-span-4 px-4 py-3.5 flex flex-col justify-between gap-2.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                                  Serenitea Pot
                                </span>
                                <span className="tabular-nums-ui text-[10.5px] text-[var(--text-subtle)]">
                                  {profile.homes.length}{" "}
                                  {profile.homes.length === 1
                                    ? "realm"
                                    : "realms"}
                                </span>
                              </div>

                              <div>
                                <div className="font-display tabular-nums-ui text-[24px] font-semibold leading-none tracking-[-0.02em] text-[var(--gi-dendro)]">
                                  <DossierMetricValue
                                    value={`Trust ${maxTrustLevel}`}
                                  />
                                </div>
                                <div className="tabular-nums-ui mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                                  {peakHome.comfort > 0 && (
                                    <span>
                                      <strong className="font-medium text-[var(--text-secondary)]">
                                        {peakHome.comfort.toLocaleString()}
                                      </strong>{" "}
                                      {peakHome.comfort_name ||
                                        "Adeptal Energy"}
                                    </span>
                                  )}
                                  {maxFurnishings > 0 && (
                                    <span>
                                      ·{" "}
                                      <strong className="font-medium text-[var(--text-secondary)]">
                                        {maxFurnishings.toLocaleString()}
                                      </strong>{" "}
                                      furnishings
                                    </span>
                                  )}
                                  {totalVisits > 0 && (
                                    <span>
                                      · {totalVisits.toLocaleString()} visits
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="lg:col-span-8 overflow-hidden bg-[var(--bg-recessed)]/35">
                              <div className="-mb-px -mr-px grid grid-cols-1 sm:grid-cols-2">
                                {profile.homes.map((home, idx) => (
                                  <div
                                    key={`${home.name}-${idx}`}
                                    className="flex items-center gap-3 border-b border-r border-[var(--border-hairline)] px-4 py-3"
                                  >
                                    {home.icon_url && (
                                      <SafeIcon
                                        src={home.icon_url}
                                        alt={home.name}
                                        fit="cover"
                                        className="h-10 w-16 shrink-0 rounded-md bg-[var(--bg-icon-well)] ring-1 ring-[var(--border-hairline)]"
                                      />
                                    )}
                                    <div className="min-w-0 flex-1">
                                      <div className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                                        {home.name}
                                      </div>
                                      <div className="tabular-nums-ui mt-0.5 flex items-baseline gap-1.5 text-[11px] text-[var(--text-muted)] truncate">
                                        <span className="font-semibold text-[var(--gi-dendro)]">
                                          {home.comfort.toLocaleString()}
                                        </span>
                                        {home.comfort_name && (
                                          <span className="truncate text-[var(--text-subtle)]">
                                            · {home.comfort_name}
                                          </span>
                                        )}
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
                            <Compass
                              aria-hidden="true"
                              className="h-3.5 w-3.5 text-[var(--gi-geo)]"
                            />
                            <span>World exploration</span>
                          </h3>
                          <AsciiHalftoneAccent
                            variant="rail"
                            className="hidden sm:block opacity-80"
                          />
                        </div>
                        {profile.oculi.length > 0 && (
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                            {profile.oculi.slice(0, 6).map((o) => (
                              <span key={o.key} className="tabular-nums-ui">
                                {o.label}{" "}
                                <strong className="font-medium text-[var(--text-secondary)]">
                                  {o.value}
                                </strong>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      {(() => {
                        const majorRegions = profile.explorations.filter(
                          (e) =>
                            e.region_type.toLowerCase() === "reputation" ||
                            e.sub_areas.length > 0 ||
                            e.offerings.length > 1
                        );
                        const specialRealms = profile.explorations.filter(
                          (e) => !majorRegions.includes(e)
                        );

                        const renderRegionCell = (
                          exp: (typeof profile.explorations)[number],
                          isCompact: boolean
                        ) => {
                          const done = exp.percent >= 99.9;
                          const clampedPct = Math.min(100, exp.percent);
                          const regionAccent = getRegionAccent(exp.name);
                          const accentBarColor = done
                            ? "var(--tone-success)"
                            : regionAccent;
                          const offeringsExpanded = Boolean(
                            expandedOfferingsIds[exp.id]
                          );
                          const subAreasExpanded = Boolean(
                            expandedSubAreaIds[exp.id]
                          );
                          const offeringCap = 3;
                          const visibleOfferings = offeringsExpanded
                            ? exp.offerings
                            : exp.offerings.slice(0, offeringCap);
                          const showReputation =
                            exp.level !== null &&
                            exp.region_type.toLowerCase() === "reputation";
                          const fallbackIcon =
                            exp.offerings.find((o) => Boolean(o.icon_url))
                              ?.icon_url ?? null;

                          return (
                            <div
                              key={exp.id}
                              className="flex flex-col border-b border-r border-[var(--border-hairline)] bg-[var(--bg-surface)]"
                            >
                              <div
                                className={cn(
                                  "space-y-2",
                                  isCompact ? "px-4 py-3" : "px-4 py-3.5"
                                )}
                              >
                                <div className="flex items-center justify-between gap-2.5">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <RegionEmblem
                                      src={exp.icon_url}
                                      fallbackIconUrl={fallbackIcon}
                                      name={exp.name}
                                      accent={regionAccent}
                                    />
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
                                      {isCompact &&
                                        exp.offerings.length === 1 && (
                                          <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-[var(--text-muted)] truncate">
                                            <span className="truncate">
                                              {exp.offerings[0].name}
                                            </span>
                                            <span
                                              className="tabular-nums-ui shrink-0 font-semibold"
                                              style={{ color: regionAccent }}
                                            >
                                              Lv. {exp.offerings[0].level}
                                            </span>
                                          </div>
                                        )}
                                    </div>
                                  </div>
                                  <span
                                    className="font-display tabular-nums-ui shrink-0 text-[16px] font-semibold leading-none"
                                    style={{ color: accentBarColor }}
                                  >
                                    <DossierMetricValue
                                      value={`${exp.percent.toFixed(
                                        exp.percent % 1 === 0 ? 0 : 1
                                      )}%`}
                                    />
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
                                    style={{
                                      width: `${clampedPct}%`,
                                      backgroundColor: accentBarColor,
                                    }}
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
                                          <span
                                            className="truncate text-[var(--text-secondary)]"
                                            title={off.name}
                                          >
                                            {off.name}
                                          </span>
                                        </div>
                                        <span
                                          className={cn(
                                            "tabular-nums-ui shrink-0 text-[11px] font-semibold",
                                            off.level === 0 &&
                                              "text-[var(--text-subtle)]"
                                          )}
                                          style={
                                            off.level > 0
                                              ? { color: regionAccent }
                                              : undefined
                                          }
                                        >
                                          Lv. {off.level}
                                        </span>
                                      </div>
                                    ))}
                                  </div>

                                  {exp.offerings.length > offeringCap && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedOfferingsIds((prev) => ({
                                          ...prev,
                                          [exp.id]: !prev[exp.id],
                                        }))
                                      }
                                      className="btn-press inline-flex items-center gap-1 pt-0.5 text-[10.5px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                                    >
                                      <span>
                                        {offeringsExpanded
                                          ? "Show fewer"
                                          : `Show all ${exp.offerings.length} offerings`}
                                      </span>
                                    </button>
                                  )}
                                </div>
                              )}

                              {exp.sub_areas.length > 0 && (
                                <>
                                  <button
                                    type="button"
                                    aria-expanded={subAreasExpanded}
                                    onClick={() =>
                                      setExpandedSubAreaIds((prev) => ({
                                        ...prev,
                                        [exp.id]: !prev[exp.id],
                                      }))
                                    }
                                    className="mt-auto flex w-full items-center justify-between border-t border-[var(--border-subtle)]/70 px-4 py-2 text-[11px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)]/60 hover:text-[var(--text-primary)]"
                                  >
                                    <span className="tabular-nums-ui">
                                      {exp.sub_areas.length}{" "}
                                      {exp.sub_areas.length === 1
                                        ? "sub-area"
                                        : "sub-areas"}
                                    </span>
                                    <ChevronDown
                                      aria-hidden="true"
                                      className={cn(
                                        "h-3.5 w-3.5 transition-transform duration-200",
                                        subAreasExpanded && "rotate-180"
                                      )}
                                    />
                                  </button>

                                  <AnimatePresence initial={false}>
                                    {subAreasExpanded && (
                                      <motion.div
                                        key={`subareas-${exp.id}`}
                                        variants={collapseRevealVariants}
                                        initial={
                                          enableAnimations ? "initial" : false
                                        }
                                        animate="animate"
                                        exit={
                                          enableAnimations ? "exit" : undefined
                                        }
                                        transition={
                                          enableAnimations
                                            ? undefined
                                            : instantTransition
                                        }
                                        className="overflow-hidden !mt-0"
                                      >
                                        <div className="overflow-hidden border-t border-[var(--border-subtle)]/70 bg-[var(--bg-recessed)]/55">
                                          <div className="-mb-px -mr-px grid grid-cols-1 sm:grid-cols-2">
                                            {exp.sub_areas.map((z, idx) => {
                                              const subPct = Math.min(
                                                100,
                                                z.percent
                                              );
                                              const subDone = subPct >= 99.9;
                                              return (
                                                <div
                                                  key={`${exp.id}-${z.name}-${idx}`}
                                                  className="border-b border-r border-[var(--border-subtle)]/65 px-3.5 py-2 space-y-1.5"
                                                >
                                                  <div className="flex items-baseline justify-between gap-2 text-[11px]">
                                                    <span
                                                      className="truncate text-[var(--text-secondary)]"
                                                      title={z.name}
                                                    >
                                                      {z.name}
                                                    </span>
                                                    <span
                                                      className="tabular-nums-ui shrink-0 font-semibold"
                                                      style={{
                                                        color: subDone
                                                          ? "var(--tone-success)"
                                                          : "var(--text-primary)",
                                                      }}
                                                    >
                                                      {subPct.toFixed(
                                                        subPct % 1 === 0 ? 0 : 1
                                                      )}
                                                      %
                                                    </span>
                                                  </div>
                                                  <div
                                                    role="progressbar"
                                                    aria-label={`${z.name} exploration`}
                                                    aria-valuenow={Math.round(
                                                      subPct
                                                    )}
                                                    aria-valuemin={0}
                                                    aria-valuemax={100}
                                                    className="h-[2px] w-full overflow-hidden rounded-full bg-white/[0.06]"
                                                  >
                                                    <div
                                                      className="h-full rounded-full"
                                                      style={{
                                                        width: `${subPct}%`,
                                                        backgroundColor: subDone
                                                          ? "var(--tone-success)"
                                                          : regionAccent,
                                                      }}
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
                            {majorRegions.length > 0 && (
                              <div className="surface-card rounded-2xl overflow-hidden">
                                <div className="-mb-px -mr-px grid grid-cols-1 md:grid-cols-2">
                                  {majorRegions.map((exp) =>
                                    renderRegionCell(exp, false)
                                  )}
                                </div>
                              </div>
                            )}
                            {specialRealms.length > 0 && (
                              <div className="space-y-2">
                                <div className="flex items-center gap-2.5">
                                  <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
                                    Special realms &amp; regions
                                  </span>
                                  <AsciiHalftoneAccent
                                    variant="rail"
                                    className="hidden sm:block opacity-70"
                                  />
                                </div>
                                <div className="surface-card rounded-2xl overflow-hidden">
                                  <div className="-mb-px -mr-px grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                                    {specialRealms.map((exp) =>
                                      renderRegionCell(exp, true)
                                    )}
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </section>
                  )}

                  {/* Treasure Chests Summary Strip */}
                  {profile.chests.length > 0 && (
                    <section
                      aria-label="Treasure chests opened"
                      className={cn(
                        "surface-card relative overflow-hidden rounded-2xl",
                        showDitherTextures && "surface-dot-grid"
                      )}
                    >
                      <ProfileDitherOverlay
                        className="right-0 bottom-0 h-16 w-40 max-w-[45%] opacity-[0.20]"
                        style={{
                          maskImage: CORNER_DITHER_BR_MASK,
                          WebkitMaskImage: CORNER_DITHER_BR_MASK,
                          backgroundPosition: hashProfileDitherOffset(
                            `chests:${profile.player.uid || "gi"}`
                          ),
                        }}
                      />
                      <div className="relative z-10 flex flex-wrap items-center justify-between gap-x-5 gap-y-2 px-4 py-3 text-[11.5px]">
                        <div className="flex items-center gap-2.5">
                          <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                            Chests opened
                          </span>
                          <AsciiHalftoneAccent
                            variant="rail"
                            className="hidden sm:block opacity-75"
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                          {profile.chests.map((chest) => (
                            <span
                              key={chest.key}
                              className="tabular-nums-ui inline-flex items-baseline gap-1.5"
                            >
                              <span className="text-[var(--text-muted)]">
                                {chest.label}
                              </span>
                              <span className="font-semibold text-[var(--text-primary)]">
                                {chest.value}
                              </span>
                            </span>
                          ))}
                        </div>
                      </div>
                    </section>
                  )}
                </div>
              )}
            </ProfileTabPanel>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
