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
  Copy,
} from "../icons";
import { cn } from "../../lib/utils";
import { halcyonToast } from "../../lib/halcyonToast";
import { deckSpring, gentleEase, instantTransition, pillSpring, snappySpring } from "../../lib/motion";
import { useVisualPrefs } from "../../lib/preferences";
import {
  classifyCritStat,
  computeCharacterCv,
  cvTierColor,
  cvTierLabel,
  parseStatPercent,
  type CharacterCvSummary,
} from "../../lib/buildRating";
import type {
  EndgameModeEntry,
  HoyoCharacter,
  HoyoProfile,
  HoyoSetBonus,
} from "../../lib/tauri";
import { MaskedUid } from "../AccountConnectPrimitives";
import { DotMatrixBar } from "../DotMatrixBar";
import type { SelectOption } from "../HalcyonSelect";
import { SegmentedControl } from "../SegmentedControl";
import { HsrElementIcon } from "./GameElementIcons";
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
  getHsrCombatTypePalette,
  getInteractiveCardStyle,
  hashProfileDitherOffset,
  openProfileExternal,
  useTabDirection,
  type EndgameCycleItem,
  type EndgameSquadMember,
  type ProfileTabOption,
  type RosterFilterGroup,
} from "./ProfilePrimitives";

const HSR_COMBAT_TYPES = [
  "Physical",
  "Fire",
  "Ice",
  "Lightning",
  "Wind",
  "Quantum",
  "Imaginary",
] as const;

const HSR_CORE_PATHS: readonly { id: string; label: string }[] = [
  { id: "Destruction", label: "Destruction" },
  { id: "Hunt", label: "Hunt" },
  { id: "Erudition", label: "Erudition" },
  { id: "Harmony", label: "Harmony" },
  { id: "Nihility", label: "Nihility" },
  { id: "Preservation", label: "Preservation" },
  { id: "Abundance", label: "Abundance" },
  { id: "Remembrance", label: "Remembrance" },
];

/** Permanent standard-banner 5★ character IDs (excluded from Limited E1+ count). */
const HSR_STANDARD_5STAR_IDS = new Set<number>([
  1003, // Himeko
  1004, // Welt
  1101, // Bronya
  1104, // Gepard
  1107, // Clara
  1209, // Yanqing
  1211, // Bailu
]);

type HsrCrewSort = "level" | "rarity" | "eidolons" | "name";
type HsrTab = "overview" | "crew" | "universe";
const HSR_TAB_ORDER: readonly HsrTab[] = ["overview", "crew", "universe"];

const HSR_SORT_OPTIONS: SelectOption[] = [
  { value: "level", label: "Sort: Level" },
  { value: "rarity", label: "Sort: Rarity" },
  { value: "eidolons", label: "Sort: Eidolon" },
  { value: "name", label: "Sort: A–Z" },
];

function normalizeHsrStatName(name: string): string {
  return name.replace(/\u00a0/g, " ").trim().toLowerCase();
}

function normalizeHsrPathKey(path: string): string {
  const norm = path.replace(/\u00a0/g, " ").trim().toLowerCase();
  if (norm === "the hunt" || norm === "hunt") return "hunt";
  return norm;
}

function isTrailblazerUnit(ch: HoyoCharacter): boolean {
  return (
    (ch.id >= 8000 && ch.id < 9000) ||
    ch.name.toLowerCase().includes("trailblazer")
  );
}

interface HsrCritInsight {
  crText: string;
  cdText: string;
  ratioText: string;
  balanced: boolean;
  cue: string | null;
  tooltip: string;
}

function computeHsrCritInsight(
  stats: HoyoCharacter["stats"]
): HsrCritInsight | null {
  let crStat: HoyoCharacter["stats"][number] | null = null;
  let cdStat: HoyoCharacter["stats"][number] | null = null;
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

function getHsrSpdBreakpoint(
  raw: string
): { label: string; tooltip: string } | null {
  const spd = Number.parseFloat(raw.replace(/,/g, "").trim());
  if (!Number.isFinite(spd) || spd < 134) return null;
  if (spd >= 160) {
    return {
      label: "160+",
      tooltip: "160+ SPD breakpoint — 4 actions in first 2 MoC cycles",
    };
  }
  if (spd >= 143) {
    return {
      label: "143+",
      tooltip: "143+ SPD breakpoint — 5 actions in first 3 MoC cycles",
    };
  }
  return {
    label: "134+",
    tooltip: "134+ SPD breakpoint — 2 actions in Cycle 0 of MoC",
  };
}

function getCharacterSpdInfo(ch: HoyoCharacter): {
  value: number;
  text: string;
  breakpoint: { label: string; tooltip: string } | null;
} | null {
  const spdStat = ch.stats.find((st) => {
    const n = normalizeHsrStatName(st.name);
    return n === "spd" || n === "speed";
  });
  if (!spdStat) return null;
  const value = Number.parseFloat(spdStat.total.replace(/,/g, "").trim());
  if (!Number.isFinite(value) || value <= 0) return null;
  return {
    value,
    text: spdStat.total,
    breakpoint: getHsrSpdBreakpoint(spdStat.total),
  };
}

/** Borderless per-piece CV tier color for fast Relic & Planar scanning. */
function getHsrPieceCvColor(cv: number): string {
  if (cv >= 36) return "#efd28d";
  if (cv >= 26) return "var(--tone-warning)";
  if (cv >= 18) return "var(--tone-success)";
  return "var(--text-muted)";
}

function getHsrPieceCvTierName(cv: number): string {
  if (cv >= 36) return "Luminous";
  if (cv >= 26) return "Great";
  if (cv >= 18) return "Solid";
  return "Starter";
}

type HsrSubstatTier = "crit" | "spd" | "useful" | "flat";

/** Classifies Relic/Planar substats for visual roll-heatmap scanning. */
function classifyHsrSubstat(name: string, value: string): HsrSubstatTier {
  const norm = normalizeHsrStatName(name);
  if (classifyCritStat(norm) !== null) return "crit";
  if (norm === "spd" || norm === "speed") return "spd";

  const isPercent = value.includes("%") || norm.includes("%");
  if (
    norm === "break effect" ||
    norm === "effect hit rate" ||
    norm === "effect res" ||
    norm === "effect resistance" ||
    norm === "elation"
  ) {
    return "useful";
  }

  const isCoreBaseStat =
    norm === "hp" ||
    norm === "max hp" ||
    norm === "hp%" ||
    norm === "atk" ||
    norm === "attack" ||
    norm === "atk%" ||
    norm === "def" ||
    norm === "defense" ||
    norm === "def%" ||
    norm.startsWith("flat ");

  if (isCoreBaseStat) {
    return isPercent && !norm.startsWith("flat ") ? "useful" : "flat";
  }
  return "useful";
}

interface HsrResolvedSetBonus {
  name: string;
  count: number;
  desc: string;
  isPlanar: boolean;
}

function resolveHsrSetBonuses(ch: HoyoCharacter): HsrResolvedSetBonus[] {
  const planarSetNames = new Set<string>();
  const gearSetCounts = new Map<string, number>();

  for (const piece of ch.gear) {
    const sName = piece.set_name.trim();
    if (!sName) continue;
    gearSetCounts.set(sName, (gearSetCounts.get(sName) ?? 0) + 1);
    if (piece.category === "ornament" || piece.slot >= 5) {
      planarSetNames.add(sName.toLowerCase());
    }
  }

  if (ch.set_bonuses.length > 0) {
    const merged: HsrResolvedSetBonus[] = ch.set_bonuses
      .filter((sb: HoyoSetBonus) => sb.name.trim().length > 0 && sb.count >= 2)
      .map((sb: HoyoSetBonus) => ({
        name: sb.name.trim(),
        count: sb.count >= 4 ? 4 : 2,
        desc: sb.desc,
        isPlanar: planarSetNames.has(sb.name.trim().toLowerCase()),
      }));
    return merged.sort(
      (a, b) =>
        Number(a.isPlanar) - Number(b.isPlanar) ||
        b.count - a.count ||
        a.name.localeCompare(b.name)
    );
  }

  return Array.from(gearSetCounts.entries())
    .filter(([, count]) => count >= 2)
    .map(([name, count]) => ({
      name,
      count: count >= 4 ? 4 : 2,
      desc: "",
      isPlanar: planarSetNames.has(name.toLowerCase()),
    }))
    .sort(
      (a, b) =>
        Number(a.isPlanar) - Number(b.isPlanar) ||
        b.count - a.count ||
        a.name.localeCompare(b.name)
    );
}

function buildHsrDiscordSummary(
  ch: HoyoCharacter,
  substatCv: number,
  crit: HsrCritInsight | null
): string {
  const parts: string[] = [`${ch.name} E${ch.rank} Lv.${ch.level}`];
  if (ch.weapon) {
    parts.push(`${ch.weapon.name} S${ch.weapon.refinement}`);
  }
  if (crit) {
    parts.push(`${crit.crText} CR / ${crit.cdText} CD`);
  }
  const spd = getCharacterSpdInfo(ch);
  if (spd) {
    parts.push(`${spd.text} SPD`);
  }

  const resolvedSets = resolveHsrSetBonuses(ch);
  if (resolvedSets.length > 0) {
    parts.push(
      resolvedSets.map((sb) => `${sb.count}pc ${sb.name}`).join(" + ")
    );
  }

  const combatTraces = ch.skills.filter(
    (s) => !s.kind.toLowerCase().includes("tech") && s.level > 0
  );
  if (combatTraces.length > 0) {
    parts.push(`Traces ${combatTraces.map((s) => s.level).join("/")}`);
  }
  if (substatCv > 0) {
    parts.push(`${substatCv.toFixed(1)} CV`);
  }
  return parts.join(" · ");
}

const HSR_PORTRAIT_DEFAULT_FOCAL = "50% 6%";
/**
 * Empirically audited `object-position` overrides for HSR 376×512 character
 * portraits — preserves tall hats/ears/crowns near the top edge, raises
 * low-framed heads (e.g. Trailblazer), and centers faces in narrow spotlight bays.
 */
const HSR_PORTRAIT_FOCAL_OVERRIDES: Record<number, string> = {
  1005: "57% 6%", // Kafka
  1006: "56% 3%", // Silver Wolf
  1013: "57% 4%", // Herta
  1014: "56% 6%", // Saber
  1015: "56% 6%", // Archer
  1102: "42% 10%", // Seele
  1111: "42% 6%", // Luka
  1112: "56% 14%", // Topaz & Numby
  1202: "56% 4%", // Tingyun
  1203: "43% 6%", // Luocha
  1210: "44% 6%", // Guinaifen
  1211: "50% 1%", // Bailu
  1213: "44% 4%", // Dan Heng • Imbibitor Lunae
  1217: "50% 2%", // Huohuo
  1218: "46% 1%", // Jiaoqiu
  1220: "46% 1%", // Feixiao
  1222: "44% 6%", // Lingsha
  1224: "56% 4%", // March 7th (Hunt)
  1225: "50% 1%", // Fugue
  1301: "44% 6%", // Gallagher
  1302: "45% 6%", // Argenti
  1303: "55% 12%", // Ruan Mei
  1306: "50% 1%", // Sparkle
  1308: "44% 6%", // Acheron
  1313: "45% 4%", // Sunday
  1314: "50% 1%", // Jade
  1401: "57% 1%", // The Herta
  1406: "54% 2%", // Cipher
  1407: "56% 10%", // Castorice
  1409: "50% 1%", // Hyacine
  1413: "45% 6%", // Evernight
  1502: "45% 6%", // Yao Guang
  1505: "50% 1%", // Evanescia
  1506: "57% 4%", // Silver Wolf LV.999
  1507: "44% 12%", // Mortenax Blade
  1508: "50% 1%", // Rin Tohsaka
  1509: "44% 12%", // Gilgamesh
  1510: "45% 6%", // Himeko • Nova
  1511: "50% 1%", // Aeon Aha
  8010: "46% 22%", // Trailblazer
};

function getHsrPortraitFocal(id: number): string {
  return HSR_PORTRAIT_FOCAL_OVERRIDES[id] ?? HSR_PORTRAIT_DEFAULT_FOCAL;
}

function shortenHsrStat(name: string, compact = true): string {
  const trimmed = name.replace(/\u00a0/g, " ").trim();
  const norm = trimmed.toLowerCase();
  if (norm === "max hp" || norm === "hp") return "HP";
  if (norm === "atk" || norm === "attack") return "ATK";
  if (norm === "def" || norm === "defense") return "DEF";
  if (norm === "spd" || norm === "speed") return "SPD";
  if (norm === "crit rate" || norm === "critical rate") return "CRIT Rate";
  if (
    norm === "crit dmg" ||
    norm === "crit damage" ||
    norm === "critical dmg"
  ) {
    return "CRIT DMG";
  }
  if (
    norm === "energy regeneration rate" ||
    norm === "energy regen" ||
    norm === "energy recharge"
  ) {
    return "ERR";
  }
  if (norm === "effect hit rate") return "EHR";
  if (norm === "effect res" || norm === "effect resistance") {
    return "Effect RES";
  }
  if (norm === "break effect") return compact ? "Break" : "Break Effect";
  if (norm === "outgoing healing boost" || norm === "outgoing healing") {
    return compact ? "Healing" : "Healing Boost";
  }
  if (norm === "elation") return "Elation";
  const dmgBoostMatch = trimmed.match(/^(.+?)\s+DMG\s+Boost$/i);
  if (dmgBoostMatch) return `${dmgBoostMatch[1]} DMG`;
  return trimmed;
}

function getHsrStatPriority(name: string): number {
  const norm = normalizeHsrStatName(name);
  if (norm === "crit rate" || norm === "critical rate") return 0;
  if (
    norm === "crit dmg" ||
    norm === "crit damage" ||
    norm === "critical dmg"
  ) {
    return 1;
  }
  if (norm === "spd" || norm === "speed") return 2;
  if (norm === "atk" || norm === "attack") return 3;
  if (
    norm === "energy regeneration rate" ||
    norm === "energy regen" ||
    norm === "energy recharge"
  ) {
    return 4;
  }
  if (norm === "break effect") return 5;
  if (norm === "effect hit rate") return 6;
  if (norm === "elation") return 7;
  if (norm === "max hp" || norm === "hp") return 8;
  if (norm.includes("dmg")) return 9;
  if (norm.includes("healing")) return 10;
  if (norm === "def" || norm === "defense") return 20;
  if (norm === "effect res" || norm === "effect resistance") return 21;
  return 30;
}

function getHsrKpiHighlight(
  name: string,
  accentVar: string
): { color: string } | null {
  const norm = normalizeHsrStatName(name);
  if (
    norm === "crit rate" ||
    norm === "critical rate" ||
    norm === "crit dmg" ||
    norm === "crit damage" ||
    norm === "critical dmg"
  ) {
    return { color: "var(--hsr-imaginary)" };
  }
  if (norm === "spd" || norm === "speed") {
    return { color: accentVar };
  }
  return null;
}

function shortenHsrTraceKind(kind: string): string {
  const trimmed = kind.replace(/\u00a0/g, " ").trim();
  const norm = trimmed.toLowerCase();
  if (norm.includes("memo")) {
    if (norm.includes("talent")) return "Memo T";
    if (norm.includes("skill")) return "Memo S";
    return "Memo";
  }
  if (norm.includes("elation")) return "Elation";
  if (norm.includes("basic")) return "Basic";
  if (norm.includes("ultimate") || norm === "ult") return "Ult";
  if (norm.includes("talent")) return "Talent";
  if (norm.includes("technique") || norm === "tech") return "Tech";
  if (norm.includes("skill")) return "Skill";
  return trimmed || "Trace";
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

function formatStatDisplay(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^([+-]?)(\d{4,})(\.\d+)?(%?)$/);
  if (!match) return raw;
  const [, sign, intPart, frac = "", suffix = ""] = match;
  return `${sign}${Number(intPart).toLocaleString("en-US")}${frac}${suffix}`;
}

export function StarRailProfileView({
  profile,
  fallbackModes,
}: {
  profile: HoyoProfile;
  fallbackModes: EndgameModeEntry[];
}) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const [activeTab, setActiveTab] = useState<HsrTab>("overview");
  const [returnTab, setReturnTab] = useState<HsrTab>("overview");
  const [spotlightId, setSpotlightId] = useState<number | null>(null);
  const [spotlightDir, setSpotlightDir] = useState<-1 | 1>(1);
  const [studioCharId, setStudioCharId] = useState<number | null>(null);
  const [studioDir, setStudioDir] = useState<-1 | 1>(1);
  const [cyclePeriod, setCyclePeriod] = useState<"current" | "previous">(
    "current"
  );
  const [selectedCombatTypes, setSelectedCombatTypes] = useState<string[]>([]);
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [selectedRarities, setSelectedRarities] = useState<string[]>([]);
  const [crewSort, setCrewSort] = useState<HsrCrewSort>("level");
  const [rosterSearch, setRosterSearch] = useState("");
  const deferredRosterSearch = useDeferredValue(rosterSearch);
  const [visibleRosterCount, setVisibleRosterCount] = useState(36);
  const [expandedCycleId, setExpandedCycleId] = useState<string | null>(null);
  const [failedBannerUrl, setFailedBannerUrl] = useState<string | null>(null);
  const [spotlightCopied, setSpotlightCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  // Reset per-account interactive states cleanly when switching accounts
  useEffect(() => {
    setStudioCharId(null);
    setSpotlightId(null);
    setExpandedCycleId(null);
    setVisibleRosterCount(36);
  }, [profile.player.uid]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  /** Unified deduplicated character pool (prefers richer build records). */
  const allCharacters = useMemo(() => {
    const map = new Map<number, HoyoCharacter>();
    for (const c of profile.roster) {
      map.set(c.id, c);
    }
    for (const c of profile.showcase) {
      const existing = map.get(c.id);
      if (
        !existing ||
        c.gear.length > existing.gear.length ||
        c.stats.length > existing.stats.length
      ) {
        map.set(c.id, c);
      }
    }
    return Array.from(map.values());
  }, [profile.roster, profile.showcase]);

  const showcaseSource = useMemo(() => {
    if (profile.showcase.length > 0) return profile.showcase;
    return [...profile.roster]
      .sort(
        (a, b) =>
          b.level - a.level ||
          b.rarity - a.rarity ||
          b.rank - a.rank ||
          b.gear.length - a.gear.length
      )
      .slice(0, 4);
  }, [profile.showcase, profile.roster]);

  const supportUnits = useMemo(() => {
    const sups = showcaseSource.filter((c) => c.is_support);
    return (sups.length > 0 ? sups : showcaseSource).slice(0, 3);
  }, [showcaseSource]);

  const companionIds = useMemo(
    () => new Set(supportUnits.map((c) => c.id)),
    [supportUnits]
  );

  const starfaringCompanions = useMemo(
    () => showcaseSource.filter((c) => !companionIds.has(c.id)).slice(0, 5),
    [showcaseSource, companionIds]
  );

  const overviewShowcaseChars = useMemo(
    () => [...supportUnits, ...starfaringCompanions],
    [supportUnits, starfaringCompanions]
  );

  const spotlightChar = useMemo<HoyoCharacter | null>(() => {
    if (overviewShowcaseChars.length === 0) return null;
    if (spotlightId !== null) {
      const match = overviewShowcaseChars.find((c) => c.id === spotlightId);
      if (match) return match;
    }
    return overviewShowcaseChars[0] ?? null;
  }, [overviewShowcaseChars, spotlightId]);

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
        ? getHsrCombatTypePalette(spotlightChar.element)
        : getHsrCombatTypePalette("Lightning"),
    [spotlightChar]
  );

  const spotlightCv = useMemo(
    () => computeCharacterCv(spotlightChar, "StarRail"),
    [spotlightChar]
  );

  const spotlightCrit = useMemo(
    () => (spotlightChar ? computeHsrCritInsight(spotlightChar.stats) : null),
    [spotlightChar]
  );

  const spotlightSets = useMemo(
    () => (spotlightChar ? resolveHsrSetBonuses(spotlightChar) : []),
    [spotlightChar]
  );

  const spotlightPrimaryStats = useMemo(() => {
    if (!spotlightChar) return [];
    return [...spotlightChar.stats]
      .sort((a, b) => getHsrStatPriority(a.name) - getHsrStatPriority(b.name))
      .slice(0, 4);
  }, [spotlightChar]);

  const spotlightCombatTraces = useMemo(() => {
    if (!spotlightChar) return [];
    const combat = spotlightChar.skills.filter(
      (s) => !s.kind.toLowerCase().includes("tech")
    );
    return combat.length > 0 ? combat : spotlightChar.skills;
  }, [spotlightChar]);

  const spotlightBuildSummary = useMemo(
    () =>
      spotlightChar
        ? buildHsrDiscordSummary(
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

  const hasElationInRoster = useMemo(
    () =>
      profile.roster.some(
        (c) => normalizeHsrPathKey(c.role) === "elation"
      ),
    [profile.roster]
  );

  const pathFilterOptions = useMemo(() => {
    const opts = [...HSR_CORE_PATHS];
    if (hasElationInRoster) {
      opts.push({ id: "Elation", label: "Elation" });
    }
    return opts;
  }, [hasElationInRoster]);

  const toggleMulti = useCallback(
    (
      setter: React.Dispatch<React.SetStateAction<string[]>>,
      id: string
    ) => {
      setter((prev) =>
        prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
      );
      setVisibleRosterCount(36);
    },
    []
  );

  const handleRosterSearchChange = useCallback((val: string) => {
    setRosterSearch(val);
    setVisibleRosterCount(36);
  }, []);

  const handleCrewSortChange = useCallback((val: string) => {
    setCrewSort(val as HsrCrewSort);
    setVisibleRosterCount(36);
  }, []);

  const hasActiveRosterFilters =
    rosterSearch.trim().length > 0 ||
    selectedCombatTypes.length > 0 ||
    selectedPaths.length > 0 ||
    selectedRarities.length > 0;

  const clearAllRosterFilters = useCallback(() => {
    setRosterSearch("");
    setSelectedCombatTypes([]);
    setSelectedPaths([]);
    setSelectedRarities([]);
    setVisibleRosterCount(36);
  }, []);

  const rosterFilterGroups: RosterFilterGroup[] = useMemo(
    () => [
      {
        id: "combat-type",
        label: "Type",
        options: HSR_COMBAT_TYPES.map((ct) => {
          const pal = getHsrCombatTypePalette(ct);
          return {
            id: ct,
            label: ct,
            accent: pal.cssVar,
            icon: (
              <HsrElementIcon
                element={ct}
                className="h-3 w-3 shrink-0"
                style={{ color: pal.cssVar }}
              />
            ),
          };
        }),
        selected: selectedCombatTypes,
        onToggle: (id) => toggleMulti(setSelectedCombatTypes, id),
        onClear: () => {
          setSelectedCombatTypes([]);
          setVisibleRosterCount(36);
        },
      },
      {
        id: "path",
        label: "Path",
        options: pathFilterOptions.map((p) => ({
          id: p.id,
          label: p.label,
        })),
        selected: selectedPaths,
        onToggle: (id) => toggleMulti(setSelectedPaths, id),
        onClear: () => {
          setSelectedPaths([]);
          setVisibleRosterCount(36);
        },
      },
      {
        id: "rarity",
        label: "Rarity",
        options: [
          { id: "5", label: "5★", accent: "var(--hsr-imaginary)" },
          { id: "4", label: "4★", accent: "var(--hsr-lightning)" },
        ],
        selected: selectedRarities,
        onToggle: (id) => toggleMulti(setSelectedRarities, id),
        onClear: () => {
          setSelectedRarities([]);
          setVisibleRosterCount(36);
        },
      },
    ],
    [
      pathFilterOptions,
      selectedCombatTypes,
      selectedPaths,
      selectedRarities,
      toggleMulti,
    ]
  );

  const rosterMetricsMap = useMemo(() => {
    const map = new Map<
      number,
      {
        cv: CharacterCvSummary | null;
        spd: ReturnType<typeof getCharacterSpdInfo> | null;
      }
    >();
    for (const ch of profile.roster) {
      map.set(ch.id, {
        cv: ch.gear.length > 0 ? computeCharacterCv(ch, "StarRail") : null,
        spd: ch.stats.length > 0 ? getCharacterSpdInfo(ch) : null,
      });
    }
    return map;
  }, [profile.roster]);

  const showcaseCvMap = useMemo(() => {
    const map = new Map<number, CharacterCvSummary>();
    for (const ch of overviewShowcaseChars) {
      map.set(ch.id, computeCharacterCv(ch, "StarRail"));
    }
    return map;
  }, [overviewShowcaseChars]);

  const filteredRoster = useMemo(() => {
    const q = deferredRosterSearch.trim().toLowerCase();
    const combatSet = new Set(selectedCombatTypes.map((v) => v.toLowerCase()));
    const pathSet = new Set(selectedPaths.map((v) => normalizeHsrPathKey(v)));
    const raritySet = new Set(selectedRarities);

    const list = profile.roster.filter((c) => {
      if (combatSet.size > 0) {
        const typeLabel = getHsrCombatTypePalette(c.element).label.toLowerCase();
        if (
          !combatSet.has(typeLabel) &&
          !combatSet.has(c.element.toLowerCase())
        ) {
          return false;
        }
      }
      if (pathSet.size > 0 && !pathSet.has(normalizeHsrPathKey(c.role))) {
        return false;
      }
      if (raritySet.size > 0 && !raritySet.has(String(c.rarity))) {
        return false;
      }
      if (
        q &&
        !c.name.toLowerCase().includes(q) &&
        !c.element.toLowerCase().includes(q) &&
        !c.role.toLowerCase().includes(q) &&
        !(c.weapon?.name.toLowerCase().includes(q) ?? false)
      ) {
        return false;
      }
      return true;
    });

    if (crewSort === "rarity") {
      return [...list].sort(
        (a, b) =>
          b.rarity - a.rarity ||
          b.level - a.level ||
          b.rank - a.rank ||
          a.name.localeCompare(b.name)
      );
    }
    if (crewSort === "eidolons") {
      return [...list].sort(
        (a, b) =>
          b.rank - a.rank ||
          b.rarity - a.rarity ||
          b.level - a.level ||
          a.name.localeCompare(b.name)
      );
    }
    if (crewSort === "name") {
      return [...list].sort((a, b) => a.name.localeCompare(b.name));
    }
    return [...list].sort(
      (a, b) =>
        b.level - a.level ||
        b.rarity - a.rarity ||
        b.rank - a.rank ||
        b.gear.length - a.gear.length ||
        Number(Boolean(b.weapon)) - Number(Boolean(a.weapon)) ||
        a.name.localeCompare(b.name)
    );
  }, [
    profile.roster,
    selectedCombatTypes,
    selectedPaths,
    selectedRarities,
    deferredRosterSearch,
    crewSort,
  ]);

  const visibleRoster = useMemo(
    () => filteredRoster.slice(0, visibleRosterCount),
    [filteredRoster, visibleRosterCount]
  );

  const rogue = profile.rogue;

  const tabOptions = useMemo<ProfileTabOption<HsrTab>[]>(() => {
    const opts: ProfileTabOption<HsrTab>[] = [
      { id: "overview", label: "Summary" },
    ];
    if (profile.roster.length > 0) {
      opts.push({
        id: "crew",
        label: "Characters",
        count: profile.roster.length,
      });
    }
    if (rogue) {
      opts.push({ id: "universe", label: "Universe" });
    }
    return opts;
  }, [profile.roster.length, rogue]);

  const effectiveTab: HsrTab = tabOptions.some((t) => t.id === activeTab)
    ? activeTab
    : "overview";
  const tabDir = useTabDirection(effectiveTab, HSR_TAB_ORDER);

  /* ===========================
     CHARACTER BUILD STUDIO STATE
  =========================== */

  const openStudio = useCallback((charId: number, fromTab: HsrTab) => {
    setReturnTab(fromTab);
    setStudioCharId(charId);
  }, []);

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
      profile.showcase.find((c) => c.id === studioCharId) ??
      profile.roster.find((c) => c.id === studioCharId) ??
      null
    );
  }, [studioCharId, profile.showcase, profile.roster]);

  const studioNavList = useMemo(() => {
    const primary =
      returnTab === "crew" ? filteredRoster : overviewShowcaseChars;
    if (studioCharId !== null && primary.some((c) => c.id === studioCharId)) {
      return primary;
    }
    return profile.roster.length > 0 ? profile.roster : overviewShowcaseChars;
  }, [
    returnTab,
    filteredRoster,
    overviewShowcaseChars,
    profile.roster,
    studioCharId,
  ]);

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
      if (returnTab === "crew") {
        setVisibleRosterCount((cur) => Math.max(cur, nextIdx + 1));
      } else if (overviewShowcaseChars.some((c) => c.id === nextChar.id)) {
        setSpotlightDir(delta);
        setSpotlightId(nextChar.id);
      }
    },
    [studioNavList, studioNavIndex, returnTab, overviewShowcaseChars]
  );

  const selectSpotlight = useCallback(
    (nextId: number) => {
      const curIdx = overviewShowcaseChars.findIndex(
        (c) => c.id === (spotlightId ?? overviewShowcaseChars[0]?.id)
      );
      const nextIdx = overviewShowcaseChars.findIndex((c) => c.id === nextId);
      setSpotlightDir(nextIdx >= curIdx ? 1 : -1);
      setSpotlightId(nextId);
    },
    [overviewShowcaseChars, spotlightId]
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
        ? getHsrCombatTypePalette(studioChar.element)
        : getHsrCombatTypePalette("Lightning"),
    [studioChar]
  );

  const studioCv = useMemo(
    () => computeCharacterCv(studioChar, "StarRail"),
    [studioChar]
  );

  const studioCritInsight = useMemo(
    () => (studioChar ? computeHsrCritInsight(studioChar.stats) : null),
    [studioChar]
  );

  const studioSetBonuses = useMemo(
    () => (studioChar ? resolveHsrSetBonuses(studioChar) : []),
    [studioChar]
  );

  const studioBuildSummary = useMemo(
    () =>
      studioChar
        ? buildHsrDiscordSummary(
            studioChar,
            studioCv.totalSubstatCv,
            studioCritInsight
          )
        : null,
    [studioChar, studioCv.totalSubstatCv, studioCritInsight]
  );

  /* ===========================
     HEADER STATS + INVESTMENT MICRO-RAIL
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
    const maxedCount = allCharacters.filter((c) => c.level >= 80).length;
    const e1PlusLimited = fiveStars.filter(
      (c) =>
        c.rank >= 1 &&
        !isTrailblazerUnit(c) &&
        !HSR_STANDARD_5STAR_IDS.has(c.id)
    );
    const e6Count = allCharacters.filter((c) => c.rank >= 6).length;

    const cvPool =
      overviewShowcaseChars.length > 0 ? overviewShowcaseChars : allCharacters;
    const rated = cvPool
      .map((c) => ({
        char: c,
        cv: computeCharacterCv(c, "StarRail"),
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
    const avgCvColor =
      avgCv === null
        ? undefined
        : avgCv >= 180
        ? "#efd28d"
        : avgCv >= 145
        ? "var(--tone-warning)"
        : avgCv >= 105
        ? "var(--tone-success)"
        : "var(--text-primary)";

    return {
      fiveStarCount: fiveStars.length,
      total,
      maxedCount,
      e1PlusLimitedCount: e1PlusLimited.length,
      e1PlusTooltip:
        e1PlusLimited.length > 0
          ? `E1+ Limited 5★: ${e1PlusLimited
              .sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name))
              .map((c) => `${c.name} E${c.rank}`)
              .join(", ")}`
          : "Limited 5★ units with Eidolons unlocked / total E6 units",
      e6Count,
      avgCv,
      avgCvColor,
      bestCvLabel: bestCv
        ? `Peak ${Math.round(bestCv.cv.totalSubstatCv)} CV · ${
            bestCv.char.short_name || bestCv.char.name
          }`
        : undefined,
    };
  }, [allCharacters, overviewShowcaseChars]);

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
          c.id === "pure_fiction"
            ? "var(--hsr-ice)"
            : c.id === "apocalyptic_shadow"
            ? "var(--hsr-imaginary)"
            : c.id === "anomaly_arbitration"
            ? "var(--hsr-fire)"
            : "var(--hsr-lightning)",
        secondaryMetric:
          c.total_battles && c.total_battles > 0
            ? `${c.total_battles} battles`
            : undefined,
        hasDetails: c.stages.length > 0,
        detailsLabel:
          c.stages.length > 0
            ? `${c.stages.length} floor clear${c.stages.length === 1 ? "" : "s"}`
            : undefined,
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
      accentColor: "var(--hsr-lightning)",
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

  const duWeeklyPct =
    rogue && rogue.du_weekly_score_max > 0
      ? Math.min(
          100,
          Math.round((rogue.du_weekly_score / rogue.du_weekly_score_max) * 100)
        )
      : 0;

  const showHeaderBanner =
    Boolean(profile.player.banner_url) &&
    failedBannerUrl !== profile.player.banner_url;

  const serverLabel = profile.player.region_name || profile.player.region;

  /* ===========================
     CHARACTER BUILD STUDIO RENDERER
  =========================== */

  const renderCharacterBuildStudio = () => {
    if (!studioChar) return null;

    const sortedStats = [...studioChar.stats].sort(
      (a, b) => getHsrStatPriority(a.name) - getHsrStatPriority(b.name)
    );
    const primaryStats = sortedStats.slice(0, 4);
    const secondaryStats = sortedStats.slice(4);
    const sortedGear = [...studioChar.gear].sort((a, b) => a.slot - b.slot);
    const hasWeapon = Boolean(studioChar.weapon);
    const hasSetBonuses = studioSetBonuses.length > 0;
    const hasTraces = studioChar.skills.length > 0;
    const lastRowStartIdx =
      sortedGear.length - (sortedGear.length % 2 === 0 ? 2 : 1);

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
                {returnTab === "crew"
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
                <HsrElementIcon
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
                  <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                    ·
                  </span>
                  <span>{studioChar.role}</span>
                </>
              )}
              <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                ·
              </span>
              <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                Lv. {studioChar.level}
              </span>
              <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                ·
              </span>
              <ProgressionPips
                count={studioChar.rank}
                max={6}
                shape="ring"
                color={studioPalette.cssVar}
                label={`E${studioChar.rank}`}
                compact
              />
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

        {/* Full-Stage Enka/Akasha-Style Poster Canvas (Zero Blank-Out Directional Artbook Flip) */}
        <div className="mt-4 surface-card-lifted rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[520px]">
          {/* Left — Full-Height Seamless Character Art Plate (Simultaneous Overlapped Slide) */}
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
                  focalPosition={getHsrPortraitFocal(studioChar.id)}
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
                  <HsrElementIcon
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
                    className="text-[11px] leading-none tracking-[0.14em] text-[var(--hsr-imaginary)]/80"
                  >
                    {"★".repeat(Math.min(5, studioChar.rarity))}
                  </div>
                )}
              </div>
            </div>

            {/* Right — Seamless Hairline Build Sheet (All 6 Relics Beside Art, Directional Slide) */}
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
                  backgroundPosition: hashProfileDitherOffset(`studio:${studioChar.id}`),
                }}
              />
              {/* Band A — Combat Profile */}
              {primaryStats.length > 0 && (
                <div className="px-5 py-3.5 space-y-2.5">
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
                            style={{ color: cvTierColor(studioCv.tier) }}
                          >
                            {studioCritInsight ? "· " : ""}
                            {studioCv.totalSubstatCv.toFixed(1)} CV
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* 4 Hero Metrics */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-2.5 sm:divide-x sm:divide-white/[0.06]">
                    {primaryStats.map((st, idx) => {
                      const hl = getHsrKpiHighlight(
                        st.name,
                        studioPalette.cssVar
                      );
                      const label = shortenHsrStat(st.name, false);
                      const normName = normalizeHsrStatName(st.name);
                      const spdBreakpoint =
                        normName === "spd" || normName === "speed"
                          ? getHsrSpdBreakpoint(st.total)
                          : null;
                      const detailTitle =
                        st.base && st.bonus
                          ? `${st.name}: ${st.total} (${st.base} + ${st.bonus})`
                          : `${st.name}: ${st.total}`;
                      return (
                        <div
                          key={st.name}
                          title={
                            spdBreakpoint
                              ? `${detailTitle} · ${spdBreakpoint.tooltip}`
                              : detailTitle
                          }
                          className={cn(
                            "min-w-0",
                            idx > 0 && "sm:pl-4",
                            idx < primaryStats.length - 1 && "sm:pr-3"
                          )}
                        >
                          <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                            {label}
                          </div>
                          <div className="mt-1 flex items-baseline gap-1.5">
                            <div
                              className="font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]"
                              style={hl ? { color: hl.color } : undefined}
                            >
                              <DossierMetricValue value={st.total} />
                            </div>
                            {spdBreakpoint && (
                              <span
                                title={spdBreakpoint.tooltip}
                                className="tabular-nums-ui shrink-0 text-[10.5px] font-semibold text-[var(--tone-success)]"
                              >
                                {spdBreakpoint.label}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Calm inline rail for remaining combat stats */}
                  {secondaryStats.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-white/[0.05] pt-2 text-[11.5px]">
                      {secondaryStats.map((st) => {
                        const normName = normalizeHsrStatName(st.name);
                        const spdBreakpoint =
                          normName === "spd" || normName === "speed"
                            ? getHsrSpdBreakpoint(st.total)
                            : null;
                        return (
                          <span
                            key={st.name}
                            title={
                              st.base && st.bonus
                                ? `${st.name}: ${st.total} (${st.base} + ${st.bonus})`
                                : `${st.name}: ${st.total}`
                            }
                            className="inline-flex items-baseline gap-1.5"
                          >
                            <span className="text-[var(--text-subtle)]">
                              {shortenHsrStat(st.name, false)}
                            </span>
                            <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                              {formatStatDisplay(st.total)}
                            </span>
                            {spdBreakpoint && (
                              <span className="tabular-nums-ui text-[10px] font-semibold text-[var(--tone-success)]">
                                {spdBreakpoint.label}
                              </span>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Band B — Light Cone & Active Sets | Borderless Traces */}
              {(hasWeapon || hasSetBonuses || hasTraces) && (
                <div className="grid grid-cols-1 sm:grid-cols-12 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06]">
                  {(hasWeapon || hasSetBonuses) && (
                    <div
                      className={cn(
                        "px-5 py-3 flex items-center gap-3 min-w-0",
                        hasTraces ? "sm:col-span-7" : "sm:col-span-12"
                      )}
                    >
                      {studioChar.weapon && (
                        <SafeIcon
                          src={studioChar.weapon.icon_url}
                          alt={studioChar.weapon.name}
                          fit="contain"
                          className="h-11 w-9 shrink-0 rounded-md bg-white/[0.03] p-0.5"
                        />
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        {studioChar.weapon && (
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span
                              className="text-[13px] font-semibold text-[var(--text-primary)] truncate"
                              title={studioChar.weapon.name}
                            >
                              {studioChar.weapon.name}
                            </span>
                            <span className="tabular-nums-ui text-[11px] font-medium text-[var(--hsr-imaginary)] shrink-0">
                              Lv. {studioChar.weapon.level} · S
                              {studioChar.weapon.refinement}
                              {studioChar.weapon.rarity > 0
                                ? ` · ${studioChar.weapon.rarity}★`
                                : ""}
                            </span>
                          </div>
                        )}
                        {hasSetBonuses && (
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px]">
                            {studioSetBonuses.map((sb) => (
                              <span
                                key={`${sb.isPlanar ? "planar" : "relic"}-${sb.name}`}
                                title={
                                  sb.desc
                                    ? `${sb.count}pc ${sb.name}\n\n${sb.desc}`
                                    : `${sb.count}pc ${sb.name}`
                                }
                                className="inline-flex items-baseline gap-1 min-w-0"
                              >
                                <span
                                  className="tabular-nums-ui font-semibold shrink-0"
                                  style={{
                                    color: sb.isPlanar
                                      ? "var(--hsr-imaginary)"
                                      : studioPalette.cssVar,
                                  }}
                                >
                                  {sb.count}pc
                                </span>
                                <span className="truncate text-[var(--text-muted)]">
                                  {sb.name}
                                </span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {hasTraces && (
                    <div
                      className={cn(
                        "px-5 py-3 flex flex-col justify-center gap-1",
                        hasWeapon || hasSetBonuses
                          ? "sm:col-span-5"
                          : "sm:col-span-12"
                      )}
                    >
                      <div className="text-[10.5px] font-medium text-[var(--text-subtle)]">
                        Traces
                      </div>
                      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[11.5px]">
                        {studioChar.skills.map((sk, idx) => {
                          const isMaxTier = sk.level >= 10;
                          const shortKind = shortenHsrTraceKind(sk.kind);
                          return (
                            <span
                              key={`${sk.kind}-${sk.name}-${idx}`}
                              title={`${sk.kind}${
                                sk.name && sk.name !== sk.kind
                                  ? ` · ${sk.name}`
                                  : ""
                              } (${sk.display_level})`}
                              className="inline-flex items-baseline gap-1 whitespace-nowrap"
                            >
                              <span className="text-[var(--text-subtle)]">
                                {shortKind}
                              </span>
                              <span
                                className={cn(
                                  "font-display tabular-nums-ui text-[14px] font-semibold leading-none",
                                  isMaxTier
                                    ? "text-[var(--hsr-imaginary)]"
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

              {/* Band C — 2×3 Hairline Architectural Relic & Planar Table */}
              <div className="flex-1 flex flex-col bg-black/15">
                <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2 border-b border-white/[0.06]">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                      Relics &amp; Planar Ornaments
                    </span>
                    <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                      ({sortedGear.length}/6)
                    </span>
                  </div>
                  {(studioCv.totalSubstatCv > 0 ||
                    studioCv.totalMainStatCv > 0) && (
                    <span
                      className="tabular-nums-ui inline-flex items-baseline gap-1.5 text-[11.5px] font-semibold"
                      style={{ color: cvTierColor(studioCv.tier) }}
                      title={`Relic substat Crit Value (2×CR + CD)${
                        studioCv.totalMainStatCv > 0
                          ? ` · +${studioCv.totalMainStatCv} from body main stat`
                          : ""
                      }`}
                    >
                      <span>{studioCv.totalSubstatCv.toFixed(1)} CV</span>
                      {cvTierLabel(studioCv.tier) && (
                        <span className="font-medium opacity-85">
                          · {cvTierLabel(studioCv.tier)}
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
                      const pieceCvColor = getHsrPieceCvColor(pieceCvVal);
                      const isPlanar =
                        piece.category === "ornament" || piece.slot >= 5;
                      const slotLabel =
                        piece.slot === 5
                          ? "Sphere"
                          : piece.slot === 6
                          ? "Link Rope"
                          : piece.slot_name;
                      const mainStatShort = piece.main_stat
                        ? shortenHsrStat(piece.main_stat.name, true)
                        : null;

                      return (
                        <div
                          key={`${piece.slot}-${piece.name}`}
                          className={cn(
                            "px-4 py-2.5 space-y-1.5 border-b border-white/[0.05] sm:odd:border-r last:border-b-0",
                            pieceIdx >= lastRowStartIdx && "sm:border-b-0"
                          )}
                          style={
                            isPlanar
                              ? {
                                  backgroundColor:
                                    "color-mix(in srgb, var(--hsr-imaginary) 3%, transparent)",
                                }
                              : undefined
                          }
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <SafeIcon
                                src={piece.icon_url}
                                alt={piece.slot_name}
                                className="h-[26px] w-[26px] shrink-0 rounded bg-white/[0.03] p-0.5"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span
                                    className="text-[11.5px] font-medium text-[var(--text-primary)] truncate"
                                    title={
                                      piece.set_name
                                        ? `${piece.name || piece.slot_name} · ${piece.set_name}`
                                        : piece.name || piece.slot_name
                                    }
                                  >
                                    {slotLabel}
                                  </span>
                                  {isPlanar && (
                                    <span className="shrink-0 text-[9.5px] font-semibold leading-none text-[var(--hsr-imaginary)]/80">
                                      Planar
                                    </span>
                                  )}
                                </div>
                                {piece.main_stat && mainStatShort && (
                                  <div
                                    className="tabular-nums-ui mt-0.5 flex items-baseline gap-1.5 text-[11px] leading-tight"
                                    title={`${piece.main_stat.name} ${piece.main_stat.value}`}
                                  >
                                    <span className="text-[var(--text-muted)] truncate">
                                      {mainStatShort}
                                    </span>
                                    <span
                                      className="shrink-0 font-semibold"
                                      style={{
                                        color: isPlanar
                                          ? "var(--hsr-imaginary)"
                                          : studioPalette.cssVar,
                                      }}
                                    >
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
                                  title={`${pieceCvVal.toFixed(1)} CV · ${getHsrPieceCvTierName(pieceCvVal)} tier (2×CR + CD)`}
                                >
                                  {pieceCvVal.toFixed(1)} CV
                                </span>
                              )}
                            </div>
                          </div>

                          {piece.sub_stats.length > 0 && (
                            <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 pt-0.5 text-[11px]">
                              {piece.sub_stats.map((sub, si) => {
                                const tier = classifyHsrSubstat(
                                  sub.name,
                                  sub.value
                                );
                                const subShort = shortenHsrStat(sub.name, true);
                                const upgradeCount =
                                  sub.rolls && sub.rolls > 1
                                    ? sub.rolls - 1
                                    : 0;
                                const subTitle =
                                  sub.rolls && sub.rolls > 1
                                    ? `${sub.name} ${sub.value} (${sub.rolls} rolls · +${upgradeCount} upgrades)`
                                    : `${sub.name} ${sub.value}`;
                                const isHighCritRoll =
                                  tier === "crit" && upgradeCount >= 2;

                                return (
                                  <div
                                    key={`${sub.name}-${si}`}
                                    title={subTitle}
                                    className="flex items-baseline justify-between gap-1 min-w-0"
                                  >
                                    <span
                                      className={cn(
                                        "truncate",
                                        tier === "crit" || tier === "spd"
                                          ? "font-medium text-[var(--text-primary)]"
                                          : tier === "useful"
                                          ? "text-[var(--text-secondary)]"
                                          : "text-[var(--text-subtle)]"
                                      )}
                                    >
                                      {subShort}
                                    </span>
                                    <span className="tabular-nums-ui inline-flex items-baseline gap-1 shrink-0">
                                      {upgradeCount > 0 && tier !== "flat" && (
                                        <span
                                          className={cn(
                                            "text-[9.5px] font-medium leading-none",
                                            tier === "crit"
                                              ? "text-[var(--hsr-imaginary)]/75"
                                              : tier === "spd"
                                              ? "text-[var(--tone-success)]/75"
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
                                            : tier === "spd"
                                            ? "font-semibold text-[var(--tone-success)]"
                                            : tier === "useful"
                                            ? "font-medium text-[var(--text-primary)]"
                                            : "text-[var(--text-subtle)]"
                                        )}
                                        style={
                                          tier === "crit"
                                            ? {
                                                color: isHighCritRoll
                                                  ? "#efd28d"
                                                  : "var(--hsr-imaginary)",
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
                  </div>
                ) : (
                  <div className="px-5 py-6 text-[12px] text-[var(--text-muted)]">
                    No relics equipped on this character.
                  </div>
                )}

                {/* Whisper-quiet borderless Eidolon strip (hover for full description) */}
                {studioChar.ranks.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 border-t border-white/[0.06] px-5 py-2 text-[10.5px]">
                    <span className="text-[var(--text-subtle)] font-medium">
                      Eidolons
                    </span>
                    {studioChar.ranks.map((rn) => (
                      <span
                        key={rn.pos}
                        title={
                          rn.desc
                            ? `E${rn.pos} · ${rn.name}\n\n${rn.desc}`
                            : `E${rn.pos} · ${rn.name}`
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
                          E{rn.pos}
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
      {/* 1. Compact Framed Namecard Identity Header (Vivid Banner Inside Clean Rounded Card, Single-Row Compressed Layout) */}
      <header className="surface-card-lifted relative overflow-hidden rounded-2xl border-white/[0.07] px-5 py-3.5">
        {/* Soft left atmospheric tint + whisper dither grain echoing sidebar */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(380px 140px at 14% 50%, color-mix(in srgb, var(--hsr-lightning) 11%, transparent), transparent 74%)",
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
        {/* Vivid Namecard flush to right/top/bottom inside the card border with smooth left dissolve */}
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
              accentColor="var(--hsr-lightning)"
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
                <span className="tabular-nums-ui font-medium text-[var(--hsr-lightning)]">
                  TL {profile.player.level}
                </span>
                {profile.player.world_level !== null && (
                  <>
                    <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                      ·
                    </span>
                    <span className="tabular-nums-ui text-[var(--text-secondary)]">
                      EQ {profile.player.world_level}
                    </span>
                  </>
                )}
                {serverLabel && (
                  <>
                    <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                      ·
                    </span>
                    <span>{serverLabel}</span>
                  </>
                )}
                {profile.player.uid && (
                  <>
                    <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                      ·
                    </span>
                    <MaskedUid
                      uid={profile.player.uid}
                      prefix="UID"
                      copyLabel="HSR UID"
                    />
                  </>
                )}
                {profile.player.uid && (
                  <>
                    <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        openProfileExternal(
                          `https://enka.network/hsr/${profile.player.uid}/`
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
            key="hsr-build-studio"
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
            key="hsr-tabbed-body"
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
                accentColor="var(--hsr-lightning)"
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
            {/* 2. SUMMARY TAB — Full-Width Live Showcase Stage + Spacious Endgame & Ledger */}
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
                      <div className="grid grid-cols-1 md:grid-cols-12 min-h-[300px]">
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
                          <AnimatePresence initial={false} custom={spotlightDir}>
                            <motion.div
                              key={spotlightChar.id}
                              custom={spotlightDir}
                              initial={
                                enableAnimations
                                  ? { opacity: 0, x: spotlightDir * 30, scale: 1.035 }
                                  : false
                              }
                              animate={{ opacity: 1, x: 0, scale: 1 }}
                              exit={
                                enableAnimations
                                  ? { opacity: 0, x: spotlightDir * -24, scale: 0.975 }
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
                                focalPosition={getHsrPortraitFocal(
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

                        {/* Right Spotlight Build Sheet (Full 8-col Breathing Room, Crisp Directional Glide) */}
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
                                {/* Header: Name + Element/Path + Lv. + ProgressionPips */}
                                <div className="space-y-1.5">
                                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                                    <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em] leading-tight text-[var(--text-primary)] truncate">
                                      {spotlightChar.name}
                                    </h2>
                                    {spotlightChar.is_support && (
                                      <span className="shrink-0 text-[10.5px] font-medium text-[var(--text-subtle)]">
                                        Support
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--text-muted)]">
                                    <span className="inline-flex items-center gap-1">
                                      <HsrElementIcon
                                        element={spotlightChar.element}
                                        className="h-3.5 w-3.5 shrink-0"
                                        style={{
                                          color: spotlightPalette.cssVar,
                                        }}
                                      />
                                      <span
                                        className="font-medium"
                                        style={{
                                          color: spotlightPalette.cssVar,
                                        }}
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
                                      shape="ring"
                                      color={spotlightPalette.cssVar}
                                      label={`E${spotlightChar.rank}`}
                                      compact
                                    />
                                  </div>
                                </div>

                                {/* 4 Headline Combat Stats + Borderless Crit Ratio / CV Readout */}
                                {spotlightPrimaryStats.length > 0 && (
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
                                              color: cvTierColor(
                                                spotlightCv.tier
                                              ),
                                            }}
                                          >
                                            {spotlightCrit ? "· " : ""}
                                            {spotlightCv.totalSubstatCv.toFixed(
                                              1
                                            )}{" "}
                                            CV
                                          </span>
                                        )}
                                      </div>
                                    )}

                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-3 sm:divide-x sm:divide-white/[0.06] pt-0.5">
                                      {spotlightPrimaryStats.map((st, idx) => {
                                        const hl = getHsrKpiHighlight(
                                          st.name,
                                          spotlightPalette.cssVar
                                        );
                                        const label = shortenHsrStat(
                                          st.name,
                                          false
                                        );
                                        const normName = normalizeHsrStatName(
                                          st.name
                                        );
                                        const spdBp =
                                          normName === "spd" ||
                                          normName === "speed"
                                            ? getHsrSpdBreakpoint(st.total)
                                            : null;

                                        return (
                                          <div
                                            key={st.name}
                                            title={
                                              spdBp
                                                ? `${st.name}: ${st.total} · ${spdBp.tooltip}`
                                                : `${st.name}: ${st.total}`
                                            }
                                            className={cn(
                                              "min-w-0",
                                              idx > 0 && "sm:pl-4",
                                              idx <
                                                spotlightPrimaryStats.length -
                                                  1 && "sm:pr-3"
                                            )}
                                          >
                                            <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                                              {label}
                                            </div>
                                            <div className="mt-1 flex items-baseline gap-1.5">
                                              <span
                                                className="font-display tabular-nums-ui text-[21px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)] whitespace-nowrap"
                                                style={
                                                  hl
                                                    ? { color: hl.color }
                                                    : undefined
                                                }
                                              >
                                                <DossierMetricValue
                                                  value={st.total}
                                                />
                                              </span>
                                              {spdBp && (
                                                <span className="tabular-nums-ui shrink-0 text-[10.5px] font-semibold text-[var(--tone-success)] whitespace-nowrap">
                                                  {spdBp.label}
                                                </span>
                                              )}
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}

                                {/* Compact Equipment & Traces Row */}
                                {(spotlightChar.weapon ||
                                  spotlightSets.length > 0 ||
                                  spotlightCombatTraces.length > 0) && (
                                  <div className="border-t border-white/[0.06] pt-3 space-y-2">
                                    {(spotlightChar.weapon ||
                                      spotlightSets.length > 0) && (
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        {spotlightChar.weapon && (
                                          <SafeIcon
                                            src={spotlightChar.weapon.icon_url}
                                            alt={spotlightChar.weapon.name}
                                            fit="contain"
                                            className="h-9 w-7 shrink-0 rounded bg-white/[0.03] p-0.5"
                                          />
                                        )}
                                        <div className="min-w-0 flex-1 space-y-0.5">
                                          {spotlightChar.weapon && (
                                            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                              <span
                                                className="text-[12.5px] font-medium text-[var(--text-primary)] truncate"
                                                title={
                                                  spotlightChar.weapon.name
                                                }
                                              >
                                                {spotlightChar.weapon.name}
                                              </span>
                                              <span className="tabular-nums-ui shrink-0 text-[11px] font-medium text-[var(--hsr-imaginary)]">
                                                Lv. {spotlightChar.weapon.level}{" "}
                                                · S
                                                {
                                                  spotlightChar.weapon
                                                    .refinement
                                                }
                                                {spotlightChar.weapon.rarity > 0
                                                  ? ` · ${spotlightChar.weapon.rarity}★`
                                                  : ""}
                                              </span>
                                            </div>
                                          )}
                                          {spotlightSets.length > 0 && (
                                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px]">
                                              {spotlightSets.map((sb) => (
                                                <span
                                                  key={`${
                                                    sb.isPlanar
                                                      ? "planar"
                                                      : "relic"
                                                  }-${sb.name}`}
                                                  className="inline-flex items-baseline gap-1 min-w-0"
                                                >
                                                  <span
                                                    className="tabular-nums-ui font-semibold shrink-0"
                                                    style={{
                                                      color: sb.isPlanar
                                                        ? "var(--hsr-imaginary)"
                                                        : spotlightPalette.cssVar,
                                                    }}
                                                  >
                                                    {sb.count}pc
                                                  </span>
                                                  <span className="truncate text-[var(--text-muted)]">
                                                    {sb.name}
                                                  </span>
                                                </span>
                                              ))}
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                    )}

                                    {spotlightCombatTraces.length > 0 && (
                                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11.5px]">
                                        <span className="text-[var(--text-subtle)]">
                                          Traces
                                        </span>
                                        <span className="tabular-nums-ui inline-flex flex-wrap items-baseline gap-1">
                                          {spotlightCombatTraces.map(
                                            (sk, idx) => (
                                              <span
                                                key={`${sk.kind}-${sk.name}-${idx}`}
                                                title={`${sk.kind}${
                                                  sk.name && sk.name !== sk.kind
                                                    ? ` · ${sk.name}`
                                                    : ""
                                                } (${sk.display_level})`}
                                                className="inline-flex items-baseline gap-1"
                                              >
                                                {idx > 0 && (
                                                  <span
                                                    aria-hidden="true"
                                                    className="text-[var(--text-subtle)]/55"
                                                  >
                                                    /
                                                  </span>
                                                )}
                                                <span
                                                  className={cn(
                                                    "font-semibold",
                                                    sk.level >= 10
                                                      ? "text-[var(--hsr-imaginary)]"
                                                      : "text-[var(--text-primary)]"
                                                  )}
                                                >
                                                  {sk.level > 0
                                                    ? sk.level
                                                    : sk.display_level}
                                                </span>
                                              </span>
                                            )
                                          )}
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
                                        {spotlightCopied
                                          ? "Copied"
                                          : "Copy build"}
                                      </span>
                                    </button>
                                  )}
                                </div>
                              </motion.div>
                            </div>
                        </section>

                        {/* Spacious Full-Width Showcase Selector (4-across = ~225px per card, zero truncation) */}
                        {overviewShowcaseChars.length > 1 && (
                          <div
                            role="listbox"
                            aria-label="Showcase characters"
                            className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2.5"
                          >
                            {overviewShowcaseChars.map((ch) => {
                              const pal = getHsrCombatTypePalette(ch.element);
                              const isActive = ch.id === spotlightChar.id;
                              const cv =
                                showcaseCvMap.get(ch.id) ??
                                computeCharacterCv(ch, "StarRail");
                              const label = ch.short_name || ch.name;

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
                                  title={`${ch.name} · Lv. ${ch.level} · E${ch.rank}${cv.totalSubstatCv > 0 ? ` · ${cv.totalSubstatCv.toFixed(1)} CV` : ""}`}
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
                                      layoutId="hsr-spotlight-active-frame"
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
                                        {label}
                                      </span>
                                      {ch.is_support && (
                                        <span className="shrink-0 text-[9.5px] font-medium text-[var(--text-subtle)]">
                                          Support
                                        </span>
                                      )}
                                    </div>
                                    <div className="mt-1 flex items-baseline gap-1.5 tabular-nums-ui whitespace-nowrap text-[11px] leading-none">
                                      <span
                                        className="font-semibold"
                                        style={{ color: pal.cssVar }}
                                      >
                                        E{ch.rank}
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
                                              ? cvTierColor(cv.tier)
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

                              <div className="mt-2.5 flex items-baseline justify-between gap-2">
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
                                <div className="mt-3 h-[3px] w-full overflow-hidden rounded-full bg-white/[0.06]">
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
                          : activeCycle?.id === "pure_fiction"
                          ? "var(--hsr-ice)"
                          : activeCycle?.id === "apocalyptic_shadow"
                          ? "var(--hsr-imaginary)"
                          : activeCycle?.id === "anomaly_arbitration"
                          ? "var(--hsr-fire)"
                          : "var(--hsr-lightning)"
                      }
                      onClose={() => setExpandedCycleId(null)}
                    >
                      {activeCycle && (
                        <div className="divide-y divide-[var(--border-hairline)] bg-[var(--bg-recessed)]">
                          {activeCycle.stages.map((st, idx) => (
                            <div
                              key={`${st.name}-${idx}`}
                              className="p-4 space-y-2.5"
                            >
                              <div className="flex flex-wrap items-baseline justify-between gap-2 text-[12px]">
                                <div className="flex items-baseline gap-2 min-w-0">
                                  <span className="font-medium text-[var(--text-primary)]">
                                    {st.name}
                                  </span>
                                  {getDistinctSubtitle(
                                    st.name,
                                    st.rounds_or_time
                                  ) && (
                                    <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                                      {getDistinctSubtitle(
                                        st.name,
                                        st.rounds_or_time
                                      )}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-baseline gap-2.5">
                                  {st.score !== null && (
                                    <span className="tabular-nums-ui text-[11.5px] text-[var(--text-secondary)]">
                                      {st.score.toLocaleString()} pts
                                    </span>
                                  )}
                                  <span className="tabular-nums-ui font-semibold text-[var(--hsr-imaginary)]">
                                    {st.rating}
                                  </span>
                                </div>
                              </div>

                              {st.sides.length === 0 ||
                              st.sides.every((s) => s.avatars.length === 0) ? (
                                <div className="border-t border-[var(--border-subtle)] pt-2.5 text-[11.5px] text-[var(--text-muted)]">
                                  Quick cleared — no combat log recorded
                                </div>
                              ) : (
                                <div
                                  className={cn(
                                    "grid divide-y md:divide-y-0 border-t border-[var(--border-subtle)] pt-2.5",
                                    st.sides.length >= 2
                                      ? "grid-cols-1 md:grid-cols-2 md:divide-x divide-[var(--border-subtle)]"
                                      : "grid-cols-1"
                                  )}
                                >
                                  {st.sides.map((side, si) => (
                                    <div
                                      key={`${side.label}-${si}`}
                                      className={cn(
                                        "space-y-2 py-2 md:py-0",
                                        st.sides.length >= 2 &&
                                          (si === 0 ? "md:pr-3" : "md:pl-3")
                                      )}
                                    >
                                      <div className="flex items-center justify-between text-[10.5px] text-[var(--text-muted)]">
                                        <span>{side.label}</span>
                                        {side.score !== null && (
                                          <span className="tabular-nums-ui text-[var(--text-secondary)]">
                                            {side.score.toLocaleString()}
                                          </span>
                                        )}
                                      </div>
                                      <EndgameSquadStrip
                                        columns={4}
                                        members={side.avatars.map(
                                          (av): EndgameSquadMember => ({
                                            id: av.id,
                                            name: av.name || `Lv. ${av.level}`,
                                            iconUrl: av.icon_url,
                                            badge:
                                              av.rank != null
                                                ? `E${av.rank}`
                                                : av.level > 0
                                                ? `Lv.${av.level}`
                                                : null,
                                            accentColor: av.element
                                              ? getHsrCombatTypePalette(
                                                  av.element
                                                ).bright
                                              : undefined,
                                            rarity: av.rarity,
                                          })
                                        )}
                                      />
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </EndgameClearDrawer>
                  </section>
                )}

                {/* BAND 3 — Monthly Income + Trailblazer Investment & Universe (Spacious Full-Width) */}
                {(ledgerData || investmentMicroStats || rogue) && (
                  <div
                    className={cn(
                      "grid gap-4",
                      ledgerData && (investmentMicroStats || rogue)
                        ? "grid-cols-1 lg:grid-cols-12"
                        : "grid-cols-1"
                    )}
                  >
                    {ledgerData && profile.ledger && (
                      <DotMatrixIncomeLedger
                        ledger={profile.ledger}
                        accentColor="var(--hsr-lightning)"
                        className={
                          investmentMicroStats || rogue ? "lg:col-span-7" : ""
                        }
                      />
                    )}

                    {(investmentMicroStats || rogue) && (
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
                              `inv:${profile.player.uid || "hsr"}`
                            ),
                          }}
                        />
                        <div
                          className={cn(
                            "grid divide-white/[0.06] flex-1",
                            ledgerData
                              ? "grid-cols-2 divide-x divide-y"
                              : rogue
                              ? "grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x"
                              : "grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x"
                          )}
                        >
                          {investmentMicroStats && (
                            <>
                              <div className="px-4 py-3.5">
                                <div className="text-[11px] text-[var(--text-subtle)]">
                                  5★ Crew
                                </div>
                                <div className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold text-[var(--hsr-imaginary)]">
                                  {investmentMicroStats.fiveStarCount}
                                  <span className="text-[12.5px] font-normal text-[var(--text-subtle)]">
                                    {" "}
                                    / {investmentMicroStats.total}
                                  </span>
                                </div>
                              </div>
                              <div className="px-4 py-3.5">
                                <div className="text-[11px] text-[var(--text-subtle)]">
                                  Lv. 80 Maxed
                                </div>
                                <div className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold text-[var(--text-primary)]">
                                  {investmentMicroStats.maxedCount}
                                </div>
                              </div>
                              <div
                                title={investmentMicroStats.e1PlusTooltip}
                                className="px-4 py-3.5"
                              >
                                <div className="text-[11px] text-[var(--text-subtle)]">
                                  E1+ Limited · E6
                                </div>
                                <div className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold text-[var(--text-primary)]">
                                  {investmentMicroStats.e1PlusLimitedCount}
                                  <span className="ml-0.5 text-[11px] font-medium text-[var(--text-subtle)]">
                                    E1+
                                  </span>
                                  <span className="mx-1.5 text-[var(--text-subtle)]/60">
                                    ·
                                  </span>
                                  {investmentMicroStats.e6Count}
                                  <span className="ml-0.5 text-[11px] font-medium text-[var(--text-subtle)]">
                                    E6
                                  </span>
                                </div>
                              </div>
                              <div
                                title={investmentMicroStats.bestCvLabel}
                                className="px-4 py-3.5"
                              >
                                <div className="text-[11px] text-[var(--text-subtle)]">
                                  Avg Showcase CV
                                </div>
                                <div
                                  className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold"
                                  style={{
                                    color:
                                      investmentMicroStats.avgCv !== null
                                        ? investmentMicroStats.avgCvColor
                                        : "var(--text-muted)",
                                  }}
                                >
                                  {investmentMicroStats.avgCv !== null
                                    ? `${investmentMicroStats.avgCv.toFixed(1)} CV`
                                    : "—"}
                                </div>
                              </div>
                            </>
                          )}

                          {rogue && !ledgerData && (
                            <button
                              type="button"
                              onClick={() => setActiveTab("universe")}
                              className="btn-press flex flex-col justify-center px-4 py-3.5 text-left transition-colors hover:bg-white/[0.03]"
                            >
                              <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-subtle)]">
                                <span>
                                  {rogue.du_season_level > 0
                                    ? "Divergent Univ."
                                    : "Simulated Univ."}
                                </span>
                                <ArrowUpRight
                                  aria-hidden="true"
                                  className="h-3 w-3"
                                />
                              </div>
                              <div className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold text-[var(--hsr-lightning)]">
                                {rogue.du_season_level > 0
                                  ? `Synch. ${rogue.du_season_level}`
                                  : `${rogue.su_clears} clears`}
                              </div>
                            </button>
                          )}
                        </div>

                        {rogue && ledgerData && (
                          <button
                            type="button"
                            onClick={() => setActiveTab("universe")}
                            className="btn-press flex w-full items-center justify-between gap-2 border-t border-white/[0.06] px-4 py-2.5 text-left text-[11.5px] transition-colors hover:bg-white/[0.03]"
                          >
                            <span className="text-[var(--text-muted)]">
                              {rogue.du_season_level > 0
                                ? "Divergent Universe"
                                : "Simulated Universe"}
                            </span>
                            <span className="tabular-nums-ui inline-flex items-center gap-1 font-medium text-[var(--text-primary)]">
                              <span>
                                {rogue.du_season_level > 0
                                  ? `Synch. Lv. ${rogue.du_season_level}`
                                  : `${rogue.su_clears} clears`}
                              </span>
                              <ArrowUpRight
                                aria-hidden="true"
                                className="h-3 w-3 text-[var(--text-subtle)]"
                              />
                            </span>
                          </button>
                        )}
                      </section>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 3. CHARACTERS TAB — Multi-Select Roster Toolbar + Build Studio Launch */}
            {effectiveTab === "crew" && (
              <section className="space-y-3.5">
                <RosterToolbar
                  search={rosterSearch}
                  onSearchChange={handleRosterSearchChange}
                  searchPlaceholder="Search by name, path, or type…"
                  sortValue={crewSort}
                  sortOptions={HSR_SORT_OPTIONS}
                  onSortChange={handleCrewSortChange}
                  filterGroups={rosterFilterGroups}
                  totalCount={profile.roster.length}
                  filteredCount={filteredRoster.length}
                  itemLabel="characters"
                  hasActiveFilters={hasActiveRosterFilters}
                  onClearAll={clearAllRosterFilters}
                />

                {filteredRoster.length > 0 ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
                      {visibleRoster.map((ch) => {
                        const pal = getHsrCombatTypePalette(ch.element);
                        const metrics = rosterMetricsMap.get(ch.id);
                        const cv = metrics?.cv ?? null;
                        const spd = metrics?.spd ?? null;
                        return (
                          <button
                            key={ch.id}
                            type="button"
                            title={
                              ch.weapon
                                ? `${ch.name} · ${ch.weapon.name} S${ch.weapon.refinement}`
                                : ch.name
                            }
                            onClick={() => openStudio(ch.id, "crew")}
                            style={getInteractiveCardStyle(pal.cssVar, false)}
                            className="surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl border-white/[0.06] text-left"
                          >
                            <div
                              className="relative aspect-[3/3.45] w-full overflow-hidden bg-[#131215]"
                              style={{
                                background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${pal.bright} 18%, transparent), #131215 76%)`,
                              }}
                            >
                              <PortraitFrame
                                src={ch.portrait_url || ch.icon_url}
                                fallbackSrc={ch.icon_url}
                                alt={ch.name}
                                variant="bust"
                                focalPosition={getHsrPortraitFocal(ch.id)}
                                scrim={false}
                                accentColor={pal.bright}
                                hoverScale
                                className="relative z-10 h-full w-full !bg-transparent"
                              />
                              <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex items-center justify-between gap-1">
                                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#131215]/88 ring-1 ring-white/12">
                                  <HsrElementIcon
                                    element={ch.element}
                                    className="h-3.5 w-3.5"
                                    style={{ color: pal.bright }}
                                  />
                                </span>
                                <span
                                  className="tabular-nums-ui rounded bg-[#131215]/88 px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-white/10"
                                  style={{ color: pal.bright }}
                                >
                                  E{ch.rank}
                                </span>
                              </div>

                              {((cv && cv.totalSubstatCv > 0) ||
                                spd?.breakpoint) && (
                                <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-baseline justify-end gap-1.5 bg-gradient-to-t from-[#131215]/90 via-[#131215]/45 to-transparent px-2 pt-5 pb-1.5 text-[10px] font-semibold tabular-nums-ui leading-none">
                                  {spd?.breakpoint && (
                                    <span className="text-[var(--tone-success)]">
                                      {spd.breakpoint.label}
                                    </span>
                                  )}
                                  {cv && cv.totalSubstatCv > 0 && (
                                    <span
                                      style={{ color: cvTierColor(cv.tier) }}
                                    >
                                      {Math.round(cv.totalSubstatCv)} CV
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="space-y-0.5 border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-2.5 py-2">
                              <div
                                className="line-clamp-1 text-[12px] font-medium leading-[1.2] text-[var(--text-primary)]"
                                title={ch.name}
                              >
                                {ch.name}
                              </div>
                              <div className="flex items-center justify-between gap-1.5 text-[10.5px]">
                                <span className="truncate text-[var(--text-muted)]">
                                  {ch.role}
                                </span>
                                <span className="tabular-nums-ui shrink-0 text-[var(--text-secondary)]">
                                  Lv. {ch.level}
                                </span>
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
                            onClick={() => setVisibleRosterCount((c) => c + 36)}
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
                      onClick={clearAllRosterFilters}
                      className="btn-press text-[var(--text-primary)] underline-offset-2 hover:underline"
                    >
                      Clear filters
                    </button>
                  </div>
                )}
              </section>
            )}

            {/* 4. UNIVERSE TAB — Divergent & Simulated Universe */}
            {effectiveTab === "universe" && rogue && (
              <section
                className={cn(
                  "surface-card relative rounded-2xl overflow-hidden border-white/[0.06] grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.06]",
                  showDitherTextures && "surface-dot-grid"
                )}
              >
                {/* Divergent Universe */}
                <div className="relative z-10 lg:col-span-7 p-4 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[13px] font-medium text-[var(--text-primary)]">
                        Divergent Universe
                      </span>
                      {rogue.du_title && (
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)] truncate">
                          {rogue.du_title_icon && (
                            <SafeIcon
                              src={rogue.du_title_icon}
                              alt=""
                              surface="dark-glyph"
                              className="h-4 w-4 shrink-0 rounded"
                            />
                          )}
                          <span className="truncate">{rogue.du_title}</span>
                        </span>
                      )}
                    </div>
                    <span className="tabular-nums-ui shrink-0 text-[12px] font-semibold text-[var(--hsr-lightning)]">
                      Synchronicity{" "}
                      <DossierMetricValue
                        value={`Lv. ${rogue.du_season_level}`}
                      />
                    </span>
                  </div>

                  {rogue.du_weekly_score_max > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex items-baseline justify-between text-[11.5px]">
                        <span className="text-[var(--text-muted)]">
                          Weekly points
                        </span>
                        <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                          <DossierMetricValue
                            value={`${rogue.du_weekly_score} / ${rogue.du_weekly_score_max}`}
                          />
                        </span>
                      </div>
                      <DotMatrixBar
                        percent={duWeeklyPct}
                        color={
                          duWeeklyPct >= 100
                            ? "var(--tone-success)"
                            : "var(--hsr-lightning)"
                        }
                        size="xs"
                        ariaLabel="Divergent Universe weekly points"
                      />
                    </div>
                  )}

                  <div className="tabular-nums-ui flex flex-wrap gap-x-5 gap-y-1 text-[11.5px] text-[var(--text-muted)]">
                    <span>
                      Inspiration Circuit{" "}
                      <strong className="font-medium text-[var(--text-primary)]">
                        <DossierMetricValue value={rogue.du_skill_tree} />
                      </strong>
                    </span>
                    {rogue.du_tasks_total > 0 && (
                      <span>
                        Stable Computing Array{" "}
                        <strong className="font-medium text-[var(--text-primary)]">
                          <DossierMetricValue
                            value={`${rogue.du_tasks_finished}/${rogue.du_tasks_total}`}
                          />
                        </strong>
                      </span>
                    )}
                  </div>
                </div>

                {/* Simulated Universe */}
                <div className="relative z-10 lg:col-span-5 p-4 space-y-2.5 overflow-hidden">
                  <ProfileDitherOverlay
                    className="right-0 bottom-0 h-24 w-44 max-w-[65%] opacity-[0.26]"
                    style={{
                      maskImage: CORNER_DITHER_BR_MASK,
                      WebkitMaskImage: CORNER_DITHER_BR_MASK,
                      backgroundPosition: hashProfileDitherOffset(
                        `su:${profile.player.uid || "hsr"}`
                      ),
                    }}
                  />
                  <div className="relative z-10 flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-[var(--text-primary)]">
                      Simulated Universe
                    </span>
                    <AsciiHalftoneAccent variant="rail" className="opacity-85" />
                  </div>
                  <div className="grid grid-cols-2 gap-x-5 gap-y-1.5 text-[11.5px]">
                    {[
                      { label: "Blessings", val: rogue.su_blessings },
                      { label: "Curios", val: rogue.su_curios },
                      { label: "Ability tree", val: rogue.su_ability_tree },
                      { label: "Clears", val: rogue.su_clears },
                    ].map((row) => (
                      <div
                        key={row.label}
                        className="flex items-baseline justify-between gap-2 py-1"
                      >
                        <span className="text-[var(--text-muted)]">
                          {row.label}
                        </span>
                        <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                          <DossierMetricValue value={row.val} />
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            )}
          </ProfileTabPanel>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
