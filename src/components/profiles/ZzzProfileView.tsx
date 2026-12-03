import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  Disc3,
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
  cvTierColor,
  cvTierLabel,
  parseStatPercent,
} from "../../lib/buildRating";
import {
  fetchHoyoCharacterDetail,
  type EndgameModeEntry,
  type HoyoBangboo,
  type HoyoCharacter,
  type HoyoCombatStat,
  type HoyoGearPiece,
  type HoyoMiniAvatar,
  type HoyoProfile,
  type HoyoStatPair,
} from "../../lib/tauri";
import { MaskedUid } from "../AccountConnectPrimitives";
import { DotMatrixBar } from "../DotMatrixBar";
import { type SelectOption } from "../HalcyonSelect";
import { PixelLoader } from "../PixelLoader";
import { SegmentedControl } from "../SegmentedControl";
import { ZzzAttributeIcon } from "./GameElementIcons";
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
  getInteractiveCardStyle,
  getZzzAttributePalette,
  hashProfileDitherOffset,
  openProfileExternal,
  useTabDirection,
  type EndgameCycleItem,
  type EndgameSquadMember,
  type ProfileTabOption,
  type RosterFilterGroup,
} from "./ProfilePrimitives";

const ZZZ_BASE_ATTRIBUTES = [
  "Fire",
  "Ice",
  "Electric",
  "Ether",
  "Physical",
] as const;
const ZZZ_ROLE_ORDER = [
  "Attack",
  "Anomaly",
  "Stun",
  "Support",
  "Defense",
  "Rupture",
] as const;
const CORE_LETTERS = ["A", "B", "C", "D", "E", "F"] as const;
const ZZZ_SKILL_ORDER: readonly string[] = [
  "Basic",
  "Special",
  "Dodge",
  "Chain",
  "Assist",
];
const LUMINOUS_GOLD = "#efd28d";
const S_RANK_GOLD = "#d6b46a";

type ZzzRosterSort = "level" | "rarity" | "mindscape" | "name";
const ZZZ_SORT_OPTIONS: SelectOption[] = [
  { value: "level", label: "Sort: Level" },
  { value: "rarity", label: "Sort: Rank" },
  { value: "mindscape", label: "Sort: Mindscape" },
  { value: "name", label: "Sort: A–Z" },
];

type ZzzTab = "overview" | "agents" | "hollow";
const ZZZ_TAB_ORDER: readonly ZzzTab[] = ["overview", "agents", "hollow"];

function parseZzzNumericStat(raw: string): number {
  const numeric = Number.parseFloat(raw.replace(/[%+,\s]/g, ""));
  return Number.isFinite(numeric) ? numeric : 0;
}

/**
 * Resolves the display attribute for a ZZZ Agent, giving Void Hunters and special
 * unique-attribute Agents their exact signature attribute (prioritized over raw sub_element IDs
 * in case HoYoLAB/Enka renumbers sub_element_type across patches).
 */
function resolveZzzAgentAttribute(agent: HoyoCharacter): string {
  const n = `${agent.name} ${agent.short_name || ""}`.toLowerCase();
  if (n.includes("shunguang")) return "Honed Edge";
  if (n.includes("remielle")) return "Lumiflux";
  if (n.includes("velina")) return "Wind";
  if (n.includes("sunbringer") || n.includes("eldreda") || n.includes("lindverne") || n.includes("dracaene")) {
    return "Genesis Flare";
  }
  if (n.includes("yixuan")) return "Auric Ink";
  if (n.includes("miyabi")) return "Frost";
  const sub = (agent.sub_element || "").trim();
  if (sub) return sub;
  return agent.element.trim() || "Physical";
}

function normalizeZzzBaseAttribute(
  element: string,
  subElement?: string | null
): string {
  const combined = `${subElement ?? ""} ${element}`.toLowerCase();
  if (combined.includes("lumi") || combined.includes("lumen")) return "Lumiflux";
  if (combined.includes("wind")) return "Wind";
  if (combined.includes("fire") || combined.includes("genesis") || combined.includes("flare")) return "Fire";
  if (combined.includes("ice") || combined.includes("frost")) return "Ice";
  if (combined.includes("electric")) return "Electric";
  if (combined.includes("ether") || combined.includes("auric")) return "Ether";
  if (combined.includes("physical") || combined.includes("honed")) return "Physical";
  return element.trim() || "Physical";
}

function isBangbooSRank(b: HoyoBangboo): boolean {
  const r = b.rarity.trim().toUpperCase();
  return r.startsWith("S") || r === "5" || r === "5★";
}

function isZzzSRank(agent: HoyoCharacter): boolean {
  return (
    agent.rarity >= 5 || agent.rarity_label.trim().toUpperCase().startsWith("S")
  );
}

function ZzzRankStamp({ isSRank }: { isSRank: boolean }) {
  return (
    <span
      aria-label={isSRank ? "S-Rank Agent" : "A-Rank Agent"}
      className={cn(
        "font-display inline-flex items-center justify-center rounded-[4px] px-1.5 py-0.5 text-[11px] font-extrabold leading-none shadow-sm",
        isSRank
          ? "bg-[#d6b46a] text-[#131215]"
          : "bg-[#9e9890] text-[#131215]"
      )}
    >
      {isSRank ? "S" : "A"}
    </span>
  );
}

interface ZzzCritInsight {
  crText: string;
  cdText: string;
  crNum: number;
  cdNum: number;
  ratioText: string;
  balanced: boolean;
  cue: string | null;
  tooltip: string;
}

function computeZzzCritInsight(
  stats: HoyoCombatStat[]
): ZzzCritInsight | null {
  let crStat: HoyoCombatStat | null = null;
  let cdStat: HoyoCombatStat | null = null;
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
  const isCritBuilt = cr >= 25 || cd >= 80;
  const balanced = isCapped
    ? cd >= 140
    : cr >= 45 && ratio >= 1.7 && ratio <= 2.35;
  const cue = isCapped
    ? "CR capped"
    : balanced
    ? "Near 1:2"
    : isCritBuilt && cr < 85 && ratio > 2.4
    ? "CR-light"
    : isCritBuilt && cr >= 50 && ratio < 1.65
    ? "CD-light"
    : null;
  const tooltip = isCapped
    ? `Crit Ratio 1 : ${ratioText} (${crStat.total} CR / ${cdStat.total} CD · CRIT Rate at cap)`
    : `Crit Ratio 1 : ${ratioText} (${crStat.total} CR / ${cdStat.total} CD · ideal ~1 : 2.0)`;

  return {
    crText: crStat.total,
    cdText: cdStat.total,
    crNum: cr,
    cdNum: cd,
    ratioText,
    balanced,
    cue,
    tooltip,
  };
}

function buildZzzDiscordSummary(
  ag: HoyoCharacter,
  substatCv: number,
  crit: ZzzCritInsight | null
): string {
  const parts: string[] = [`${ag.name} M${ag.rank} Lv.${ag.level}`];
  if (ag.weapon) {
    parts.push(`${ag.weapon.name} U${ag.weapon.refinement}`);
  }
  if (crit && (crit.crNum >= 20 || crit.cdNum >= 70)) {
    parts.push(`${crit.crText} CR / ${crit.cdText} CD`);
  }
  const apStat = ag.stats.find((st) => classifyZzzStatKey(st.name) === "ap");
  if (apStat && Number.parseFloat(apStat.total.replace(/,/g, "")) >= 200) {
    parts.push(`${apStat.total} AP`);
  }

  let setSummary = "";
  if (ag.set_bonuses.length > 0) {
    setSummary = ag.set_bonuses
      .map(
        (sb) =>
          `${sb.count >= 4 ? 4 : sb.count >= 2 ? 2 : sb.count}pc ${sb.name}`
      )
      .join(" + ");
  } else if (ag.gear.length > 0) {
    const counts = new Map<string, number>();
    for (const g of ag.gear) {
      if (g.set_name) counts.set(g.set_name, (counts.get(g.set_name) ?? 0) + 1);
    }
    setSummary = Array.from(counts.entries())
      .filter(([, count]) => count >= 2)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => `${count >= 4 ? 4 : 2}pc ${name}`)
      .join(" + ");
  }
  if (setSummary) parts.push(setSummary);

  const core = ag.skills.find((s) => s.kind === "Core");
  if (core && core.display_level) {
    parts.push(`Core ${core.display_level}`);
  }
  const combatSkills = ag.skills
    .filter((s) => s.kind !== "Core")
    .sort((a, b) => {
      const ai = ZZZ_SKILL_ORDER.indexOf(a.kind);
      const bi = ZZZ_SKILL_ORDER.indexOf(b.kind);
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    })
    .slice(0, 5);
  if (combatSkills.length > 0 && combatSkills.some((s) => s.level > 0)) {
    parts.push(`Skills ${combatSkills.map((s) => s.level).join("/")}`);
  }
  if (substatCv > 0) {
    parts.push(`${substatCv.toFixed(1)} CV`);
  }
  return parts.join(" · ");
}

const ZZZ_PORTRAIT_DEFAULT_FOCAL = "50% 8%";
/**
 * Empirically audited `object-position` overrides for ZZZ 684×356 (1.92:1)
 * wide portrait banners cropped into vertical cards & hero bays. Keeps faces
 * dead-center for asymmetric compositions (e.g. Aria, Nangong Yu, Rina, Norma).
 */
const ZZZ_PORTRAIT_FOCAL_OVERRIDES: Record<number, string> = {
  1021: "56% 8%", // Nekomata
  1031: "52% 8%", // Nicole
  1041: "41% 8%", // Soldier 11
  1081: "54% 8%", // Billy
  1091: "43% 8%", // Miyabi
  1101: "54% 8%", // Koleda
  1151: "43% 8%", // Lucy
  1161: "54% 8%", // Lighter
  1201: "46% 8%", // Harumasa
  1211: "71% 8%", // Rina
  1221: "59% 8%", // Yanagi
  1301: "45% 8%", // Orphie & Magus
  1341: "38% 8%", // Zhao
  1361: "45% 8%", // Trigger
  1431: "46% 8%", // Ye Shunguang
  1451: "56% 8%", // Lucia
  1491: "45% 8%", // Sunna
  1501: "18% 8%", // Aria
  1511: "84% 8%", // Nangong Yu
  1561: "56% 8%", // Velina
  1571: "37% 8%", // Norma
};

function getZzzPortraitFocal(id: number): string {
  return ZZZ_PORTRAIT_FOCAL_OVERRIDES[id] ?? ZZZ_PORTRAIT_DEFAULT_FOCAL;
}

function isZeroStatValue(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "-" || trimmed === "—") return true;
  const numeric = Number.parseFloat(trimmed.replace(/[%+,\s]/g, ""));
  return Number.isFinite(numeric) && numeric === 0;
}

function formatStatDisplay(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^([+-]?)(\d{4,})(\.\d+)?(%?)$/);
  if (!match) return raw;
  const [, sign, intPart, frac = "", suffix = ""] = match;
  return `${sign}${Number(intPart).toLocaleString("en-US")}${frac}${suffix}`;
}

function shortenZzzStatName(
  name: string,
  compact = false,
  value?: string
): string {
  const trimmed = name.replace(/\u00a0/g, " ").trim();
  const lower = trimmed.toLowerCase();
  const isPct = Boolean(value && value.includes("%"));
  if (lower === "anomaly proficiency") {
    return compact ? "AP" : "Anomaly Prof.";
  }
  if (lower === "anomaly mastery") return compact ? "AM" : "Anomaly Mastery";
  if (lower === "max hp" || lower === "hp") return isPct ? "HP%" : "HP";
  if (lower === "atk") return isPct ? "ATK%" : "ATK";
  if (lower === "def") return isPct ? "DEF%" : "DEF";
  if (lower === "critical rate" || lower === "crit rate") {
    return compact ? "CRIT Rate" : "CRIT Rate";
  }
  if (
    lower === "critical dmg" ||
    lower === "critical damage" ||
    lower === "crit dmg"
  ) {
    return "CRIT DMG";
  }
  if (lower === "energy generation rate" || lower === "energy regen") {
    return compact ? "ER" : "Energy Regen";
  }
  if (lower.endsWith(" dmg bonus")) {
    return trimmed.slice(0, -6);
  }
  return trimmed;
}

type ZzzStatKey =
  | "atk"
  | "crit_rate"
  | "crit_dmg"
  | "elem_dmg"
  | "ap"
  | "impact"
  | "hp"
  | "sheer_force"
  | "def"
  | "am"
  | "energy_regen"
  | "pen_ratio"
  | "pen"
  | "other";

function classifyZzzStatKey(name: string): ZzzStatKey {
  const lower = name.replace(/\u00a0/g, " ").trim().toLowerCase();
  const crit = classifyCritStat(name);
  if (crit === "cr") return "crit_rate";
  if (crit === "cd") return "crit_dmg";
  if (lower === "atk") return "atk";
  if (lower === "hp" || lower === "max hp") return "hp";
  if (lower === "def") return "def";
  if (lower === "impact") return "impact";
  if (lower === "anomaly proficiency") return "ap";
  if (lower === "anomaly mastery") return "am";
  if (lower === "sheer force") return "sheer_force";
  if (lower === "energy regen" || lower === "energy generation rate") {
    return "energy_regen";
  }
  if (lower === "pen ratio") return "pen_ratio";
  if (lower === "pen") return "pen";
  if (lower.includes("dmg bonus") || /\bdmg$/i.test(lower)) return "elem_dmg";
  return "other";
}

function partitionZzzStats(
  stats: HoyoCombatStat[],
  role: string
): { primary: HoyoCombatStat[]; secondary: HoyoCombatStat[] } {
  const nonZero = stats.filter((st) => !isZeroStatValue(st.total));
  if (nonZero.length === 0) return { primary: [], secondary: [] };

  const roleKey = role.trim().toLowerCase();
  const crStat = nonZero.find((s) => classifyZzzStatKey(s.name) === "crit_rate");
  const crVal = crStat
    ? Number.parseFloat(crStat.total.replace(/[%+,\s]/g, "")) || 0
    : 0;

  let priorityKeys: ZzzStatKey[];
  if (roleKey.includes("rupture")) {
    priorityKeys = [
      "sheer_force",
      "hp",
      "crit_rate",
      "crit_dmg",
      "elem_dmg",
      "atk",
    ];
  } else if (roleKey.includes("stun")) {
    priorityKeys = ["impact", "atk", "crit_rate", "crit_dmg", "elem_dmg", "hp"];
  } else if (roleKey.includes("anomaly")) {
    priorityKeys =
      crVal >= 35
        ? ["atk", "crit_rate", "crit_dmg", "ap", "elem_dmg", "hp"]
        : ["atk", "ap", "elem_dmg", "hp", "crit_rate", "crit_dmg"];
  } else if (roleKey.includes("defense")) {
    priorityKeys = ["impact", "atk", "hp", "crit_rate", "ap", "crit_dmg"];
  } else if (roleKey.includes("support")) {
    priorityKeys = ["atk", "hp", "ap", "crit_rate", "elem_dmg", "impact"];
  } else {
    priorityKeys = [
      "atk",
      "crit_rate",
      "crit_dmg",
      "elem_dmg",
      "ap",
      "impact",
      "hp",
    ];
  }

  const secondaryOrder: ZzzStatKey[] = [
    "hp",
    "elem_dmg",
    "ap",
    "impact",
    "crit_rate",
    "crit_dmg",
    "atk",
    "sheer_force",
    "def",
    "am",
    "energy_regen",
    "pen_ratio",
    "pen",
    "other",
  ];

  const primary: HoyoCombatStat[] = [];
  const picked = new Set<HoyoCombatStat>();

  for (const key of priorityKeys) {
    if (primary.length >= 4) break;
    const match = nonZero.find(
      (st) => !picked.has(st) && classifyZzzStatKey(st.name) === key
    );
    if (match) {
      primary.push(match);
      picked.add(match);
    }
  }

  const secondary = nonZero
    .filter((st) => !picked.has(st))
    .sort((a, b) => {
      const ai = secondaryOrder.indexOf(classifyZzzStatKey(a.name));
      const bi = secondaryOrder.indexOf(classifyZzzStatKey(b.name));
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    });

  return { primary, secondary };
}

function getZzzKpiHighlight(
  statName: string,
  role: string,
  anomalyFocus: boolean,
  attrColor: string
): { color: string } | null {
  const key = classifyZzzStatKey(statName);
  const roleKey = role.trim().toLowerCase();
  if (key === "elem_dmg") return { color: attrColor };
  if (key === "ap" && (anomalyFocus || roleKey.includes("anomaly"))) {
    return { color: attrColor };
  }
  if (key === "sheer_force" && roleKey.includes("rupture")) {
    return { color: attrColor };
  }
  if (key === "impact" && roleKey.includes("stun")) {
    return { color: attrColor };
  }
  if ((key === "crit_rate" || key === "crit_dmg") && !anomalyFocus) {
    return { color: "var(--tone-warning)" };
  }
  return null;
}

function mapZzzSquadMembers(avatars: HoyoMiniAvatar[]): EndgameSquadMember[] {
  return avatars.map((av) => ({
    id: av.id,
    name: av.name || `Lv. ${av.level}`,
    iconUrl: av.icon_url,
    badge:
      av.rank != null ? `M${av.rank}` : av.level > 0 ? `Lv.${av.level}` : null,
    accentColor: av.element
      ? getZzzAttributePalette(av.element).bright
      : undefined,
    rarity: av.rarity,
  }));
}

function isAnomalyScaledAgent(agent: HoyoCharacter): boolean {
  if (!agent.role.trim().toLowerCase().includes("anomaly")) return false;
  const crStat = agent.stats.find(
    (s) => classifyZzzStatKey(s.name) === "crit_rate"
  );
  const crVal = crStat ? parseZzzNumericStat(crStat.total) : 0;
  // Miyabi is Anomaly + Frost but scales primarily off CRIT; treat >= 35% CR as Crit-scaled
  return crVal < 35;
}

interface ZzzBuildPowerCue {
  label: string;
  shortLabel: string;
  color: string;
  title: string;
}

function getZzzAgentBuildPowerCue(
  agent: HoyoCharacter
): ZzzBuildPowerCue | null {
  const cv = computeCharacterCv(agent, "ZenlessZoneZero");
  const apStat = agent.stats.find((st) => classifyZzzStatKey(st.name) === "ap");
  const apNum = apStat ? parseZzzNumericStat(apStat.total) : 0;
  const anomalyFocus = isAnomalyScaledAgent(agent);

  if (anomalyFocus && apNum >= 150) {
    const color =
      apNum >= 400
        ? LUMINOUS_GOLD
        : apNum >= 320
        ? "var(--tone-warning)"
        : apNum >= 250
        ? "var(--tone-success)"
        : "var(--text-secondary)";
    return {
      label: `${Math.round(apNum)} AP`,
      shortLabel: `${Math.round(apNum)} AP`,
      color,
      title: `Anomaly Proficiency ${apStat?.total ?? Math.round(apNum)}${
        cv.totalSubstatCv > 0 ? ` · ${cv.totalSubstatCv.toFixed(1)} CV` : ""
      }`,
    };
  }

  if (cv.totalSubstatCv > 0) {
    const color =
      cv.totalSubstatCv >= 145 ? LUMINOUS_GOLD : cvTierColor(cv.tier);
    return {
      label: `${cv.totalSubstatCv.toFixed(1)} CV`,
      shortLabel: `${Math.round(cv.totalSubstatCv)} CV`,
      color,
      title: `Drive Disc substat Crit Value: ${cv.totalSubstatCv.toFixed(1)} CV${
        cvTierLabel(cv.tier) ? ` (${cvTierLabel(cv.tier)})` : ""
      }`,
    };
  }

  if (apNum >= 200) {
    const color =
      apNum >= 400
        ? LUMINOUS_GOLD
        : apNum >= 320
        ? "var(--tone-warning)"
        : "var(--tone-success)";
    return {
      label: `${Math.round(apNum)} AP`,
      shortLabel: `${Math.round(apNum)} AP`,
      color,
      title: `Anomaly Proficiency ${apStat?.total ?? Math.round(apNum)}`,
    };
  }

  return null;
}

interface ZzzActiveSetBonus {
  name: string;
  count: number;
  desc?: string;
}

function getActiveZzzSetBonuses(agent: HoyoCharacter): ZzzActiveSetBonus[] {
  if (agent.set_bonuses.length > 0) {
    return [...agent.set_bonuses]
      .sort((a, b) => b.count - a.count)
      .map((sb) => ({
        name: sb.name,
        count: sb.count >= 4 ? 4 : sb.count >= 2 ? 2 : sb.count,
        desc: sb.desc || undefined,
      }));
  }
  if (agent.gear.length === 0) return [];
  const counts = new Map<string, number>();
  for (const g of agent.gear) {
    if (g.set_name) counts.set(g.set_name, (counts.get(g.set_name) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => ({
      name,
      count: count >= 4 ? 4 : 2,
    }));
}

function getZzzDiscCvColor(cv: number): string {
  if (cv >= 32) return LUMINOUS_GOLD;
  if (cv >= 24) return "var(--tone-warning)";
  if (cv >= 16) return "var(--tone-success)";
  return "var(--text-muted)";
}

function getZzzDiscApColor(ap: number): string {
  if (ap >= 36) return LUMINOUS_GOLD;
  if (ap >= 27) return "var(--tone-warning)";
  if (ap >= 18) return "var(--tone-success)";
  return "var(--text-muted)";
}

function computeZzzDiscSubstatAp(disc: HoyoGearPiece): number {
  let total = 0;
  for (const s of disc.sub_stats) {
    if (classifyZzzStatKey(s.name) === "ap") {
      total += parseZzzNumericStat(s.value);
    }
  }
  return Math.round(total);
}

type ZzzSubstatHeatTier = "hero" | "effective" | "neutral" | "dead";

function classifyZzzSubstatHeat(
  sub: HoyoStatPair,
  agentRole: string,
  anomalyFocus: boolean
): ZzzSubstatHeatTier {
  const key = classifyZzzStatKey(sub.name);
  const isPercent = sub.value.includes("%") || sub.name.includes("%");
  const roleLower = agentRole.trim().toLowerCase();

  if (key === "crit_rate" || key === "crit_dmg") {
    return anomalyFocus ? "effective" : "hero";
  }
  if (key === "ap") {
    return anomalyFocus ? "hero" : "effective";
  }
  if (key === "atk") {
    return isPercent ? "effective" : "dead";
  }
  if (key === "pen" || key === "pen_ratio") {
    return "effective";
  }
  if (key === "hp") {
    if (!isPercent) return "dead";
    return roleLower.includes("rupture") ? "effective" : "neutral";
  }
  if (key === "def") {
    if (!isPercent) return "dead";
    return roleLower.includes("defense") ? "effective" : "neutral";
  }
  return "neutral";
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

function getOrderedCombatSkills(agent: HoyoCharacter) {
  return agent.skills
    .filter((s) => s.kind !== "Core")
    .sort((a, b) => {
      const ai = ZZZ_SKILL_ORDER.indexOf(a.kind);
      const bi = ZZZ_SKILL_ORDER.indexOf(b.kind);
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    })
    .slice(0, 5);
}

export function ZzzProfileView({
  profile,
  fallbackModes,
}: {
  profile: HoyoProfile;
  fallbackModes: EndgameModeEntry[];
}) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const [activeTab, setActiveTab] = useState<ZzzTab>("overview");
  const [returnTab, setReturnTab] = useState<ZzzTab>("overview");
  const [spotlightId, setSpotlightId] = useState<number | null>(null);
  const [spotlightDir, setSpotlightDir] = useState<-1 | 1>(1);
  const [studioAgentId, setStudioAgentId] = useState<number | null>(null);
  const [studioDir, setStudioDir] = useState<-1 | 1>(1);
  const [cyclePeriod, setCyclePeriod] = useState<"current" | "previous">(
    "current"
  );
  const [selectedAttrs, setSelectedAttrs] = useState<string[]>([]);
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);
  const [selectedRanks, setSelectedRanks] = useState<string[]>([]);
  const [rosterSort, setRosterSort] = useState<ZzzRosterSort>("level");
  const [rosterSearch, setRosterSearch] = useState("");
  const deferredRosterSearch = useDeferredValue(rosterSearch);
  const [visibleRosterCount, setVisibleRosterCount] = useState(36);
  const [loadedDetails, setLoadedDetails] = useState<
    Record<number, HoyoCharacter>
  >({});
  const [loadingDetailId, setLoadingDetailId] = useState<number | null>(null);
  const [detailErrors, setDetailErrors] = useState<Record<number, string>>({});
  const [expandedCycleId, setExpandedCycleId] = useState<string | null>(null);
  const [failedBannerUrl, setFailedBannerUrl] = useState<string | null>(null);
  const [spotlightCopied, setSpotlightCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  // Reset per-account interactive state cleanly when switching accounts
  useEffect(() => {
    setStudioAgentId(null);
    setSpotlightId(null);
    setExpandedCycleId(null);
    setLoadedDetails({});
    setDetailErrors({});
    setVisibleRosterCount(36);
  }, [profile.player.uid]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const toggleMultiFilter = useCallback(
    (setter: Dispatch<SetStateAction<string[]>>, id: string) => {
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

  const handleRosterSortChange = useCallback((val: string) => {
    setRosterSort(val as ZzzRosterSort);
    setVisibleRosterCount(36);
  }, []);

  const hasActiveRosterFilters =
    rosterSearch.trim().length > 0 ||
    selectedAttrs.length > 0 ||
    selectedRoles.length > 0 ||
    selectedRanks.length > 0;

  const clearRosterFilters = useCallback(() => {
    setRosterSearch("");
    setSelectedAttrs([]);
    setSelectedRoles([]);
    setSelectedRanks([]);
    setVisibleRosterCount(36);
  }, []);

  /** Unified deduplicated Agent pool (prefers richer/live-loaded records). */
  const allAgents = useMemo(() => {
    const map = new Map<number, HoyoCharacter>();
    for (const c of profile.roster) {
      map.set(c.id, loadedDetails[c.id] ?? c);
    }
    for (const c of profile.showcase) {
      const candidate = loadedDetails[c.id] ?? c;
      const existing = map.get(c.id);
      if (
        !existing ||
        (candidate.detail_loaded && !existing.detail_loaded) ||
        candidate.gear.length > existing.gear.length ||
        candidate.stats.length > existing.stats.length
      ) {
        map.set(c.id, candidate);
      }
    }
    return Array.from(map.values());
  }, [profile.roster, profile.showcase, loadedDetails]);

  const overviewShowcaseAgents = useMemo(() => {
    if (profile.showcase.length > 0) {
      return profile.showcase
        .slice(0, 8)
        .map((c) => loadedDetails[c.id] ?? c);
    }
    return [...allAgents]
      .sort(
        (a, b) =>
          b.level - a.level ||
          (isZzzSRank(b) ? 1 : 0) - (isZzzSRank(a) ? 1 : 0) ||
          b.rank - a.rank ||
          b.gear.length - a.gear.length
      )
      .slice(0, 4);
  }, [profile.showcase, allAgents, loadedDetails]);

  const loadAgentDetail = useCallback(async (id: number) => {
    setLoadingDetailId(id);
    setDetailErrors((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    try {
      const res = await fetchHoyoCharacterDetail("ZenlessZoneZero", id);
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
            : "Could not load W-Engine & Drive Discs.",
      }));
    } finally {
      setLoadingDetailId((cur) => (cur === id ? null : cur));
    }
  }, []);

  /* ===========================
     LIVE SPOTLIGHT STATE
  =========================== */

  const spotlightAgent = useMemo<HoyoCharacter | null>(() => {
    if (overviewShowcaseAgents.length === 0) return null;
    if (spotlightId !== null) {
      const match = overviewShowcaseAgents.find((c) => c.id === spotlightId);
      if (match) return match;
    }
    return overviewShowcaseAgents[0] ?? null;
  }, [overviewShowcaseAgents, spotlightId]);

  useEffect(() => {
    setSpotlightCopied(false);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, [spotlightAgent?.id]);

  // Lazily hydrate spotlight agent if its detail record wasn't preloaded
  useEffect(() => {
    if (
      spotlightAgent &&
      !spotlightAgent.detail_loaded &&
      loadingDetailId !== spotlightAgent.id &&
      !detailErrors[spotlightAgent.id]
    ) {
      void loadAgentDetail(spotlightAgent.id);
    }
  }, [spotlightAgent, loadingDetailId, detailErrors, loadAgentDetail]);

  const selectSpotlight = useCallback(
    (nextId: number) => {
      const curIdx = overviewShowcaseAgents.findIndex(
        (c) => c.id === (spotlightId ?? overviewShowcaseAgents[0]?.id)
      );
      const nextIdx = overviewShowcaseAgents.findIndex((c) => c.id === nextId);
      setSpotlightDir(nextIdx >= curIdx ? 1 : -1);
      setSpotlightId(nextId);
    },
    [overviewShowcaseAgents, spotlightId]
  );

  const spotlightAttrLabel = spotlightAgent
    ? resolveZzzAgentAttribute(spotlightAgent)
    : "Physical";

  const spotlightPalette = useMemo(
    () => getZzzAttributePalette(spotlightAttrLabel),
    [spotlightAttrLabel]
  );

  const spotlightCv = useMemo(
    () => computeCharacterCv(spotlightAgent, "ZenlessZoneZero"),
    [spotlightAgent]
  );

  const spotlightCrit = useMemo(
    () => (spotlightAgent ? computeZzzCritInsight(spotlightAgent.stats) : null),
    [spotlightAgent]
  );

  const spotlightAnomalyFocus = useMemo(
    () => (spotlightAgent ? isAnomalyScaledAgent(spotlightAgent) : false),
    [spotlightAgent]
  );

  const spotlightSets = useMemo(
    () => (spotlightAgent ? getActiveZzzSetBonuses(spotlightAgent) : []),
    [spotlightAgent]
  );

  const spotlightPrimaryStats = useMemo(() => {
    if (!spotlightAgent) return [];
    return partitionZzzStats(spotlightAgent.stats, spotlightAgent.role).primary;
  }, [spotlightAgent]);

  const spotlightCoreSkill = useMemo(
    () => spotlightAgent?.skills.find((s) => s.kind === "Core") ?? null,
    [spotlightAgent]
  );

  const spotlightCombatSkills = useMemo(
    () => (spotlightAgent ? getOrderedCombatSkills(spotlightAgent) : []),
    [spotlightAgent]
  );

  const spotlightDiscAp = useMemo(
    () =>
      spotlightAgent
        ? spotlightAgent.gear.reduce(
            (sum, disc) => sum + computeZzzDiscSubstatAp(disc),
            0
          )
        : 0,
    [spotlightAgent]
  );

  const spotlightBuildSummary = useMemo(
    () =>
      spotlightAgent
        ? buildZzzDiscordSummary(
            spotlightAgent,
            spotlightCv.totalSubstatCv,
            spotlightCrit
          )
        : null,
    [spotlightAgent, spotlightCv.totalSubstatCv, spotlightCrit]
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

  /* ===========================
     AGENTS ROSTER FILTERS
  =========================== */

  const ownedRoles = useMemo(() => {
    const seen = new Map<string, string>();
    for (const ag of allAgents) {
      const raw = ag.role.trim();
      if (!raw) continue;
      const key = raw.toLowerCase();
      if (!seen.has(key)) seen.set(key, raw);
    }
    return Array.from(seen.values()).sort((a, b) => {
      const ai = ZZZ_ROLE_ORDER.findIndex(
        (r) => r.toLowerCase() === a.toLowerCase()
      );
      const bi = ZZZ_ROLE_ORDER.findIndex(
        (r) => r.toLowerCase() === b.toLowerCase()
      );
      if (ai !== -1 && bi !== -1) return ai - bi;
      if (ai !== -1) return -1;
      if (bi !== -1) return 1;
      return a.localeCompare(b);
    });
  }, [allAgents]);

  const rosterFilterGroups = useMemo<RosterFilterGroup[]>(() => {
    const hasWind = allAgents.some(
      (ag) => normalizeZzzBaseAttribute(ag.element, resolveZzzAgentAttribute(ag)) === "Wind"
    );
    const hasLumiflux = allAgents.some(
      (ag) => resolveZzzAgentAttribute(ag) === "Lumiflux"
    );
    const attrFilters = [
      ...ZZZ_BASE_ATTRIBUTES,
      ...(hasWind ? ["Wind"] : []),
      ...(hasLumiflux ? ["Lumiflux"] : []),
    ];
    const groups: RosterFilterGroup[] = [
      {
        id: "attribute",
        label: "Attribute",
        options: attrFilters.map((attr) => {
          const pal = getZzzAttributePalette(attr);
          return {
            id: attr,
            label: attr,
            accent: pal.cssVar,
            icon: (
              <ZzzAttributeIcon
                attribute={attr}
                className="h-3 w-3 shrink-0"
                style={{ color: pal.cssVar }}
              />
            ),
          };
        }),
        selected: selectedAttrs,
        onToggle: (id) => toggleMultiFilter(setSelectedAttrs, id),
        onClear: () => {
          setSelectedAttrs([]);
          setVisibleRosterCount(36);
        },
      },
    ];

    if (ownedRoles.length > 0) {
      groups.push({
        id: "role",
        label: "Specialty",
        options: ownedRoles.map((role) => ({
          id: role.toLowerCase(),
          label: role,
        })),
        selected: selectedRoles,
        onToggle: (id) => toggleMultiFilter(setSelectedRoles, id),
        onClear: () => {
          setSelectedRoles([]);
          setVisibleRosterCount(36);
        },
      });
    }

    groups.push({
      id: "rank",
      label: "Rank",
      options: [
        { id: "S", label: "S-Rank", accent: S_RANK_GOLD },
        { id: "A", label: "A-Rank", accent: "#9e9890" },
      ],
      selected: selectedRanks,
      onToggle: (id) => toggleMultiFilter(setSelectedRanks, id),
      onClear: () => {
        setSelectedRanks([]);
        setVisibleRosterCount(36);
      },
    });

    return groups;
  }, [
    allAgents,
    ownedRoles,
    selectedAttrs,
    selectedRoles,
    selectedRanks,
    toggleMultiFilter,
  ]);

  const agentBuildCueMap = useMemo(() => {
    const map = new Map<number, ZzzBuildPowerCue | null>();
    for (const ag of allAgents) {
      map.set(ag.id, getZzzAgentBuildPowerCue(ag));
    }
    return map;
  }, [allAgents]);

  const filteredRoster = useMemo(() => {
    const q = deferredRosterSearch.trim().toLowerCase();
    const list = allAgents.filter((c) => {
      if (selectedAttrs.length > 0) {
        const resolvedAttr = resolveZzzAgentAttribute(c);
        const baseAttr = normalizeZzzBaseAttribute(c.element, resolvedAttr);
        if (!selectedAttrs.includes(baseAttr) && !selectedAttrs.includes(resolvedAttr)) return false;
      }
      if (selectedRoles.length > 0) {
        if (!selectedRoles.includes(c.role.trim().toLowerCase())) return false;
      }
      if (selectedRanks.length > 0) {
        const rankKey = isZzzSRank(c) ? "S" : "A";
        if (!selectedRanks.includes(rankKey)) return false;
      }
      if (
        q &&
        !c.name.toLowerCase().includes(q) &&
        !(c.short_name || "").toLowerCase().includes(q) &&
        !c.role.toLowerCase().includes(q) &&
        !(c.faction || "").toLowerCase().includes(q) &&
        !c.element.toLowerCase().includes(q) &&
        !resolveZzzAgentAttribute(c).toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    if (rosterSort === "rarity") {
      return [...list].sort(
        (a, b) =>
          (isZzzSRank(b) ? 1 : 0) - (isZzzSRank(a) ? 1 : 0) ||
          b.level - a.level ||
          b.rank - a.rank ||
          a.name.localeCompare(b.name)
      );
    }
    if (rosterSort === "mindscape") {
      return [...list].sort(
        (a, b) =>
          b.rank - a.rank ||
          (isZzzSRank(b) ? 1 : 0) - (isZzzSRank(a) ? 1 : 0) ||
          b.level - a.level ||
          a.name.localeCompare(b.name)
      );
    }
    if (rosterSort === "name") {
      return [...list].sort((a, b) =>
        (a.short_name || a.name).localeCompare(b.short_name || b.name)
      );
    }
    return [...list].sort(
      (a, b) =>
        b.level - a.level ||
        (isZzzSRank(b) ? 1 : 0) - (isZzzSRank(a) ? 1 : 0) ||
        b.rank - a.rank ||
        a.name.localeCompare(b.name)
    );
  }, [
    allAgents,
    selectedAttrs,
    selectedRoles,
    selectedRanks,
    deferredRosterSearch,
    rosterSort,
  ]);

  const visibleRoster = useMemo(
    () => filteredRoster.slice(0, visibleRosterCount),
    [filteredRoster, visibleRosterCount]
  );

  const sortedBangboos = useMemo(() => {
    return [...profile.bangboos].sort(
      (a, b) =>
        (isBangbooSRank(b) ? 1 : 0) - (isBangbooSRank(a) ? 1 : 0) ||
        b.level - a.level ||
        b.star - a.star ||
        a.name.localeCompare(b.name)
    );
  }, [profile.bangboos]);

  const hasHollowOrBangboo =
    Boolean(profile.hollow) || profile.bangboos.length > 0;

  const tabOptions = useMemo<ProfileTabOption<ZzzTab>[]>(() => {
    const opts: ProfileTabOption<ZzzTab>[] = [
      { id: "overview", label: "Summary" },
      { id: "agents", label: "Agents", count: allAgents.length },
    ];
    if (hasHollowOrBangboo) {
      opts.push(
        profile.hollow && profile.bangboos.length > 0
          ? { id: "hollow", label: "Hollow & Bangboo" }
          : profile.hollow
          ? { id: "hollow", label: "Hollow Zero" }
          : { id: "hollow", label: "Bangboo", count: profile.bangboos.length }
      );
    }
    return opts;
  }, [
    allAgents.length,
    hasHollowOrBangboo,
    profile.hollow,
    profile.bangboos.length,
  ]);

  const effectiveTab: ZzzTab = tabOptions.some((t) => t.id === activeTab)
    ? activeTab
    : "overview";
  const tabDir = useTabDirection(effectiveTab, ZZZ_TAB_ORDER);

  /* ===========================
     AGENT BUILD STUDIO STATE
  =========================== */

  const openStudio = useCallback(
    (agentId: number, fromTab: ZzzTab) => {
      setReturnTab(fromTab);
      setStudioAgentId(agentId);
      const resolved =
        loadedDetails[agentId] ??
        allAgents.find((c) => c.id === agentId) ??
        null;
      if (resolved && !resolved.detail_loaded) {
        void loadAgentDetail(agentId);
      }
    },
    [allAgents, loadedDetails, loadAgentDetail]
  );

  const closeStudio = useCallback(() => {
    setStudioAgentId(null);
    setActiveTab(returnTab);
  }, [returnTab]);

  useEffect(() => {
    if (studioAgentId === null) return;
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
  }, [studioAgentId, closeStudio]);

  const studioAgent: HoyoCharacter | null = useMemo(() => {
    if (studioAgentId === null) return null;
    return (
      loadedDetails[studioAgentId] ??
      allAgents.find((c) => c.id === studioAgentId) ??
      null
    );
  }, [studioAgentId, loadedDetails, allAgents]);

  const studioNavList = useMemo(() => {
    const primary =
      returnTab === "agents" ? filteredRoster : overviewShowcaseAgents;
    if (studioAgentId !== null && primary.some((c) => c.id === studioAgentId)) {
      return primary;
    }
    return allAgents.length > 0 ? allAgents : overviewShowcaseAgents;
  }, [
    returnTab,
    filteredRoster,
    overviewShowcaseAgents,
    allAgents,
    studioAgentId,
  ]);

  const studioNavIndex = useMemo(
    () =>
      studioAgentId !== null
        ? studioNavList.findIndex((c) => c.id === studioAgentId)
        : -1,
    [studioNavList, studioAgentId]
  );

  const navigateStudio = useCallback(
    (delta: -1 | 1) => {
      if (studioNavList.length <= 1 || studioNavIndex < 0) return;
      const nextIdx =
        (studioNavIndex + delta + studioNavList.length) % studioNavList.length;
      const nextAgent = studioNavList[nextIdx];
      if (!nextAgent) return;
      setStudioDir(delta);
      setStudioAgentId(nextAgent.id);
      if (returnTab === "agents") {
        setVisibleRosterCount((cur) => Math.max(cur, nextIdx + 1));
      } else if (overviewShowcaseAgents.some((c) => c.id === nextAgent.id)) {
        setSpotlightDir(delta);
        setSpotlightId(nextAgent.id);
      }
      const resolved = loadedDetails[nextAgent.id] ?? nextAgent;
      if (!resolved.detail_loaded) {
        void loadAgentDetail(nextAgent.id);
      }
    },
    [
      studioNavList,
      studioNavIndex,
      returnTab,
      overviewShowcaseAgents,
      loadedDetails,
      loadAgentDetail,
    ]
  );

  const handlePrevStudioAgent = useCallback(
    () => navigateStudio(-1),
    [navigateStudio]
  );
  const handleNextStudioAgent = useCallback(
    () => navigateStudio(1),
    [navigateStudio]
  );

  const studioAttrLabel = studioAgent
    ? resolveZzzAgentAttribute(studioAgent)
    : "Physical";

  const studioPalette = useMemo(
    () => getZzzAttributePalette(studioAttrLabel),
    [studioAttrLabel]
  );

  const studioCv = useMemo(
    () => computeCharacterCv(studioAgent, "ZenlessZoneZero"),
    [studioAgent]
  );

  const studioCritInsight = useMemo(
    () => (studioAgent ? computeZzzCritInsight(studioAgent.stats) : null),
    [studioAgent]
  );

  const studioSetBonuses = useMemo(
    () => (studioAgent ? getActiveZzzSetBonuses(studioAgent) : []),
    [studioAgent]
  );

  const studioBuildSummary = useMemo(
    () =>
      studioAgent
        ? buildZzzDiscordSummary(
            studioAgent,
            studioCv.totalSubstatCv,
            studioCritInsight
          )
        : null,
    [studioAgent, studioCv.totalSubstatCv, studioCritInsight]
  );

  const studioDetailError =
    studioAgent !== null ? detailErrors[studioAgent.id] : undefined;

  /* ===========================
     HEADER METRICS + INVESTMENT MICRO-RAIL
  =========================== */

  const headerMetrics = useMemo(() => {
    if (profile.summary_stats.length > 0) {
      return profile.summary_stats.slice(0, 5).map((s) => ({
        label: s.label,
        value: s.value,
      }));
    }
    const fallback: { label: string; value: string | number }[] = [];
    if (profile.player.active_days > 0) {
      fallback.push({
        label: "Active days",
        value: profile.player.active_days,
      });
    }
    if (allAgents.length > 0 || profile.player.character_count > 0) {
      fallback.push({
        label: "Agents",
        value: profile.player.character_count || allAgents.length,
      });
    }
    if (profile.bangboos.length > 0) {
      fallback.push({ label: "Bangboo", value: profile.bangboos.length });
    }
    if (profile.player.achievements > 0) {
      fallback.push({ label: "Medals", value: profile.player.achievements });
    }
    return fallback;
  }, [
    profile.summary_stats,
    profile.player,
    allAgents.length,
    profile.bangboos.length,
  ]);

  const bangbooStats = useMemo(() => {
    const total = profile.bangboos.length;
    const sRank = profile.bangboos.filter(isBangbooSRank).length;
    const lv60 = profile.bangboos.filter((b) => b.level >= 60).length;
    const maxStar = profile.bangboos.filter((b) => b.star >= 5).length;
    return { total, sRank, lv60, maxStar };
  }, [profile.bangboos]);

  const investmentMicroStats = useMemo(() => {
    const total = allAgents.length;
    if (total === 0) return null;

    const sRankAgents = allAgents.filter(isZzzSRank);
    const lv60Count = allAgents.filter((ag) => ag.level >= 60).length;
    const sRankM1Plus = sRankAgents.filter((ag) => ag.rank >= 1);
    const m6Count = allAgents.filter((ag) => ag.rank >= 6).length;

    const cvPool =
      overviewShowcaseAgents.length > 0 ? overviewShowcaseAgents : allAgents;
    const rated = cvPool
      .map((ag) => ({
        agent: ag,
        cv: computeCharacterCv(ag, "ZenlessZoneZero"),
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
        : avgCv >= 145
        ? LUMINOUS_GOLD
        : avgCv >= 115
        ? "var(--tone-warning)"
        : avgCv >= 85
        ? "var(--tone-success)"
        : "var(--text-primary)";

    return {
      sRankCount: sRankAgents.length,
      total,
      lv60Count,
      sRankM1PlusCount: sRankM1Plus.length,
      sRankM1PlusTooltip:
        sRankM1Plus.length > 0
          ? `M1+ S-Rank: ${sRankM1Plus
              .sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name))
              .map((ag) => `${ag.short_name || ag.name} M${ag.rank}`)
              .join(", ")}`
          : "S-Rank Agents with Mindscape Cinema unlocked / total M6 Agents",
      m6Count,
      avgCv,
      avgCvColor,
      bestCvLabel: bestCv
        ? `Peak ${Math.round(bestCv.cv.totalSubstatCv)} CV · ${
            bestCv.agent.short_name || bestCv.agent.name
          }`
        : undefined,
    };
  }, [allAgents, overviewShowcaseAgents]);

  /* ===========================
     ENDGAME CYCLES & MONTHLY LEDGER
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
          c.id === "deadly_assault"
            ? "var(--zzz-fire)"
            : c.id.includes("tower")
            ? "var(--zzz-ether)"
            : "var(--zzz-accent)",
        secondaryMetric:
          c.total_score && c.total_score > 0
            ? `${c.total_score.toLocaleString()} pts`
            : undefined,
        hasDetails: c.stages.length > 0,
        detailsLabel:
          c.stages.length > 0
            ? `${c.stages.length} cleared node${
                c.stages.length === 1 ? "" : "s"
              }`
            : undefined,
      }));
    }
    if (cyclePeriod === "previous") return [];
    return fallbackModes.map((m) => ({
      id: m.id,
      name: m.name,
      subtitle: "Active cycle",
      progress: m.progress,
      maxProgress: m.max_progress,
      progressLabel: m.progress_label,
      cleared: m.cleared,
      endTime: m.end_time,
      accentColor: "var(--zzz-accent)",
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

  const hollow = profile.hollow;
  const licensePct =
    hollow && hollow.license_max_level > 0
      ? Math.min(
          100,
          Math.round((hollow.license_level / hollow.license_max_level) * 100)
        )
      : 0;
  const talentPct =
    hollow && hollow.talent_max > 0
      ? Math.min(
          100,
          Math.round((hollow.talent_current / hollow.talent_max) * 100)
        )
      : 0;

  const showHeaderBanner =
    Boolean(profile.player.banner_url) &&
    failedBannerUrl !== profile.player.banner_url;

  const serverLabel = profile.player.region_name || profile.player.region;

  /* ===========================
     AGENT BUILD STUDIO RENDERER
  =========================== */

  const renderAgentBuildStudio = () => {
    if (!studioAgent) return null;

    const isSRank = isZzzSRank(studioAgent);
    const { primary: primaryStats, secondary: secondaryStats } =
      partitionZzzStats(studioAgent.stats, studioAgent.role);
    const coreSkill =
      studioAgent.skills.find((s) => s.kind === "Core") ?? null;
    const orderedSkills = getOrderedCombatSkills(studioAgent);
    const anomalyFocus = isAnomalyScaledAgent(studioAgent);
    const totalDiscSubstatAp = studioAgent.gear.reduce(
      (sum, disc) => sum + computeZzzDiscSubstatAp(disc),
      0
    );
    const totalCvColor =
      studioCv.totalSubstatCv >= 145
        ? LUMINOUS_GOLD
        : cvTierColor(studioCv.tier);
    const hasWeapon = Boolean(studioAgent.weapon);
    const hasSetBonuses = studioSetBonuses.length > 0;
    const hasCoreOrSkills = Boolean(coreSkill || orderedSkills.length > 0);
    const isHydrating = loadingDetailId === studioAgent.id;

    return (
      <section aria-label={`${studioAgent.name} build studio`} className="pt-1">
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
                {returnTab === "agents" ? "Back to Agents" : "Back to Summary"}
              </span>
            </button>

            <span
              aria-hidden="true"
              className="h-4 w-px shrink-0 bg-white/[0.09]"
            />

            <h2 className="font-display text-[20px] font-semibold tracking-[-0.02em] leading-none text-[var(--text-primary)] truncate">
              {studioAgent.name}
            </h2>

            <div className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1">
                <ZzzAttributeIcon
                  attribute={studioAttrLabel}
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: studioPalette.cssVar }}
                />
                <span style={{ color: studioPalette.cssVar }}>
                  {studioAttrLabel || studioPalette.label}
                </span>
              </span>
              {studioAgent.role && (
                <>
                  <span
                    aria-hidden="true"
                    className="text-[var(--text-subtle)]/65"
                  >
                    ·
                  </span>
                  <span>{studioAgent.role}</span>
                </>
              )}
              <span
                aria-hidden="true"
                className="text-[var(--text-subtle)]/65"
              >
                ·
              </span>
              <span
                className="font-semibold"
                style={{ color: isSRank ? S_RANK_GOLD : "var(--text-muted)" }}
              >
                {isSRank ? "S-Rank" : "A-Rank"}
              </span>
              <span
                aria-hidden="true"
                className="text-[var(--text-subtle)]/65"
              >
                ·
              </span>
              <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                Lv. {studioAgent.level}
              </span>
              <span
                aria-hidden="true"
                className="text-[var(--text-subtle)]/65"
              >
                ·
              </span>
              <ProgressionPips
                count={studioAgent.rank}
                max={6}
                shape="film"
                color={studioPalette.cssVar}
                label={`M${studioAgent.rank}`}
                compact
              />
              {studioAgent.faction && (
                <>
                  <span
                    aria-hidden="true"
                    className="hidden xl:inline text-[var(--text-subtle)]/65"
                  >
                    ·
                  </span>
                  <span className="hidden xl:inline text-[11.5px] text-[var(--text-subtle)] truncate max-w-[200px]">
                    {studioAgent.faction}
                  </span>
                </>
              )}
            </div>
          </div>

          <InspectorPagerControls
            index={studioNavIndex >= 0 ? studioNavIndex : 0}
            total={studioNavIndex >= 0 ? studioNavList.length : 1}
            onPrev={handlePrevStudioAgent}
            onNext={handleNextStudioAgent}
            buildSummaryText={studioBuildSummary}
          />
        </div>

        {/* Full-Stage ZZZ Drive Disc Poster Canvas (Wide Native Art Stage + 3×2 Hairline Drive Disc Board) */}
        <div className="mt-4 surface-card-lifted rounded-2xl overflow-hidden divide-y divide-white/[0.06]">
          {/* Top Hero Stage — Proportioned for ZZZ's 684×356 Wide Paintings (Zero Zoom-Blur Crop) */}
          <div className="grid grid-cols-1 lg:grid-cols-12">
            {/* Left — Wide Crisp Agent Art Plate */}
            <div
              className="relative min-h-[235px] lg:min-h-[256px] lg:col-span-5 overflow-hidden bg-[var(--bg-notes-card)] transition-[background] duration-300"
              style={{
                background: `radial-gradient(circle at 46% 32%, color-mix(in srgb, ${studioPalette.bright} 22%, transparent), var(--bg-notes-card) 76%)`,
              }}
            >
              <AnimatePresence initial={false} custom={studioDir}>
                <motion.div
                  key={studioAgent.id}
                  custom={studioDir}
                  initial={
                    enableAnimations
                      ? { opacity: 0, x: studioDir * 30, scale: 1.03 }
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
                    src={studioAgent.portrait_url || studioAgent.icon_url}
                    fallbackSrc={studioAgent.icon_url}
                    alt={studioAgent.name}
                    variant="bust"
                    focalPosition={getZzzPortraitFocal(studioAgent.id)}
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
                    "linear-gradient(to right, transparent 48%, color-mix(in srgb, var(--bg-notes-card) 62%, transparent) 78%, var(--bg-notes-card) 99%)",
                }}
              />
              {/* Deepened bottom vignette */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-28"
                style={{
                  background:
                    "linear-gradient(to top, var(--bg-notes-card) 0%, color-mix(in srgb, var(--bg-notes-card) 86%, transparent) 50%, transparent 100%)",
                }}
              />
              {/* Quiet translucent bottom-left Faction watermark */}
              {studioAgent.faction && (
                <div className="pointer-events-none absolute bottom-3 left-4 right-4 z-30 select-none [text-shadow:0_1px_6px_rgba(12,11,14,0.95)]">
                  <div className="text-[11px] font-medium leading-snug text-[var(--text-secondary)]/90 truncate">
                    {studioAgent.faction}
                  </div>
                </div>
              )}
            </div>

            {/* Right — Band A (Combat Profile) + Band B (W-Engine & Core/Skills) */}
            <motion.div
              key={`zzz-studio-sheet-${studioAgent.id}`}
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
                "lg:col-span-7 relative z-10 flex flex-col justify-between divide-y divide-white/[0.06] overflow-hidden",
                showDitherTextures && "surface-dot-grid"
              )}
            >
            <ProfileDitherOverlay
              className="right-0 top-0 h-28 w-52 max-w-[45%] opacity-[0.22]"
              style={{
                maskImage: CORNER_DITHER_TR_MASK,
                WebkitMaskImage: CORNER_DITHER_TR_MASK,
                backgroundPosition: hashProfileDitherOffset(
                  `zzz-studio:${studioAgent.id}`
                ),
              }}
            />

            {isHydrating && (
              <div className="relative z-10 flex items-center gap-2 bg-black/20 px-5 py-2 text-[11.5px] text-[var(--text-muted)]">
                <PixelLoader variant="verifying" size={13} />
                <span>Loading W-Engine &amp; Drive Discs from HoYoLAB…</span>
              </div>
            )}

            {studioDetailError && !isHydrating && (
              <div className="relative z-10 flex items-center justify-between gap-3 bg-black/20 px-5 py-2 text-[11.5px] text-[var(--text-muted)]">
                <span className="truncate">{studioDetailError}</span>
                <button
                  type="button"
                  onClick={() => void loadAgentDetail(studioAgent.id)}
                  className="btn-press inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <RefreshCw aria-hidden="true" className="h-3 w-3" />
                  <span>Retry</span>
                </button>
              </div>
            )}

            {/* Band A — Combat Profile */}
            {(primaryStats.length > 0 || secondaryStats.length > 0) && (
              <div className="relative z-10 px-5 py-3.5 space-y-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-[11px] font-medium text-[var(--text-subtle)]">
                    Combat profile
                  </span>
                  {(studioCritInsight ||
                    studioCv.totalSubstatCv > 0 ||
                    (anomalyFocus && totalDiscSubstatAp > 0)) && (
                    <div
                      className="tabular-nums-ui inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px]"
                      title={studioCritInsight?.tooltip}
                    >
                      {anomalyFocus && totalDiscSubstatAp > 0 && (
                        <span
                          className="font-semibold"
                          style={{
                            color:
                              totalDiscSubstatAp >= 126
                                ? LUMINOUS_GOLD
                                : totalDiscSubstatAp >= 90
                                ? "var(--tone-warning)"
                                : "var(--tone-success)",
                          }}
                        >
                          +{totalDiscSubstatAp} disc AP
                        </span>
                      )}
                      {studioCritInsight && !anomalyFocus && (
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
                          {(studioCritInsight && !anomalyFocus) ||
                          (anomalyFocus && totalDiscSubstatAp > 0)
                            ? "· "
                            : ""}
                          {studioCv.totalSubstatCv.toFixed(1)} CV
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* 4 Roomy Hairline-Divided Hero Stats */}
                {primaryStats.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-2.5 sm:divide-x sm:divide-white/[0.06]">
                    {primaryStats.map((st, idx) => {
                      const hl = getZzzKpiHighlight(
                        st.name,
                        studioAgent.role,
                        anomalyFocus,
                        studioPalette.cssVar
                      );
                      const label = shortenZzzStatName(st.name, false);
                      const detailTitle =
                        st.base && st.bonus && !isZeroStatValue(st.bonus)
                          ? `${st.name}: ${st.total} (${st.base} + ${st.bonus})`
                          : `${st.name}: ${st.total}`;
                      return (
                        <div
                          key={st.name}
                          title={detailTitle}
                          className={cn(
                            "min-w-0",
                            idx > 0 && "sm:pl-4",
                            idx < primaryStats.length - 1 && "sm:pr-3"
                          )}
                        >
                          <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                            {label}
                          </div>
                          <div
                            className="mt-1 font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]"
                            style={hl ? { color: hl.color } : undefined}
                          >
                            <DossierMetricValue value={st.total} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Compact Inline Secondary Stats Rail */}
                {secondaryStats.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 border-t border-white/[0.05] pt-2 text-[11px]">
                    {secondaryStats.map((st) => (
                      <span
                        key={st.name}
                        title={
                          st.base && st.bonus && !isZeroStatValue(st.bonus)
                            ? `${st.name}: ${st.total} (${st.base} + ${st.bonus})`
                            : `${st.name}: ${st.total}`
                        }
                        className="inline-flex items-baseline gap-1.5"
                      >
                        <span className="text-[var(--text-subtle)]">
                          {shortenZzzStatName(st.name, true)}
                        </span>
                        <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                          {formatStatDisplay(st.total)}
                        </span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Band B — 2-Column Hairline Split: W-Engine & Disc Sets | Borderless Core & Skills */}
            {(hasWeapon || hasSetBonuses || hasCoreOrSkills) && (
              <div className="relative z-10 grid grid-cols-1 sm:grid-cols-12 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06]">
                {(hasWeapon || hasSetBonuses) && (
                  <div
                    className={cn(
                      "px-5 py-3 flex items-center gap-3 min-w-0",
                      hasCoreOrSkills ? "sm:col-span-6" : "sm:col-span-12"
                    )}
                  >
                    {studioAgent.weapon && (
                      <SafeIcon
                        src={studioAgent.weapon.icon_url}
                        alt={studioAgent.weapon.name}
                        fit="contain"
                        className="h-11 w-11 shrink-0 rounded-lg bg-white/[0.03] p-0.5"
                      />
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      {studioAgent.weapon && (
                        <>
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span
                              className="text-[13px] font-semibold text-[var(--text-primary)] truncate"
                              title={studioAgent.weapon.name}
                            >
                              {studioAgent.weapon.name}
                            </span>
                            <span className="tabular-nums-ui text-[11px] font-medium text-[var(--zzz-accent)] shrink-0">
                              Lv. {studioAgent.weapon.level} · U
                              {studioAgent.weapon.refinement}
                            </span>
                          </div>
                          {(studioAgent.weapon.main_stat ||
                            studioAgent.weapon.sub_stat) && (
                            <div className="tabular-nums-ui flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                              {studioAgent.weapon.main_stat && (
                                <span className="inline-flex items-baseline gap-1">
                                  <span className="text-[var(--text-subtle)]">
                                    {shortenZzzStatName(
                                      studioAgent.weapon.main_stat.name,
                                      true
                                    )}
                                  </span>
                                  <span className="font-medium text-[var(--text-secondary)]">
                                    {studioAgent.weapon.main_stat.value}
                                  </span>
                                </span>
                              )}
                              {studioAgent.weapon.sub_stat && (
                                <span className="inline-flex items-baseline gap-1">
                                  <span className="text-[var(--text-subtle)]">
                                    {shortenZzzStatName(
                                      studioAgent.weapon.sub_stat.name,
                                      true
                                    )}
                                  </span>
                                  <span className="font-medium text-[var(--text-secondary)]">
                                    {studioAgent.weapon.sub_stat.value}
                                  </span>
                                </span>
                              )}
                            </div>
                          )}
                        </>
                      )}
                      {hasSetBonuses && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px]">
                          {studioSetBonuses.map((sb) => (
                            <span
                              key={sb.name}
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
                                  color:
                                    sb.count >= 4
                                      ? studioPalette.cssVar
                                      : "var(--text-secondary)",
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

                {hasCoreOrSkills && (
                  <div
                    className={cn(
                      "px-5 py-3 flex flex-col justify-center gap-2 min-w-0",
                      hasWeapon || hasSetBonuses
                        ? "sm:col-span-6"
                        : "sm:col-span-12"
                    )}
                  >
                    {/* Borderless Sleek Core Skill A–F Rail */}
                    {coreSkill && (
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-[var(--text-subtle)] font-medium">
                          Core Skill
                        </span>
                        <div
                          className="inline-flex items-center gap-1.5 font-display"
                          aria-label={`Core Skill Rank ${coreSkill.display_level}`}
                        >
                          {CORE_LETTERS.map((letter, idx) => {
                            const unlocked = idx < coreSkill.level;
                            const isCap = idx === coreSkill.level - 1;
                            const capColor =
                              coreSkill.level >= 6
                                ? LUMINOUS_GOLD
                                : "var(--zzz-accent)";
                            return (
                              <span
                                key={letter}
                                className={cn(
                                  "text-[12px] leading-none transition-colors",
                                  isCap
                                    ? "font-bold"
                                    : unlocked
                                    ? "font-semibold text-[var(--text-secondary)]"
                                    : "font-medium text-[var(--text-subtle)]/35"
                                )}
                                style={
                                  isCap ? { color: capColor } : undefined
                                }
                              >
                                {letter}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Borderless Combat Skills Rail (zero middots, zero nested boxes) */}
                    {orderedSkills.length > 0 && (
                      <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1 text-[11.5px]">
                        {orderedSkills.map((sk) => {
                          const isMaxed = sk.level >= 12;
                          const isHigh = sk.level >= 11 && !isMaxed;
                          return (
                            <span
                              key={sk.kind}
                              title={`${sk.kind}${
                                sk.name && sk.name !== sk.kind
                                  ? ` · ${sk.name}`
                                  : ""
                              } (Lv. ${sk.level})`}
                              className="inline-flex items-baseline gap-1 whitespace-nowrap"
                            >
                              <span className="text-[var(--text-subtle)]">
                                {sk.kind}
                              </span>
                              <span
                                className={cn(
                                  "font-display tabular-nums-ui text-[14px] font-semibold leading-none",
                                  !isMaxed &&
                                    !isHigh &&
                                    "text-[var(--text-primary)]"
                                )}
                                style={
                                  isMaxed
                                    ? { color: LUMINOUS_GOLD }
                                    : isHigh
                                    ? { color: "var(--zzz-accent)" }
                                    : undefined
                                }
                              >
                                {sk.level}
                              </span>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            </motion.div>
          </div>

          {/* Bottom Full-Width Band C — 3×2 Hairline Drive Disc Board ([1]–[6]) + Whisper Mindscape Cinema Rail */}
          <motion.div
            key={`zzz-studio-discs-${studioAgent.id}`}
            initial={
              enableAnimations ? { opacity: 0, y: 6 } : false
            }
            animate={{ opacity: 1, y: 0 }}
            transition={
              enableAnimations
                ? { duration: 0.2, ease: gentleEase }
                : instantTransition
            }
            className={cn(
              "relative z-10 flex flex-col bg-black/15",
              showDitherTextures && "surface-dot-grid"
            )}
          >
              <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2 border-b border-white/[0.06]">
                <div className="flex items-center gap-1.5">
                  <Disc3
                    aria-hidden="true"
                    className="h-3.5 w-3.5 text-[var(--zzz-accent)]"
                  />
                  <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    Drive Discs
                  </span>
                  <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                    ({studioAgent.gear.length}/6)
                  </span>
                </div>

                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11.5px]">
                  {anomalyFocus && totalDiscSubstatAp > 0 && (
                    <span
                      className="tabular-nums-ui font-semibold"
                      style={{
                        color:
                          totalDiscSubstatAp >= 126
                            ? LUMINOUS_GOLD
                            : totalDiscSubstatAp >= 90
                            ? "var(--tone-warning)"
                            : "var(--tone-success)",
                      }}
                      title="Total Anomaly Proficiency from Drive Disc substats"
                    >
                      +{totalDiscSubstatAp} disc AP
                    </span>
                  )}

                  {anomalyFocus &&
                    totalDiscSubstatAp > 0 &&
                    (studioCv.totalSubstatCv > 0 ||
                      studioCv.totalMainStatCv > 0) && (
                      <span
                        aria-hidden="true"
                        className="text-[var(--text-subtle)]/65"
                      >
                        ·
                      </span>
                    )}

                  {(studioCv.totalSubstatCv > 0 ||
                    studioCv.totalMainStatCv > 0) && (
                    <span
                      className="tabular-nums-ui inline-flex items-baseline gap-1.5 font-semibold"
                      style={{ color: totalCvColor }}
                      title={`Drive Disc substat Crit Value (2×CR + CD)${
                        studioCv.totalMainStatCv > 0
                          ? ` · +${studioCv.totalMainStatCv} from slot [4] main stat`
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
              </div>

              {studioDetailError && studioAgent.gear.length === 0 ? (
                <div className="px-5 py-6 text-[12px] text-[var(--text-muted)]">
                  Drive Disc data could not be loaded right now.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 flex-1">
                  {[1, 2, 3, 4, 5, 6].map((slotNum) => {
                    const disc = studioAgent.gear.find(
                      (g) => g.slot === slotNum
                    );
                    const pCv = studioCv.bySlot[slotNum];
                    const discCv = pCv?.substatCv ?? 0;
                    const discAp = disc ? computeZzzDiscSubstatAp(disc) : 0;

                    if (!disc) {
                      return (
                        <div
                          key={slotNum}
                          className={cn(
                            "px-4 py-2.5 flex items-center justify-between border-b border-white/[0.05] sm:odd:border-r lg:odd:border-r-0 lg:[&:not(:nth-child(3n))]:border-r last:border-b-0 opacity-50",
                            slotNum >= 4 && "lg:border-b-0",
                            slotNum >= 5 && "sm:border-b-0"
                          )}
                        >
                          <span className="tabular-nums-ui text-[11px] font-semibold text-[var(--text-subtle)]">
                            [{slotNum}]
                          </span>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            Empty slot
                          </span>
                        </div>
                      );
                    }

                    const showApCue =
                      (anomalyFocus && discAp > 0) ||
                      (!anomalyFocus && discCv <= 0 && discAp >= 18);
                    const qualityLabel = showApCue
                      ? `${discAp} AP`
                      : discCv > 0
                      ? `${discCv.toFixed(1)} CV`
                      : null;
                    const qualityColor = showApCue
                      ? getZzzDiscApColor(discAp)
                      : getZzzDiscCvColor(discCv);
                    const isGodTier = showApCue ? discAp >= 36 : discCv >= 32;
                    const qualityTooltip = showApCue
                      ? `Disc substat Anomaly Proficiency (+${discAp} AP${
                          discCv > 0 ? ` · ${discCv.toFixed(1)} CV` : ""
                        })`
                      : `Disc substat Crit Value (2×CR + CD = ${discCv.toFixed(
                          1
                        )} CV${discAp > 0 ? ` · +${discAp} AP` : ""})`;

                    return (
                      <div
                        key={slotNum}
                        style={
                          isGodTier
                            ? {
                                backgroundImage:
                                  "radial-gradient(150px 80px at 96% 4%, rgba(239, 210, 141, 0.07), transparent 72%)",
                              }
                            : undefined
                        }
                        className={cn(
                          "px-4 py-2.5 space-y-1.5 border-b border-white/[0.05] sm:odd:border-r lg:odd:border-r-0 lg:[&:not(:nth-child(3n))]:border-r last:border-b-0",
                          slotNum >= 4 && "lg:border-b-0",
                          slotNum >= 5 && "sm:border-b-0"
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="tabular-nums-ui shrink-0 text-[10.5px] font-semibold text-[var(--text-subtle)]">
                              [{slotNum}]
                            </span>
                            <div className="h-[26px] w-[26px] shrink-0 overflow-hidden rounded-full bg-white/[0.03] ring-1 ring-white/[0.08]">
                              <SafeIcon
                                src={disc.icon_url}
                                alt={disc.set_name || disc.name}
                                className="h-full w-full rounded-full"
                              />
                            </div>
                            <div className="min-w-0">
                              <div
                                title={disc.set_name || disc.name}
                                className="text-[11px] font-medium leading-tight text-[var(--text-primary)] truncate"
                              >
                                {disc.set_name || disc.name}
                              </div>
                              {disc.main_stat && (
                                <div
                                  title={`${disc.main_stat.name} ${disc.main_stat.value}`}
                                  className="tabular-nums-ui mt-0.5 flex items-baseline gap-1.5 text-[11px] leading-tight"
                                >
                                  <span className="text-[var(--text-muted)] truncate">
                                    {shortenZzzStatName(
                                      disc.main_stat.name,
                                      true,
                                      disc.main_stat.value
                                    )}
                                  </span>
                                  <span
                                    className="shrink-0 font-semibold"
                                    style={{ color: studioPalette.cssVar }}
                                  >
                                    {disc.main_stat.value}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-col items-end gap-0.5 shrink-0">
                            <span className="tabular-nums-ui text-[10px] font-medium text-[var(--text-subtle)]">
                              Lv. {disc.level}
                            </span>
                            {qualityLabel && (
                              <span
                                className="tabular-nums-ui text-[10.5px] font-semibold leading-none"
                                style={{ color: qualityColor }}
                                title={qualityTooltip}
                              >
                                {qualityLabel}
                              </span>
                            )}
                          </div>
                        </div>

                        {disc.sub_stats.length > 0 && (
                          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 pt-0.5 text-[11px]">
                            {disc.sub_stats.slice(0, 4).map((sub, si) => {
                              const heat = classifyZzzSubstatHeat(
                                sub,
                                studioAgent.role,
                                anomalyFocus
                              );
                              const shortLabel = shortenZzzStatName(
                                sub.name,
                                true,
                                sub.value
                              );
                              const rolls = sub.rolls ?? 0;
                              const isHighRoll = rolls >= 3;
                              const valueColor =
                                heat === "hero"
                                  ? isHighRoll
                                    ? LUMINOUS_GOLD
                                    : anomalyFocus
                                    ? "var(--tone-success)"
                                    : "var(--tone-warning)"
                                  : undefined;
                              const rollColor =
                                heat === "hero"
                                  ? isHighRoll
                                    ? LUMINOUS_GOLD
                                    : "var(--zzz-accent)"
                                  : heat === "effective" && rolls >= 2
                                  ? "var(--tone-success)"
                                  : undefined;

                              return (
                                <div
                                  key={`${sub.name}-${si}`}
                                  title={
                                    rolls > 0
                                      ? `${sub.name} ${sub.value} (+${rolls} upgrade${
                                          rolls === 1 ? "" : "s"
                                        })`
                                      : `${sub.name} ${sub.value}`
                                  }
                                  className="flex items-baseline justify-between gap-1 min-w-0"
                                >
                                  <span
                                    className={cn(
                                      "truncate",
                                      heat === "hero"
                                        ? "font-medium text-[var(--text-primary)]"
                                        : heat === "effective"
                                        ? "text-[var(--text-secondary)]"
                                        : "text-[var(--text-subtle)]"
                                    )}
                                  >
                                    {shortLabel}
                                  </span>
                                  <span className="tabular-nums-ui inline-flex items-baseline gap-1 shrink-0">
                                    {rolls > 0 && heat !== "dead" && (
                                      <span
                                        className={cn(
                                          "text-[9.5px] font-semibold leading-none",
                                          !rollColor &&
                                            "text-[var(--text-muted)]/75"
                                        )}
                                        style={
                                          rollColor
                                            ? { color: rollColor }
                                            : undefined
                                        }
                                      >
                                        +{rolls}
                                      </span>
                                    )}
                                    <span
                                      className={cn(
                                        heat === "hero"
                                          ? "font-semibold"
                                          : heat === "effective"
                                          ? "font-medium text-[var(--text-primary)]"
                                          : heat === "dead"
                                          ? "text-[var(--text-subtle)]"
                                          : "text-[var(--text-secondary)]"
                                      )}
                                      style={
                                        valueColor
                                          ? { color: valueColor }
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
              )}

              {/* Whisper-Quiet Borderless Mindscape Cinema Rail (M1–M6) */}
              <div className="flex flex-wrap items-center justify-between gap-x-3.5 gap-y-1 border-t border-white/[0.06] px-5 py-2 text-[10.5px]">
                <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 min-w-0">
                  <span className="text-[var(--text-subtle)] font-medium shrink-0">
                    Mindscape Cinema
                  </span>
                  {studioAgent.ranks.length > 0
                    ? studioAgent.ranks.map((rn) => (
                        <span
                          key={rn.pos}
                          title={
                            rn.desc
                              ? `M${rn.pos} · ${rn.name}\n\n${rn.desc}`
                              : `M${rn.pos} · ${rn.name}`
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
                            M{rn.pos}
                          </span>
                          <span className="truncate">{rn.name}</span>
                        </span>
                      ))
                    : [1, 2, 3, 4, 5, 6].map((pos) => {
                        const unlocked = pos <= studioAgent.rank;
                        return (
                          <span
                            key={pos}
                            className={cn(
                              "tabular-nums-ui font-semibold",
                              !unlocked && "text-[var(--text-subtle)]"
                            )}
                            style={
                              unlocked
                                ? { color: studioPalette.cssVar }
                                : undefined
                            }
                          >
                            M{pos}
                          </span>
                        );
                      })}
                </div>
                <span
                  className="tabular-nums-ui font-semibold shrink-0"
                  style={{
                    color:
                      studioAgent.rank > 0
                        ? studioPalette.cssVar
                        : "var(--text-subtle)",
                  }}
                >
                  M{studioAgent.rank}/6
                </span>
              </div>
          </motion.div>
        </div>
      </section>
    );
  };

  return (
    <div className="mt-2 space-y-4">
      {/* 1. Compact Single-Row Framed Namecard Header */}
      <header className="surface-card-lifted relative overflow-hidden rounded-2xl border-white/[0.07] px-5 py-3.5">
        {/* Soft left atmospheric ZZZ tint + whisper left-edge dither */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(380px 140px at 14% 50%, color-mix(in srgb, var(--zzz-accent) 12%, transparent), transparent 74%)",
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
              `zzz-hdr:${profile.player.uid || profile.player.nickname}`
            ),
          }}
        />

        {/* Vivid ZZZ Namecard flush to right/top/bottom inside border (zero 1px sliver at 125% DPI) */}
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

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-x-5 gap-y-2.5">
          {/* Left Proxy Identity */}
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <PortraitFrame
              src={profile.player.avatar_url}
              alt={profile.player.nickname}
              fallbackText={profile.player.nickname}
              variant="avatar"
              shape="circle"
              isCroppedFace
              accentColor="var(--zzz-accent)"
              className="h-[52px] w-[52px] shrink-0 rounded-full border-0 ring-1 ring-white/[0.12]"
            />

            <div className="min-w-0 flex-1 [text-shadow:0_1px_8px_rgba(12,11,14,0.92)]">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <h1 className="font-display text-[24px] font-semibold tracking-[-0.02em] leading-tight text-[var(--text-primary)] truncate">
                  {profile.player.nickname}
                </h1>
              </div>

              {/* Clean dot-separated Inter-Knot metadata rail */}
              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-[var(--text-muted)]">
                <span className="tabular-nums-ui font-medium text-[var(--zzz-accent)]">
                  IK Lv. {profile.player.level}
                </span>
                {profile.player.world_level_name && (
                  <>
                    <span
                      aria-hidden="true"
                      className="text-[var(--text-subtle)]/65"
                    >
                      ·
                    </span>
                    <span className="text-[var(--text-secondary)]">
                      {profile.player.world_level_name}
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
                      copyLabel="ZZZ UID"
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
                          `https://enka.network/zzz/${profile.player.uid}/`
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

          {/* Right Compact Single-Row Inline Metrics */}
          {headerMetrics.length > 0 && (
            <div className="flex items-center divide-x divide-white/[0.1] shrink-0 [text-shadow:0_1px_8px_rgba(12,11,14,0.9)]">
              {headerMetrics.map((m) => (
                <div
                  key={m.label}
                  className="px-2.5 first:pl-0 last:pr-0 text-left"
                >
                  <div className="text-[10.5px] font-medium leading-none text-[var(--text-primary)]/80 whitespace-nowrap">
                    {m.label}
                  </div>
                  <div className="mt-1 font-display tabular-nums-ui text-[16.5px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)] whitespace-nowrap">
                    <DossierMetricValue value={m.value} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </header>

      {/* Full-Bleed Agent Build Studio OR Tabbed Profile Body */}
      <AnimatePresence mode="wait" initial={false}>
        {studioAgent ? (
          <motion.div
            key="zzz-build-studio"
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
            {renderAgentBuildStudio()}
          </motion.div>
        ) : (
          <motion.div
            key="zzz-tabbed-body"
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
            {/* 2. Gliding Underline Profile Tabs */}
            {tabOptions.length > 1 && (
              <ProfileTabs
                accentColor="var(--zzz-accent)"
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
              {/* 3. SUMMARY TAB — Full-Width Live Agent Spotlight + Endgame + Ledger & Investment */}
              {effectiveTab === "overview" && (
                <div className="space-y-5">
                  {/* BAND 1 — Full-Width Live Agent Showcase Spotlight */}
                  {spotlightAgent ? (
                    <div>
                      <section
                        aria-label="Live agent showcase spotlight"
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
                                key={spotlightAgent.id}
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
                                    spotlightAgent.portrait_url ||
                                    spotlightAgent.icon_url
                                  }
                                  fallbackSrc={spotlightAgent.icon_url}
                                  alt={spotlightAgent.name}
                                  variant="bust"
                                  focalPosition={getZzzPortraitFocal(
                                    spotlightAgent.id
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
                            key={`zzz-spotlight-sheet-${spotlightAgent.id}`}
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
                            <ProfileDitherOverlay
                              className="right-0 top-0 h-32 w-56 max-w-[52%] opacity-[0.24]"
                              style={{
                                maskImage: CORNER_DITHER_TR_MASK,
                                WebkitMaskImage: CORNER_DITHER_TR_MASK,
                                backgroundPosition: hashProfileDitherOffset(
                                  `zzz-spot:${spotlightAgent.id}`
                                ),
                              }}
                            />

                            {/* Header: Name + Subtle Right-Aligned Faction + Attribute/Specialty/Rank/Lv/Mindscape */}
                            <div className="relative z-10 space-y-1.5">
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em] leading-tight text-[var(--text-primary)] truncate">
                                  {spotlightAgent.name}
                                </h2>
                                {spotlightAgent.faction && (
                                  <span
                                    title={spotlightAgent.faction}
                                    className="shrink-0 max-w-[260px] truncate text-[11px] font-medium text-[var(--text-subtle)]"
                                  >
                                    {spotlightAgent.faction}
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--text-muted)]">
                                <span className="inline-flex items-center gap-1">
                                  <ZzzAttributeIcon
                                    attribute={spotlightAttrLabel}
                                    className="h-3.5 w-3.5 shrink-0"
                                    style={{ color: spotlightPalette.cssVar }}
                                  />
                                  <span
                                    className="font-medium"
                                    style={{ color: spotlightPalette.cssVar }}
                                  >
                                    {spotlightAttrLabel}
                                  </span>
                                </span>
                                {spotlightAgent.role && (
                                  <>
                                    <span
                                      aria-hidden="true"
                                      className="text-[var(--text-subtle)]/65"
                                    >
                                      ·
                                    </span>
                                    <span className="text-[var(--text-secondary)]">
                                      {spotlightAgent.role}
                                    </span>
                                  </>
                                )}
                                <span
                                  aria-hidden="true"
                                  className="text-[var(--text-subtle)]/65"
                                >
                                  ·
                                </span>
                                <span
                                  className="font-semibold"
                                  style={{
                                    color: isZzzSRank(spotlightAgent)
                                      ? S_RANK_GOLD
                                      : "var(--text-muted)",
                                  }}
                                >
                                  {isZzzSRank(spotlightAgent)
                                    ? "S-Rank"
                                    : "A-Rank"}
                                </span>
                                <span
                                  aria-hidden="true"
                                  className="text-[var(--text-subtle)]/65"
                                >
                                  ·
                                </span>
                                <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                                  Lv. {spotlightAgent.level}
                                </span>
                                <span
                                  aria-hidden="true"
                                  className="text-[var(--text-subtle)]/65"
                                >
                                  ·
                                </span>
                                <ProgressionPips
                                  count={spotlightAgent.rank}
                                  max={6}
                                  shape="film"
                                  color={spotlightPalette.cssVar}
                                  label={`M${spotlightAgent.rank}`}
                                  compact
                                />
                              </div>
                            </div>

                            {/* 4 Headline Combat Stats + Borderless Crit Ratio / CV (or Anomaly Focus) */}
                            {spotlightPrimaryStats.length > 0 ? (
                              <div className="relative z-10 space-y-2">
                                {(spotlightCrit ||
                                  spotlightCv.totalSubstatCv > 0 ||
                                  (spotlightAnomalyFocus &&
                                    spotlightDiscAp > 0)) && (
                                  <div
                                    className="tabular-nums-ui flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-[11.5px]"
                                    title={spotlightCrit?.tooltip}
                                  >
                                    {spotlightAnomalyFocus ? (
                                      <>
                                        <span className="text-[var(--text-subtle)]">
                                          Anomaly Focus
                                        </span>
                                        {spotlightDiscAp > 0 && (
                                          <span
                                            className="font-semibold"
                                            style={{
                                              color:
                                                spotlightDiscAp >= 126
                                                  ? LUMINOUS_GOLD
                                                  : spotlightDiscAp >= 90
                                                  ? "var(--tone-warning)"
                                                  : "var(--tone-success)",
                                            }}
                                          >
                                            +{spotlightDiscAp} disc AP
                                          </span>
                                        )}
                                        {spotlightCv.totalSubstatCv > 0 && (
                                          <span
                                            className="font-semibold"
                                            style={{
                                              color:
                                                spotlightCv.totalSubstatCv >=
                                                145
                                                  ? LUMINOUS_GOLD
                                                  : cvTierColor(
                                                      spotlightCv.tier
                                                    ),
                                            }}
                                          >
                                            ·{" "}
                                            {spotlightCv.totalSubstatCv.toFixed(
                                              1
                                            )}{" "}
                                            CV
                                          </span>
                                        )}
                                      </>
                                    ) : (
                                      <>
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
                                            {spotlightCrit.cue && (
                                              <span
                                                className={cn(
                                                  "text-[11px]",
                                                  spotlightCrit.balanced
                                                    ? "text-[var(--tone-success)]/85"
                                                    : "text-[var(--text-muted)]"
                                                )}
                                              >
                                                · {spotlightCrit.cue}
                                              </span>
                                            )}
                                          </>
                                        )}
                                        {spotlightCv.totalSubstatCv > 0 && (
                                          <span
                                            className="font-semibold"
                                            style={{
                                              color:
                                                spotlightCv.totalSubstatCv >=
                                                145
                                                  ? LUMINOUS_GOLD
                                                  : cvTierColor(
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
                                      </>
                                    )}
                                  </div>
                                )}

                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-3 sm:divide-x sm:divide-white/[0.06] pt-0.5">
                                  {spotlightPrimaryStats.map((st, idx) => {
                                    const hl = getZzzKpiHighlight(
                                      st.name,
                                      spotlightAgent.role,
                                      spotlightAnomalyFocus,
                                      spotlightPalette.cssVar
                                    );
                                    const label = shortenZzzStatName(
                                      st.name,
                                      false
                                    );
                                    return (
                                      <div
                                        key={st.name}
                                        title={
                                          st.base &&
                                          st.bonus &&
                                          !isZeroStatValue(st.bonus)
                                            ? `${st.name}: ${st.total} (${st.base} + ${st.bonus})`
                                            : `${st.name}: ${st.total}`
                                        }
                                        className={cn(
                                          "min-w-0",
                                          idx > 0 && "sm:pl-4",
                                          idx <
                                            spotlightPrimaryStats.length - 1 &&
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
                                              hl
                                                ? { color: hl.color }
                                                : undefined
                                            }
                                          >
                                            <DossierMetricValue
                                              value={st.total}
                                            />
                                          </span>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            ) : loadingDetailId === spotlightAgent.id ? (
                              <div className="relative z-10 flex items-center gap-2 py-2 text-[12px] text-[var(--text-muted)]">
                                <PixelLoader variant="verifying" size={13} />
                                <span>Loading agent combat profile…</span>
                              </div>
                            ) : null}

                            {/* Compact W-Engine + Drive Disc Sets + Core & Skills Row */}
                            {(spotlightAgent.weapon ||
                              spotlightSets.length > 0 ||
                              spotlightCoreSkill ||
                              spotlightCombatSkills.length > 0) && (
                              <div className="relative z-10 border-t border-white/[0.06] pt-3 space-y-2">
                                {(spotlightAgent.weapon ||
                                  spotlightSets.length > 0) && (
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    {spotlightAgent.weapon && (
                                      <SafeIcon
                                        src={spotlightAgent.weapon.icon_url}
                                        alt={spotlightAgent.weapon.name}
                                        fit="contain"
                                        className="h-9 w-9 shrink-0 rounded-lg bg-white/[0.03] p-0.5"
                                      />
                                    )}
                                    <div className="min-w-0 flex-1 space-y-0.5">
                                      {spotlightAgent.weapon && (
                                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                          <span
                                            className="text-[12.5px] font-medium text-[var(--text-primary)] truncate"
                                            title={spotlightAgent.weapon.name}
                                          >
                                            {spotlightAgent.weapon.name}
                                          </span>
                                          <span className="tabular-nums-ui shrink-0 text-[11px] font-medium text-[var(--zzz-accent)]">
                                            Lv. {spotlightAgent.weapon.level} ·
                                            U{spotlightAgent.weapon.refinement}
                                          </span>
                                        </div>
                                      )}
                                      {spotlightSets.length > 0 && (
                                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px]">
                                          {spotlightSets.map((sb) => (
                                            <span
                                              key={sb.name}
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
                                                  color:
                                                    sb.count >= 4
                                                      ? spotlightPalette.cssVar
                                                      : "var(--text-secondary)",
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

                                {(spotlightCoreSkill ||
                                  spotlightCombatSkills.length > 0) && (
                                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11.5px]">
                                    {spotlightCoreSkill && (
                                      <span
                                        className="tabular-nums-ui font-semibold"
                                        style={{
                                          color:
                                            spotlightCoreSkill.level >= 6
                                              ? LUMINOUS_GOLD
                                              : "var(--zzz-accent)",
                                        }}
                                      >
                                        Core {spotlightCoreSkill.display_level}
                                      </span>
                                    )}
                                    {spotlightCoreSkill &&
                                      spotlightCombatSkills.length > 0 && (
                                        <span
                                          aria-hidden="true"
                                          className="text-[var(--text-subtle)]/55"
                                        >
                                          ·
                                        </span>
                                      )}
                                    {spotlightCombatSkills.length > 0 && (
                                      <span className="tabular-nums-ui inline-flex flex-wrap items-baseline gap-1">
                                        {spotlightCombatSkills.map(
                                          (sk, idx) => (
                                            <span
                                              key={sk.kind}
                                              title={`${sk.kind}${
                                                sk.name && sk.name !== sk.kind
                                                  ? ` · ${sk.name}`
                                                  : ""
                                              } (Lv. ${sk.level})`}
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
                                                  sk.level < 11 &&
                                                    "text-[var(--text-primary)]"
                                                )}
                                                style={
                                                  sk.level >= 12
                                                    ? { color: LUMINOUS_GOLD }
                                                    : sk.level >= 11
                                                    ? {
                                                        color:
                                                          "var(--zzz-accent)",
                                                      }
                                                    : undefined
                                                }
                                              >
                                                {sk.level}
                                              </span>
                                            </span>
                                          )
                                        )}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Action Footer */}
                            <div className="relative z-10 border-t border-white/[0.06] pt-3 flex flex-wrap items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  openStudio(spotlightAgent.id, "overview")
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

                      {/* Spacious Showcase Selector (Pure Hollow Glowing Frame, Zero Smearing) */}
                      {overviewShowcaseAgents.length > 1 && (
                        <div
                          role="listbox"
                          aria-label="Showcase agents"
                          className={cn(
                            "mt-3 grid grid-cols-2 gap-2.5",
                            overviewShowcaseAgents.length === 6
                              ? "sm:grid-cols-3"
                              : "sm:grid-cols-4"
                          )}
                        >
                          {overviewShowcaseAgents.map((ag) => {
                            const attrLabel = resolveZzzAgentAttribute(ag);
                            const pal = getZzzAttributePalette(attrLabel);
                            const isActive = ag.id === spotlightAgent.id;
                            const isSRank = isZzzSRank(ag);
                            const powerCue =
                              agentBuildCueMap.get(ag.id) ?? null;

                            return (
                              <motion.button
                                key={ag.id}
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
                                title={`${ag.name} · Lv. ${ag.level} · M${
                                  ag.rank
                                }${powerCue ? ` · ${powerCue.label}` : ""}`}
                                onClick={() => selectSpotlight(ag.id)}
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
                                    layoutId="zzz-spotlight-active-frame"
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
                                    src={ag.icon_url || ag.portrait_url}
                                    fallbackSrc={ag.portrait_url}
                                    alt={ag.name}
                                    variant="avatar"
                                    isCroppedFace
                                    accentColor={pal.cssVar}
                                    className="h-full w-full rounded-lg border-0 transition-transform duration-200 group-hover:scale-[1.05]"
                                  />
                                </div>

                                <div className="relative z-10 min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="truncate text-[12.5px] font-medium leading-tight text-[var(--text-primary)]">
                                      {ag.name}
                                    </span>
                                    <span
                                      className="font-display shrink-0 text-[10px] font-bold leading-none"
                                      style={{
                                        color: isSRank
                                          ? S_RANK_GOLD
                                          : "var(--text-subtle)",
                                      }}
                                    >
                                      {isSRank ? "S" : "A"}
                                    </span>
                                  </div>
                                  <div className="mt-1 flex items-baseline gap-1.5 tabular-nums-ui whitespace-nowrap text-[11px] leading-none">
                                    <span
                                      className="font-semibold"
                                      style={{ color: pal.cssVar }}
                                    >
                                      M{ag.rank}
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
                                        color: powerCue
                                          ? powerCue.color
                                          : "var(--text-subtle)",
                                      }}
                                    >
                                      {powerCue
                                        ? powerCue.shortLabel
                                        : `Lv. ${ag.level}`}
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
                      No showcase agents available for this account.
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
                                    backgroundPosition:
                                      hashProfileDitherOffset(
                                        `zzz-eg:${item.id}:${item.name}`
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
                            ? `${activeCycle.name} — ${
                                activeCycle.progress_label
                              }${
                                activeCycle.total_score
                                  ? ` (${activeCycle.total_score.toLocaleString()} pts)`
                                  : ""
                              }`
                            : ""
                        }
                        accentColor={
                          activeCycle?.cleared
                            ? "var(--tone-success)"
                            : activeCycle?.id === "deadly_assault"
                            ? "var(--zzz-fire)"
                            : "var(--zzz-accent)"
                        }
                        onClose={() => setExpandedCycleId(null)}
                      >
                        {activeCycle &&
                          (() => {
                            const isBossGauntlet =
                              activeCycle.id === "deadly_assault" ||
                              (activeCycle.stages.length === 3 &&
                                activeCycle.stages.every(
                                  (st) => st.sides.length <= 1
                                ));

                            if (isBossGauntlet) {
                              return (
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3.5 bg-[var(--bg-recessed)]">
                                  {activeCycle.stages.map((st, idx) => {
                                    const isThreeStar =
                                      /^3\s*\/\s*3/.test(st.rating) ||
                                      st.rating.includes("3★") ||
                                      st.rating.includes("★★★");
                                    const stageAccent = isThreeStar
                                      ? "var(--tone-success)"
                                      : "var(--zzz-fire)";
                                    const subtitle = getDistinctSubtitle(
                                      st.name,
                                      st.buff_name
                                    );
                                    return (
                                      <div
                                        key={`${st.name}-${idx}`}
                                        className="flex flex-col rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden"
                                      >
                                        <div className="flex items-start justify-between gap-2.5 p-3.5 pb-3">
                                          <div className="flex items-start gap-2.5 min-w-0">
                                            {st.boss_icon && (
                                              <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[#131215] p-1">
                                                <SafeIcon
                                                  src={st.boss_icon}
                                                  alt={st.name}
                                                  fit="contain"
                                                  className="h-full w-full"
                                                />
                                              </div>
                                            )}
                                            <div className="min-w-0">
                                              <div className="line-clamp-2 text-[13px] font-medium leading-snug text-[var(--text-primary)]">
                                                {st.name}
                                              </div>
                                              {subtitle && (
                                                <div className="mt-0.5 truncate text-[10.5px] text-[var(--text-muted)]">
                                                  {subtitle}
                                                </div>
                                              )}
                                            </div>
                                          </div>
                                          <div className="shrink-0 text-right">
                                            <div
                                              className="tabular-nums-ui text-[12px] font-semibold"
                                              style={{ color: stageAccent }}
                                            >
                                              {st.rating}
                                            </div>
                                            {st.score !== null &&
                                              st.score > 0 && (
                                                <div className="tabular-nums-ui mt-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                                                  {st.score.toLocaleString()}
                                                </div>
                                              )}
                                          </div>
                                        </div>

                                        {st.sides.length > 0 && (
                                          <div className="mt-auto space-y-2 border-t border-[var(--border-subtle)] bg-[var(--bg-recessed)]/45 p-3">
                                            {st.sides.map((side, si) => (
                                              <EndgameSquadStrip
                                                key={`${side.label}-${si}`}
                                                members={mapZzzSquadMembers(
                                                  side.avatars
                                                )}
                                                companion={
                                                  side.buddy_icon
                                                    ? {
                                                        iconUrl:
                                                          side.buddy_icon,
                                                        label: "Bangboo",
                                                      }
                                                    : null
                                                }
                                                layout="row"
                                                compact
                                              />
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              );
                            }

                            return (
                              <div className="divide-y divide-[var(--border-hairline)] bg-[var(--bg-recessed)]">
                                {activeCycle.stages.map((st, idx) => {
                                  const subtitle = getDistinctSubtitle(
                                    st.name,
                                    st.buff_name
                                  );
                                  const isSRankStage = /\bS\b/i.test(st.rating);
                                  return (
                                    <div
                                      key={`${st.name}-${idx}`}
                                      className="bg-[var(--bg-surface)]"
                                    >
                                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-2.5">
                                        <div className="flex items-center gap-2.5 min-w-0">
                                          {st.boss_icon && (
                                            <div className="h-8 w-8 shrink-0 overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[#131215] p-0.5">
                                              <SafeIcon
                                                src={st.boss_icon}
                                                alt={st.name}
                                                fit="contain"
                                                className="h-full w-full"
                                              />
                                            </div>
                                          )}
                                          <div className="min-w-0">
                                            <div className="flex items-center gap-2">
                                              <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                                                {st.name}
                                              </span>
                                              {st.rounds_or_time && (
                                                <span className="tabular-nums-ui text-[10.5px] text-[var(--text-muted)]">
                                                  {st.rounds_or_time}
                                                </span>
                                              )}
                                            </div>
                                            {subtitle && (
                                              <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                                                {subtitle}
                                              </div>
                                            )}
                                          </div>
                                        </div>
                                        <div className="flex items-baseline gap-2.5 shrink-0">
                                          {st.score !== null &&
                                            st.score > 0 && (
                                              <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                                                {st.score.toLocaleString()}
                                              </span>
                                            )}
                                          <span
                                            className={cn(
                                              "tabular-nums-ui text-[12px] font-semibold",
                                              isSRankStage
                                                ? "text-[var(--tone-success)]"
                                                : "text-[var(--zzz-physical)]"
                                            )}
                                          >
                                            {st.rating}
                                          </span>
                                        </div>
                                      </div>

                                      {st.sides.length > 0 && (
                                        <div
                                          className={cn(
                                            "grid divide-y divide-[var(--border-subtle)]",
                                            st.sides.length > 1
                                              ? "grid-cols-1 md:grid-cols-2 md:divide-y-0 md:divide-x"
                                              : "grid-cols-1"
                                          )}
                                        >
                                          {st.sides.map((side, si) => (
                                            <div
                                              key={`${side.label}-${si}`}
                                              className="p-3.5 space-y-2"
                                            >
                                              {st.sides.length > 1 && (
                                                <div className="flex items-center justify-between gap-2 text-[10.5px]">
                                                  <span className="font-medium text-[var(--text-muted)]">
                                                    {side.label ||
                                                      `Side ${si + 1}`}
                                                  </span>
                                                  {side.score !== null &&
                                                    side.score > 0 && (
                                                      <span className="tabular-nums-ui text-[var(--text-subtle)]">
                                                        {side.score.toLocaleString()}
                                                      </span>
                                                    )}
                                                </div>
                                              )}
                                              <EndgameSquadStrip
                                                members={mapZzzSquadMembers(
                                                  side.avatars
                                                )}
                                                companion={
                                                  side.buddy_icon
                                                    ? {
                                                        iconUrl:
                                                          side.buddy_icon,
                                                        label: "Bangboo",
                                                      }
                                                    : null
                                                }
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
                            );
                          })()}
                      </EndgameClearDrawer>
                    </section>
                  )}

                  {/* BAND 3 — Monthly Income Ledger + Proxy Investment & Hollow Strip */}
                  {(ledgerData || investmentMicroStats || hasHollowOrBangboo) && (
                    <div
                      className={cn(
                        "grid gap-4",
                        ledgerData &&
                          (investmentMicroStats || hasHollowOrBangboo)
                          ? "grid-cols-1 lg:grid-cols-12"
                          : "grid-cols-1"
                      )}
                    >
                      {ledgerData && profile.ledger && (
                        <DotMatrixIncomeLedger
                          ledger={profile.ledger}
                          accentColor="var(--zzz-accent)"
                          className={
                            investmentMicroStats || hasHollowOrBangboo
                              ? "lg:col-span-7"
                              : ""
                          }
                        />
                      )}

                      {(investmentMicroStats || hasHollowOrBangboo) && (
                        <section
                          aria-label="Proxy investment and Hollow summary"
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
                                `zzz-inv:${profile.player.uid || "zzz"}`
                              ),
                            }}
                          />

                          <div
                            className={cn(
                              "relative z-10 grid divide-white/[0.06] flex-1",
                              ledgerData
                                ? "grid-cols-2 divide-x divide-y"
                                : hasHollowOrBangboo
                                ? "grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x"
                                : "grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x"
                            )}
                          >
                            {investmentMicroStats && (
                              <>
                                <div className="px-4 py-3.5">
                                  <div className="text-[11px] text-[var(--text-subtle)]">
                                    S-Rank Agents
                                  </div>
                                  <div
                                    className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold"
                                    style={{ color: S_RANK_GOLD }}
                                  >
                                    {investmentMicroStats.sRankCount}
                                    <span className="text-[12.5px] font-normal text-[var(--text-subtle)]">
                                      {" "}
                                      / {investmentMicroStats.total}
                                    </span>
                                  </div>
                                </div>

                                <div className="px-4 py-3.5">
                                  <div className="text-[11px] text-[var(--text-subtle)]">
                                    Lv. 60 Maxed
                                  </div>
                                  <div className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold text-[var(--text-primary)]">
                                    {investmentMicroStats.lv60Count}
                                  </div>
                                </div>

                                <div
                                  title={investmentMicroStats.sRankM1PlusTooltip}
                                  className="px-4 py-3.5"
                                >
                                  <div className="text-[11px] text-[var(--text-subtle)]">
                                    M1+ S-Rank · M6
                                  </div>
                                  <div className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold text-[var(--text-primary)]">
                                    {investmentMicroStats.sRankM1PlusCount}
                                    <span className="ml-0.5 text-[11px] font-medium text-[var(--text-subtle)]">
                                      M1+
                                    </span>
                                    <span className="mx-1.5 text-[var(--text-subtle)]/60">
                                      ·
                                    </span>
                                    {investmentMicroStats.m6Count}
                                    <span className="ml-0.5 text-[11px] font-medium text-[var(--text-subtle)]">
                                      M6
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
                                      ? `${investmentMicroStats.avgCv.toFixed(
                                          1
                                        )} CV`
                                      : "—"}
                                  </div>
                                </div>
                              </>
                            )}

                            {hasHollowOrBangboo && !ledgerData && (
                              <button
                                type="button"
                                onClick={() => setActiveTab("hollow")}
                                className="btn-press flex flex-col justify-center px-4 py-3.5 text-left transition-colors hover:bg-white/[0.03]"
                              >
                                <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-subtle)]">
                                  <span className="truncate">
                                    {hollow && bangbooStats.total > 0
                                      ? "Hollow & Bangboo"
                                      : hollow
                                      ? "Hollow Zero"
                                      : "Bangboo"}
                                  </span>
                                  <ArrowUpRight
                                    aria-hidden="true"
                                    className="h-3 w-3 shrink-0"
                                  />
                                </div>
                                <div className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold text-[var(--zzz-accent)] truncate">
                                  {hollow
                                    ? `Lv. ${hollow.license_level}`
                                    : `${bangbooStats.total} owned`}
                                </div>
                              </button>
                            )}
                          </div>

                          {hasHollowOrBangboo && ledgerData && (
                            <button
                              type="button"
                              onClick={() => setActiveTab("hollow")}
                              className="relative z-10 btn-press flex w-full items-center justify-between gap-2 border-t border-white/[0.06] px-4 py-2.5 text-left text-[11.5px] transition-colors hover:bg-white/[0.03]"
                            >
                              <span className="text-[var(--text-muted)]">
                                {hollow && bangbooStats.total > 0
                                  ? "Hollow Zero & Bangboo"
                                  : hollow
                                  ? "Hollow Zero"
                                  : "Bangboo"}
                              </span>
                              <span className="tabular-nums-ui inline-flex items-center gap-1 font-medium text-[var(--text-primary)]">
                                <span>
                                  {hollow && bangbooStats.total > 0
                                    ? `Lv. ${hollow.license_level} · ${bangbooStats.total} Bangboo`
                                    : hollow
                                    ? `License Lv. ${hollow.license_level}`
                                    : `${bangbooStats.total} owned`}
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

              {/* 4. AGENTS TAB — Multi-Select Roster Toolbar + Build Studio Launch */}
              {effectiveTab === "agents" && (
                <section className="space-y-3.5">
                  <RosterToolbar
                    search={rosterSearch}
                    onSearchChange={handleRosterSearchChange}
                    searchPlaceholder="Search agent, specialty, faction, attribute…"
                    sortValue={rosterSort}
                    sortOptions={ZZZ_SORT_OPTIONS}
                    onSortChange={handleRosterSortChange}
                    filterGroups={rosterFilterGroups}
                    totalCount={allAgents.length}
                    filteredCount={filteredRoster.length}
                    itemLabel="agents"
                    hasActiveFilters={hasActiveRosterFilters}
                    onClearAll={clearRosterFilters}
                  />

                  {filteredRoster.length > 0 ? (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
                        {visibleRoster.map((ag) => {
                          const attrLabel = resolveZzzAgentAttribute(ag);
                          const pal = getZzzAttributePalette(attrLabel);
                          const isSRank = isZzzSRank(ag);
                          const buildCue = agentBuildCueMap.get(ag.id) ?? null;
                          return (
                            <button
                              key={ag.id}
                              type="button"
                              title={
                                ag.weapon
                                  ? `${ag.name} · ${ag.weapon.name} U${ag.weapon.refinement}`
                                  : ag.name
                              }
                              onClick={() => openStudio(ag.id, "agents")}
                              style={getInteractiveCardStyle(pal.cssVar, false)}
                              className="surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl border-white/[0.06] text-left"
                            >
                              <div
                                className="relative aspect-[3/3.6] w-full overflow-hidden bg-[#131215]"
                                style={{
                                  background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${pal.bright} 20%, transparent), #131215 76%)`,
                                }}
                              >
                                <PortraitFrame
                                  src={ag.portrait_url || ag.icon_url}
                                  fallbackSrc={ag.icon_url}
                                  alt={ag.name}
                                  variant="bust"
                                  focalPosition={getZzzPortraitFocal(ag.id)}
                                  scrim={false}
                                  accentColor={pal.bright}
                                  hoverScale
                                  className="relative z-10 h-full w-full !bg-transparent"
                                />

                                <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex items-center justify-between gap-1">
                                  <ZzzRankStamp isSRank={isSRank} />
                                  <span className="tabular-nums-ui rounded-[5px] bg-[#131215]/88 px-1.5 py-0.5 text-[10px] font-medium leading-none text-[#ece7df] ring-1 ring-white/10">
                                    Lv. {ag.level}
                                  </span>
                                </div>
                              </div>

                              <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-2.5 py-2 space-y-1">
                                <div className="flex items-center justify-between gap-1.5 min-w-0">
                                  <span
                                    title={ag.name}
                                    className="text-[12px] font-semibold text-[var(--text-primary)] truncate"
                                  >
                                    {ag.short_name || ag.name}
                                  </span>
                                  <span
                                    className={cn(
                                      "tabular-nums-ui shrink-0 text-[10.5px] font-bold leading-none",
                                      ag.rank === 0 &&
                                        "text-[var(--text-muted)]"
                                    )}
                                    style={
                                      ag.rank > 0
                                        ? { color: pal.cssVar }
                                        : undefined
                                    }
                                  >
                                    M{ag.rank}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-1.5 min-w-0">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <ZzzAttributeIcon
                                      attribute={attrLabel}
                                      className="h-3 w-3 shrink-0"
                                      style={{ color: pal.cssVar }}
                                    />
                                    <span className="text-[10.5px] text-[var(--text-muted)] truncate">
                                      {ag.role}
                                    </span>
                                  </div>
                                  {buildCue && (
                                    <span
                                      title={buildCue.title}
                                      className="tabular-nums-ui shrink-0 text-[10px] font-semibold leading-none"
                                      style={{ color: buildCue.color }}
                                    >
                                      {buildCue.label}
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
                            {filteredRoster.length} agents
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
                      <span>No agents match the current filters.</span>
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

              {/* 5. HOLLOW & BANGBOO TAB — Hollow Zero Telemetry + Bangboo Companion Roster */}
              {effectiveTab === "hollow" && (
                <div className="space-y-5">
                  {hollow && (
                    <section
                      className={cn(
                        "surface-card relative rounded-2xl overflow-hidden border-white/[0.06] grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-white/[0.06]",
                        showDitherTextures && "surface-dot-grid"
                      )}
                    >
                      <div className="relative z-10 flex flex-col justify-between gap-3 p-4">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {hollow.license_icon && (
                              <SafeIcon
                                src={hollow.license_icon}
                                alt="Hollow Zero License"
                                className="h-9 w-9 shrink-0 rounded-lg bg-[var(--bg-icon-well)] p-1"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                                  Hollow Zero license
                                </span>
                                <AsciiHalftoneAccent
                                  variant="rail"
                                  className="hidden sm:block opacity-80 shrink-0"
                                />
                              </div>
                              <div className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                                Investigation level
                                {hollow.license_max_level > 0 && (
                                  <span
                                    className={cn(
                                      "ml-1.5",
                                      licensePct >= 100
                                        ? "font-medium text-[var(--tone-success)]"
                                        : "text-[var(--text-subtle)]"
                                    )}
                                  >
                                    ·{" "}
                                    {licensePct >= 100
                                      ? "Maxed"
                                      : `${licensePct}%`}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                          <span
                            className="font-display tabular-nums-ui shrink-0 text-[20px] font-semibold"
                            style={{
                              color:
                                licensePct >= 100
                                  ? "var(--tone-success)"
                                  : "var(--zzz-accent)",
                            }}
                          >
                            <DossierMetricValue
                              mutedDenominator
                              value={
                                hollow.license_max_level > 0
                                  ? `Lv. ${hollow.license_level}/${hollow.license_max_level}`
                                  : `Lv. ${hollow.license_level}`
                              }
                            />
                          </span>
                        </div>
                        {hollow.license_max_level > 0 && (
                          <DotMatrixBar
                            percent={licensePct}
                            color={
                              licensePct >= 100
                                ? "var(--tone-success)"
                                : "var(--zzz-accent)"
                            }
                            size="xs"
                            ariaLabel="Hollow Zero license level"
                          />
                        )}
                      </div>

                      <div className="relative z-10 flex flex-col justify-between gap-3 p-4 overflow-hidden">
                        <ProfileDitherOverlay
                          className="right-0 bottom-0 h-24 w-44 max-w-[60%] opacity-[0.24]"
                          style={{
                            maskImage: CORNER_DITHER_BR_MASK,
                            WebkitMaskImage: CORNER_DITHER_BR_MASK,
                            backgroundPosition: hashProfileDitherOffset(
                              `zzz-hollow:${profile.player.uid || "zzz"}`
                            ),
                          }}
                        />
                        <div className="relative z-10 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                              Operating potential
                            </div>
                            <div className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                              Lost Void &amp; Withered Domain nodes
                              {hollow.talent_max > 0 && (
                                <span
                                  className={cn(
                                    "ml-1.5",
                                    talentPct >= 100
                                      ? "font-medium text-[var(--tone-success)]"
                                      : "text-[var(--text-subtle)]"
                                  )}
                                >
                                  ·{" "}
                                  {talentPct >= 100 ? "Maxed" : `${talentPct}%`}
                                </span>
                              )}
                            </div>
                          </div>
                          <span
                            className="font-display tabular-nums-ui shrink-0 text-[20px] font-semibold"
                            style={{
                              color:
                                talentPct >= 100
                                  ? "var(--tone-success)"
                                  : "var(--zzz-physical)",
                            }}
                          >
                            <DossierMetricValue
                              mutedDenominator
                              value={
                                hollow.talent_max > 0
                                  ? `${hollow.talent_current}/${hollow.talent_max}`
                                  : hollow.talent_current
                              }
                            />
                          </span>
                        </div>
                        {hollow.talent_max > 0 && (
                          <div className="relative z-10">
                            <DotMatrixBar
                              percent={talentPct}
                              color={
                                talentPct >= 100
                                  ? "var(--tone-success)"
                                  : "var(--zzz-physical)"
                              }
                              size="xs"
                              ariaLabel="Operating potential"
                            />
                          </div>
                        )}
                      </div>
                    </section>
                  )}

                  {/* Bangboo Squad Grid */}
                  {sortedBangboos.length > 0 && (
                    <section className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                            Bangboo
                          </h3>
                          <AsciiHalftoneAccent
                            variant="rail"
                            className="hidden sm:block opacity-80"
                          />
                        </div>
                        <div className="tabular-nums-ui flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--text-muted)]">
                          <span>{sortedBangboos.length} owned</span>
                          {bangbooStats.sRank > 0 && (
                            <>
                              <span className="text-[var(--text-subtle)]">
                                ·
                              </span>
                              <span style={{ color: S_RANK_GOLD }}>
                                {bangbooStats.sRank} S-Rank
                              </span>
                            </>
                          )}
                          {bangbooStats.lv60 > 0 && (
                            <>
                              <span className="text-[var(--text-subtle)]">
                                ·
                              </span>
                              <span>{bangbooStats.lv60} Lv. 60</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                        {sortedBangboos.map((b) => {
                          const isS = isBangbooSRank(b);
                          return (
                            <div
                              key={b.id}
                              className="surface-card flex items-center gap-2.5 rounded-xl border-white/[0.06] px-3 py-2.5 min-w-0"
                            >
                              <SafeIcon
                                src={b.icon_url}
                                alt={b.name}
                                className="h-9 w-9 shrink-0 rounded-lg bg-[var(--bg-icon-well)] p-0.5"
                              />
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex items-center justify-between gap-1.5 min-w-0">
                                  <span
                                    title={b.name}
                                    className="text-[12px] font-medium text-[var(--text-primary)] truncate"
                                  >
                                    {b.name}
                                  </span>
                                  {b.rarity && (
                                    <span
                                      className="font-display shrink-0 text-[10.5px] font-bold leading-none"
                                      style={{
                                        color: isS
                                          ? S_RANK_GOLD
                                          : "var(--text-subtle)",
                                      }}
                                    >
                                      {isS ? "S" : "A"}
                                    </span>
                                  )}
                                </div>
                                <div className="tabular-nums-ui flex items-center gap-1.5 text-[10.5px] text-[var(--text-muted)]">
                                  <span>Lv. {b.level}</span>
                                  <span className="text-[var(--text-subtle)]">
                                    ·
                                  </span>
                                  <span
                                    className={cn(
                                      b.star >= 5 && "font-medium"
                                    )}
                                    style={
                                      b.star >= 5
                                        ? { color: S_RANK_GOLD }
                                        : undefined
                                    }
                                  >
                                    ★{b.star}
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        })}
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
