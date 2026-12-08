import { Disc3 } from "../icons";
import { cn } from "../../lib/utils";
import {
  classifyCritStat,
  computeCharacterCv,
  cvTierColor,
  cvTierLabel,
  type CharacterCvSummary,
} from "../../lib/buildRating";
import type {
  EndgameModeEntry,
  HoyoBangboo,
  HoyoCharacter,
  HoyoCombatStat,
  HoyoGearPiece,
  HoyoMiniAvatar,
  HoyoProfile,
  HoyoStatPair,
} from "../../lib/tauri";
import { DotMatrixBar } from "../DotMatrixBar";
import type { SelectOption } from "../HalcyonSelect";
import { ZzzAttributeIcon } from "./GameElementIcons";
import {
  AsciiHalftoneAccent,
  CORNER_DITHER_BR_MASK,
  DossierMetricValue,
  EndgameSquadStrip,
  PortraitFrame,
  ProfileDitherOverlay,
  SafeIcon,
  getDistinctSubtitle,
  getInteractiveCardStyle,
  getZzzAttributePalette,
  hashProfileDitherOffset,
  type AccentPalette,
  type EndgameSquadMember,
  type ProfileTabOption,
} from "./ProfilePrimitives";
import {
  HoyoCritCvReadout,
  HoyoGearCvHeaderSummary,
  HoyoProfileStudio,
  LUMINOUS_GOLD,
  MetaDot,
  buildEndgameCycleItems,
  buildInvestmentOverviewCells,
  computeCritRatioInsight,
  formatStatBreakdownTitle,
  isZeroStatValue,
  parseNumericStat,
  type CritRatioInsight,
  type HoyoProfileStudioAdapter,
  type HoyoStudioGearCell,
  type HoyoStudioStatItem,
} from "./HoyoProfileStudio";

const ZZZ_BASE_ATTRIBUTES = ["Fire", "Ice", "Electric", "Ether", "Physical"] as const;
const ZZZ_ROLE_ORDER = ["Attack", "Anomaly", "Stun", "Support", "Defense", "Rupture"] as const;
const CORE_LETTERS = ["A", "B", "C", "D", "E", "F"] as const;
const ZZZ_SKILL_ORDER: readonly string[] = ["Basic", "Special", "Dodge", "Chain", "Assist"];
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

const ZZZ_PORTRAIT_DEFAULT_FOCAL = "50% 8%";
const ZZZ_PORTRAIT_FOCAL_OVERRIDES: Record<number, string> = {
  1021: "56% 8%", 1031: "52% 8%", 1041: "41% 8%", 1081: "54% 8%", 1091: "43% 8%",
  1101: "54% 8%", 1151: "43% 8%", 1161: "54% 8%", 1201: "46% 8%", 1211: "71% 8%",
  1221: "59% 8%", 1301: "45% 8%", 1341: "38% 8%", 1361: "45% 8%", 1431: "46% 8%",
  1451: "56% 8%", 1491: "45% 8%", 1501: "18% 8%", 1511: "84% 8%", 1561: "56% 8%",
  1571: "37% 8%",
};

const getZzzPortraitFocal = (id: number) => ZZZ_PORTRAIT_FOCAL_OVERRIDES[id] ?? ZZZ_PORTRAIT_DEFAULT_FOCAL;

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
  return sub || agent.element.trim() || "Physical";
}

function normalizeZzzBaseAttribute(element: string, subElement?: string | null): string {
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

const isZzzSRank = (agent: HoyoCharacter) =>
  agent.rarity >= 5 || agent.rarity_label.trim().toUpperCase().startsWith("S");

function ZzzRankStamp({ isSRank }: { isSRank: boolean }) {
  return (
    <span
      aria-label={isSRank ? "S-Rank Agent" : "A-Rank Agent"}
      className={cn(
        "font-display inline-flex items-center justify-center rounded-[4px] px-1.5 py-0.5 text-[11px] font-extrabold leading-none shadow-sm",
        isSRank ? "bg-[#d6b46a] text-[#131215]" : "bg-[#9e9890] text-[#131215]"
      )}
    >
      {isSRank ? "S" : "A"}
    </span>
  );
}

function shortenZzzStatName(name: string, compact = false, value?: string): string {
  const trimmed = name.replace(/\u00a0/g, " ").trim();
  const lower = trimmed.toLowerCase();
  const isPct = Boolean(value && value.includes("%"));
  if (lower === "anomaly proficiency") return compact ? "AP" : "Anomaly Prof.";
  if (lower === "anomaly mastery") return compact ? "AM" : "Anomaly Mastery";
  if (lower === "max hp" || lower === "hp") return isPct ? "HP%" : "HP";
  if (lower === "atk") return isPct ? "ATK%" : "ATK";
  if (lower === "def") return isPct ? "DEF%" : "DEF";
  if (lower === "critical rate" || lower === "crit rate") return "CRIT Rate";
  if (lower === "critical dmg" || lower === "critical damage" || lower === "crit dmg") return "CRIT DMG";
  if (lower === "energy generation rate" || lower === "energy regen") return compact ? "ER" : "Energy Regen";
  if (lower.endsWith(" dmg bonus")) return trimmed.slice(0, -6);
  return trimmed;
}

type ZzzStatKey =
  | "atk" | "crit_rate" | "crit_dmg" | "elem_dmg" | "ap" | "impact"
  | "hp" | "sheer_force" | "def" | "am" | "energy_regen" | "pen_ratio" | "pen" | "other";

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
  if (lower === "energy regen" || lower === "energy generation rate") return "energy_regen";
  if (lower === "pen ratio") return "pen_ratio";
  if (lower === "pen") return "pen";
  if (lower.includes("dmg bonus") || /\bdmg$/i.test(lower)) return "elem_dmg";
  return "other";
}

function partitionZzzStats(stats: HoyoCombatStat[], role: string): { primary: HoyoCombatStat[]; secondary: HoyoCombatStat[] } {
  const nonZero = stats.filter((st) => !isZeroStatValue(st.total));
  if (nonZero.length === 0) return { primary: [], secondary: [] };

  const roleKey = role.trim().toLowerCase();
  const crStat = nonZero.find((s) => classifyZzzStatKey(s.name) === "crit_rate");
  const crVal = crStat ? parseNumericStat(crStat.total) : 0;

  const priorityKeys: ZzzStatKey[] = roleKey.includes("rupture")
    ? ["sheer_force", "hp", "crit_rate", "crit_dmg", "elem_dmg", "atk"]
    : roleKey.includes("stun")
    ? ["impact", "atk", "crit_rate", "crit_dmg", "elem_dmg", "hp"]
    : roleKey.includes("anomaly")
    ? crVal >= 35
      ? ["atk", "crit_rate", "crit_dmg", "ap", "elem_dmg", "hp"]
      : ["atk", "ap", "elem_dmg", "hp", "crit_rate", "crit_dmg"]
    : roleKey.includes("defense")
    ? ["impact", "atk", "hp", "crit_rate", "ap", "crit_dmg"]
    : roleKey.includes("support")
    ? ["atk", "hp", "ap", "crit_rate", "elem_dmg", "impact"]
    : ["atk", "crit_rate", "crit_dmg", "elem_dmg", "ap", "impact", "hp"];

  const secondaryOrder: ZzzStatKey[] = [
    "hp", "elem_dmg", "ap", "impact", "crit_rate", "crit_dmg", "atk",
    "sheer_force", "def", "am", "energy_regen", "pen_ratio", "pen", "other",
  ];

  const primary: HoyoCombatStat[] = [];
  const picked = new Set<HoyoCombatStat>();
  for (const key of priorityKeys) {
    if (primary.length >= 4) break;
    const match = nonZero.find((st) => !picked.has(st) && classifyZzzStatKey(st.name) === key);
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

function getZzzKpiHighlight(statName: string, role: string, anomalyFocus: boolean, attrColor: string): { color: string } | null {
  const key = classifyZzzStatKey(statName);
  const roleKey = role.trim().toLowerCase();
  if (key === "elem_dmg") return { color: attrColor };
  if (key === "ap" && (anomalyFocus || roleKey.includes("anomaly"))) return { color: attrColor };
  if (key === "sheer_force" && roleKey.includes("rupture")) return { color: attrColor };
  if (key === "impact" && roleKey.includes("stun")) return { color: attrColor };
  if ((key === "crit_rate" || key === "crit_dmg") && !anomalyFocus) return { color: "var(--tone-warning)" };
  return null;
}

function mapZzzSquadMembers(avatars: HoyoMiniAvatar[]): EndgameSquadMember[] {
  return avatars.map((av) => ({
    id: av.id,
    name: av.name || `Lv. ${av.level}`,
    iconUrl: av.icon_url,
    badge: av.rank != null ? `M${av.rank}` : av.level > 0 ? `Lv.${av.level}` : null,
    accentColor: av.element ? getZzzAttributePalette(av.element).bright : undefined,
    rarity: av.rarity,
  }));
}

function isAnomalyScaledAgent(agent: HoyoCharacter): boolean {
  if (!agent.role.trim().toLowerCase().includes("anomaly")) return false;
  const crStat = agent.stats.find((s) => classifyZzzStatKey(s.name) === "crit_rate");
  // Miyabi is Anomaly + Frost but scales primarily off CRIT; treat >= 35% CR as Crit-scaled
  return (crStat ? parseNumericStat(crStat.total) : 0) < 35;
}

interface ZzzBuildPowerCue {
  label: string;
  shortLabel: string;
  color: string;
  title: string;
}

function getZzzAgentBuildPowerCue(agent: HoyoCharacter): ZzzBuildPowerCue | null {
  const cv = computeCharacterCv(agent, "ZenlessZoneZero");
  const apStat = agent.stats.find((st) => classifyZzzStatKey(st.name) === "ap");
  const apNum = apStat ? parseNumericStat(apStat.total) : 0;
  const anomalyFocus = isAnomalyScaledAgent(agent);
  const apColor = (n: number) =>
    n >= 400 ? LUMINOUS_GOLD : n >= 320 ? "var(--tone-warning)" : n >= 250 ? "var(--tone-success)" : "var(--text-secondary)";

  if (anomalyFocus && apNum >= 150) {
    return {
      label: `${Math.round(apNum)} AP`,
      shortLabel: `${Math.round(apNum)} AP`,
      color: apColor(apNum),
      title: `Anomaly Proficiency ${apStat?.total ?? Math.round(apNum)}${cv.totalSubstatCv > 0 ? ` · ${cv.totalSubstatCv.toFixed(1)} CV` : ""}`,
    };
  }
  if (cv.totalSubstatCv > 0) {
    return {
      label: `${cv.totalSubstatCv.toFixed(1)} CV`,
      shortLabel: `${Math.round(cv.totalSubstatCv)} CV`,
      color: cv.totalSubstatCv >= 145 ? LUMINOUS_GOLD : cvTierColor(cv.tier),
      title: `Drive Disc substat Crit Value: ${cv.totalSubstatCv.toFixed(1)} CV${cvTierLabel(cv.tier) ? ` (${cvTierLabel(cv.tier)})` : ""}`,
    };
  }
  if (apNum >= 200) {
    return {
      label: `${Math.round(apNum)} AP`,
      shortLabel: `${Math.round(apNum)} AP`,
      color: apNum >= 400 ? LUMINOUS_GOLD : apNum >= 320 ? "var(--tone-warning)" : "var(--tone-success)",
      title: `Anomaly Proficiency ${apStat?.total ?? Math.round(apNum)}`,
    };
  }
  return null;
}

function getActiveZzzSetBonuses(agent: HoyoCharacter): { name: string; count: number; desc?: string }[] {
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
  for (const g of agent.gear) if (g.set_name) counts.set(g.set_name, (counts.get(g.set_name) ?? 0) + 1);
  return Array.from(counts.entries())
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => ({ name, count: count >= 4 ? 4 : 2 }));
}

const getZzzDiscCvColor = (cv: number) =>
  cv >= 32 ? LUMINOUS_GOLD : cv >= 24 ? "var(--tone-warning)" : cv >= 16 ? "var(--tone-success)" : "var(--text-muted)";

const getZzzDiscApColor = (ap: number) =>
  ap >= 36 ? LUMINOUS_GOLD : ap >= 27 ? "var(--tone-warning)" : ap >= 18 ? "var(--tone-success)" : "var(--text-muted)";

const getZzzTotalApColor = (ap: number) =>
  ap >= 126 ? LUMINOUS_GOLD : ap >= 90 ? "var(--tone-warning)" : "var(--tone-success)";

function computeZzzDiscSubstatAp(disc: HoyoGearPiece): number {
  let total = 0;
  for (const s of disc.sub_stats) if (classifyZzzStatKey(s.name) === "ap") total += parseNumericStat(s.value);
  return Math.round(total);
}

type ZzzSubstatHeatTier = "hero" | "effective" | "neutral" | "dead";

function classifyZzzSubstatHeat(sub: HoyoStatPair, agentRole: string, anomalyFocus: boolean): ZzzSubstatHeatTier {
  const key = classifyZzzStatKey(sub.name);
  const isPercent = sub.value.includes("%") || sub.name.includes("%");
  const roleLower = agentRole.trim().toLowerCase();
  if (key === "crit_rate" || key === "crit_dmg") return anomalyFocus ? "effective" : "hero";
  if (key === "ap") return anomalyFocus ? "hero" : "effective";
  if (key === "atk") return isPercent ? "effective" : "dead";
  if (key === "pen" || key === "pen_ratio") return "effective";
  if (key === "hp") return !isPercent ? "dead" : roleLower.includes("rupture") ? "effective" : "neutral";
  if (key === "def") return !isPercent ? "dead" : roleLower.includes("defense") ? "effective" : "neutral";
  return "neutral";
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

function buildZzzDiscordSummary(ag: HoyoCharacter, substatCv: number, crit: CritRatioInsight | null): string {
  const parts: string[] = [`${ag.name} M${ag.rank} Lv.${ag.level}`];
  if (ag.weapon) parts.push(`${ag.weapon.name} U${ag.weapon.refinement}`);
  if (crit && (crit.crNum >= 20 || crit.cdNum >= 70)) parts.push(`${crit.crText} CR / ${crit.cdText} CD`);
  const apStat = ag.stats.find((st) => classifyZzzStatKey(st.name) === "ap");
  if (apStat && Number.parseFloat(apStat.total.replace(/,/g, "")) >= 200) parts.push(`${apStat.total} AP`);
  const sets = getActiveZzzSetBonuses(ag);
  if (sets.length > 0) parts.push(sets.map((sb) => `${sb.count}pc ${sb.name}`).join(" + "));
  const core = ag.skills.find((s) => s.kind === "Core");
  if (core && core.display_level) parts.push(`Core ${core.display_level}`);
  const combatSkills = getOrderedCombatSkills(ag);
  if (combatSkills.some((s) => s.level > 0)) parts.push(`Skills ${combatSkills.map((s) => s.level).join("/")}`);
  if (substatCv > 0) parts.push(`${substatCv.toFixed(1)} CV`);
  return parts.join(" · ");
}

function buildZzzGearCells(
  agent: HoyoCharacter,
  palette: AccentPalette,
  cv: CharacterCvSummary,
  anomalyFocus: boolean
): HoyoStudioGearCell[] {
  return [1, 2, 3, 4, 5, 6].map((slotNum) => {
    const disc = agent.gear.find((g) => g.slot === slotNum);
    if (!disc) {
      return { key: String(slotNum), slotNumber: slotNum, empty: true, slotPrefix: `[${slotNum}]`, title: "Empty slot", substats: [] };
    }
    const discCv = cv.bySlot[slotNum]?.substatCv ?? 0;
    const discAp = computeZzzDiscSubstatAp(disc);
    const showApCue = (anomalyFocus && discAp > 0) || (!anomalyFocus && discCv <= 0 && discAp >= 18);
    const isGodTier = showApCue ? discAp >= 36 : discCv >= 32;
    return {
      key: String(slotNum),
      slotNumber: slotNum,
      slotPrefix: `[${slotNum}]`,
      iconUrl: disc.icon_url,
      iconAlt: disc.set_name || disc.name,
      iconShape: "circle",
      title: disc.set_name || disc.name,
      titleTooltip: disc.set_name || disc.name,
      mainStat: disc.main_stat
        ? {
            label: shortenZzzStatName(disc.main_stat.name, true, disc.main_stat.value),
            value: disc.main_stat.value,
            valueColor: palette.cssVar,
            title: `${disc.main_stat.name} ${disc.main_stat.value}`,
          }
        : null,
      levelText: `Lv. ${disc.level}`,
      qualityLabel: showApCue ? `${discAp} AP` : discCv > 0 ? `${discCv.toFixed(1)} CV` : null,
      qualityColor: showApCue ? getZzzDiscApColor(discAp) : getZzzDiscCvColor(discCv),
      qualityTooltip: showApCue
        ? `Disc substat Anomaly Proficiency (+${discAp} AP${discCv > 0 ? ` · ${discCv.toFixed(1)} CV` : ""})`
        : `Disc substat Crit Value (2×CR + CD = ${discCv.toFixed(1)} CV${discAp > 0 ? ` · +${discAp} AP` : ""})`,
      cellStyle: isGodTier
        ? { backgroundImage: "radial-gradient(150px 80px at 96% 4%, rgba(239, 210, 141, 0.07), transparent 72%)" }
        : undefined,
      substats: disc.sub_stats.slice(0, 4).map((sub, si) => {
        const heat = classifyZzzSubstatHeat(sub, agent.role, anomalyFocus);
        const rolls = sub.rolls ?? 0;
        const isHighRoll = rolls >= 3;
        const valueColor =
          heat === "hero" ? (isHighRoll ? LUMINOUS_GOLD : anomalyFocus ? "var(--tone-success)" : "var(--tone-warning)") : undefined;
        const rollColor =
          heat === "hero"
            ? isHighRoll ? LUMINOUS_GOLD : "var(--zzz-accent)"
            : heat === "effective" && rolls >= 2
            ? "var(--tone-success)"
            : undefined;
        return {
          key: `${sub.name}-${si}`,
          label: shortenZzzStatName(sub.name, true, sub.value),
          value: sub.value,
          title: rolls > 0 ? `${sub.name} ${sub.value} (+${rolls} upgrade${rolls === 1 ? "" : "s"})` : `${sub.name} ${sub.value}`,
          labelClassName:
            heat === "hero" ? "font-medium text-[var(--text-primary)]" : heat === "effective" ? "text-[var(--text-secondary)]" : "text-[var(--text-subtle)]",
          valueClassName:
            heat === "hero"
              ? "font-semibold"
              : heat === "effective"
              ? "font-medium text-[var(--text-primary)]"
              : heat === "dead"
              ? "text-[var(--text-subtle)]"
              : "text-[var(--text-secondary)]",
          valueColor,
          upgradeCount: heat !== "dead" ? rolls : 0,
          upgradeClassName: cn("font-semibold", !rollColor && "text-[var(--text-muted)]/75"),
          upgradeColor: rollColor,
        };
      }),
    };
  });
}

/* ===========================
   ZZZ ENDGAME DRAWER & HOLLOW/BANGBOO TAB
=========================== */

function renderZzzEndgameDrawerContent(activeCycle: HoyoProfile["endgame"][number]) {
  const isBossGauntlet =
    activeCycle.id === "deadly_assault" ||
    (activeCycle.stages.length === 3 && activeCycle.stages.every((st) => st.sides.length <= 1));

  if (isBossGauntlet) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3.5 bg-[var(--bg-recessed)]">
        {activeCycle.stages.map((st, idx) => {
          const isThreeStar = /^3\s*\/\s*3/.test(st.rating) || st.rating.includes("3★") || st.rating.includes("★★★");
          const stageAccent = isThreeStar ? "var(--tone-success)" : "var(--zzz-fire)";
          const subtitle = getDistinctSubtitle(st.name, st.buff_name);
          return (
            <div key={`${st.name}-${idx}`} className="flex flex-col rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
              <div className="flex items-start justify-between gap-2.5 p-3.5 pb-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  {st.boss_icon && (
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[#131215] p-1">
                      <SafeIcon src={st.boss_icon} alt={st.name} fit="contain" className="h-full w-full" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="line-clamp-2 text-[13px] font-medium leading-snug text-[var(--text-primary)]">{st.name}</div>
                    {subtitle && <div className="mt-0.5 truncate text-[10.5px] text-[var(--text-muted)]">{subtitle}</div>}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="tabular-nums-ui text-[12px] font-semibold" style={{ color: stageAccent }}>{st.rating}</div>
                  {st.score !== null && st.score > 0 && (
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
                      members={mapZzzSquadMembers(side.avatars)}
                      companion={side.buddy_icon ? { iconUrl: side.buddy_icon, label: "Bangboo" } : null}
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
        const subtitle = getDistinctSubtitle(st.name, st.buff_name);
        const isSRankStage = /\bS\b/i.test(st.rating);
        return (
          <div key={`${st.name}-${idx}`} className="bg-[var(--bg-surface)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                {st.boss_icon && (
                  <div className="h-8 w-8 shrink-0 overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[#131215] p-0.5">
                    <SafeIcon src={st.boss_icon} alt={st.name} fit="contain" className="h-full w-full" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">{st.name}</span>
                    {st.rounds_or_time && <span className="tabular-nums-ui text-[10.5px] text-[var(--text-muted)]">{st.rounds_or_time}</span>}
                  </div>
                  {subtitle && <div className="text-[10.5px] text-[var(--text-muted)] truncate">{subtitle}</div>}
                </div>
              </div>
              <div className="flex items-baseline gap-2.5 shrink-0">
                {st.score !== null && st.score > 0 && (
                  <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">{st.score.toLocaleString()}</span>
                )}
                <span className={cn("tabular-nums-ui text-[12px] font-semibold", isSRankStage ? "text-[var(--tone-success)]" : "text-[var(--zzz-physical)]")}>
                  {st.rating}
                </span>
              </div>
            </div>
            {st.sides.length > 0 && (
              <div className={cn("grid divide-y divide-[var(--border-subtle)]", st.sides.length > 1 ? "grid-cols-1 md:grid-cols-2 md:divide-y-0 md:divide-x" : "grid-cols-1")}>
                {st.sides.map((side, si) => (
                  <div key={`${side.label}-${si}`} className="p-3.5 space-y-2">
                    {st.sides.length > 1 && (
                      <div className="flex items-center justify-between gap-2 text-[10.5px]">
                        <span className="font-medium text-[var(--text-muted)]">{side.label || `Side ${si + 1}`}</span>
                        {side.score !== null && side.score > 0 && (
                          <span className="tabular-nums-ui text-[var(--text-subtle)]">{side.score.toLocaleString()}</span>
                        )}
                      </div>
                    )}
                    <EndgameSquadStrip
                      members={mapZzzSquadMembers(side.avatars)}
                      companion={side.buddy_icon ? { iconUrl: side.buddy_icon, label: "Bangboo" } : null}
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
}

function ZzzHollowBangbooTab({ profile, showDitherTextures }: { profile: HoyoProfile; showDitherTextures: boolean }) {
  const hollow = profile.hollow;
  const licensePct =
    hollow && hollow.license_max_level > 0
      ? Math.min(100, Math.round((hollow.license_level / hollow.license_max_level) * 100))
      : 0;
  const talentPct =
    hollow && hollow.talent_max > 0
      ? Math.min(100, Math.round((hollow.talent_current / hollow.talent_max) * 100))
      : 0;

  const sortedBangboos = [...profile.bangboos].sort(
    (a, b) => (isBangbooSRank(b) ? 1 : 0) - (isBangbooSRank(a) ? 1 : 0) || b.level - a.level || b.star - a.star || a.name.localeCompare(b.name)
  );
  const sRankCount = sortedBangboos.filter(isBangbooSRank).length;
  const lv60Count = sortedBangboos.filter((b) => b.level >= 60).length;

  return (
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
                  <SafeIcon src={hollow.license_icon} alt="Hollow Zero License" className="h-9 w-9 shrink-0 rounded-lg bg-[var(--bg-icon-well)] p-1" />
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">Hollow Zero license</span>
                    <AsciiHalftoneAccent variant="rail" className="hidden sm:block opacity-80 shrink-0" />
                  </div>
                  <div className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                    Investigation level
                    {hollow.license_max_level > 0 && (
                      <span className={cn("ml-1.5", licensePct >= 100 ? "font-medium text-[var(--tone-success)]" : "text-[var(--text-subtle)]")}>
                        · {licensePct >= 100 ? "Maxed" : `${licensePct}%`}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <span
                className="font-display tabular-nums-ui shrink-0 text-[20px] font-semibold"
                style={{ color: licensePct >= 100 ? "var(--tone-success)" : "var(--zzz-accent)" }}
              >
                <DossierMetricValue
                  mutedDenominator
                  value={hollow.license_max_level > 0 ? `Lv. ${hollow.license_level}/${hollow.license_max_level}` : `Lv. ${hollow.license_level}`}
                />
              </span>
            </div>
            {hollow.license_max_level > 0 && (
              <DotMatrixBar
                percent={licensePct}
                color={licensePct >= 100 ? "var(--tone-success)" : "var(--zzz-accent)"}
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
                backgroundPosition: hashProfileDitherOffset(`zzz-hollow:${profile.player.uid || "zzz"}`),
              }}
            />
            <div className="relative z-10 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">Operating potential</div>
                <div className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                  Lost Void &amp; Withered Domain nodes
                  {hollow.talent_max > 0 && (
                    <span className={cn("ml-1.5", talentPct >= 100 ? "font-medium text-[var(--tone-success)]" : "text-[var(--text-subtle)]")}>
                      · {talentPct >= 100 ? "Maxed" : `${talentPct}%`}
                    </span>
                  )}
                </div>
              </div>
              <span
                className="font-display tabular-nums-ui shrink-0 text-[20px] font-semibold"
                style={{ color: talentPct >= 100 ? "var(--tone-success)" : "var(--zzz-physical)" }}
              >
                <DossierMetricValue
                  mutedDenominator
                  value={hollow.talent_max > 0 ? `${hollow.talent_current}/${hollow.talent_max}` : hollow.talent_current}
                />
              </span>
            </div>
            {hollow.talent_max > 0 && (
              <div className="relative z-10">
                <DotMatrixBar
                  percent={talentPct}
                  color={talentPct >= 100 ? "var(--tone-success)" : "var(--zzz-physical)"}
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
              <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">Bangboo</h3>
              <AsciiHalftoneAccent variant="rail" className="hidden sm:block opacity-80" />
            </div>
            <div className="tabular-nums-ui flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--text-muted)]">
              <span>{sortedBangboos.length} owned</span>
              {sRankCount > 0 && (
                <>
                  <span className="text-[var(--text-subtle)]">·</span>
                  <span style={{ color: S_RANK_GOLD }}>{sRankCount} S-Rank</span>
                </>
              )}
              {lv60Count > 0 && (
                <>
                  <span className="text-[var(--text-subtle)]">·</span>
                  <span>{lv60Count} Lv. 60</span>
                </>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
            {sortedBangboos.map((b) => {
              const isS = isBangbooSRank(b);
              return (
                <div key={b.id} className="surface-card flex items-center gap-2.5 rounded-xl border-white/[0.06] px-3 py-2.5 min-w-0">
                  <SafeIcon src={b.icon_url} alt={b.name} className="h-9 w-9 shrink-0 rounded-lg bg-[var(--bg-icon-well)] p-0.5" />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-1.5 min-w-0">
                      <span title={b.name} className="text-[12px] font-medium text-[var(--text-primary)] truncate">{b.name}</span>
                      {b.rarity && (
                        <span className="font-display shrink-0 text-[10.5px] font-bold leading-none" style={{ color: isS ? S_RANK_GOLD : "var(--text-subtle)" }}>
                          {isS ? "S" : "A"}
                        </span>
                      )}
                    </div>
                    <div className="tabular-nums-ui flex items-center gap-1.5 text-[10.5px] text-[var(--text-muted)]">
                      <span>Lv. {b.level}</span>
                      <span className="text-[var(--text-subtle)]">·</span>
                      <span className={cn(b.star >= 5 && "font-medium")} style={b.star >= 5 ? { color: S_RANK_GOLD } : undefined}>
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
  );
}

/* ===========================
   ZZZ ADAPTER & EXPORT
=========================== */

const getZzzEndgameAccent = (id: string) =>
  id === "deadly_assault" ? "var(--zzz-fire)" : id.includes("tower") ? "var(--zzz-ether)" : "var(--zzz-accent)";

const ZZZ_ADAPTER: HoyoProfileStudioAdapter<ZzzTab, ZzzRosterSort> = {
  gameKey: "zzz",
  accentColor: "var(--zzz-accent)",
  headerTintPct: 12,
  headerDitherPrefix: "zzz-hdr",
  studioDitherPrefix: "zzz-studio",
  spotlightDitherPrefix: "zzz-spot",
  endgameDitherPrefix: "zzz-eg",
  uidCopyLabel: "ZZZ UID",
  enkaUrl: (uid) => `https://enka.network/zzz/${uid}/`,
  levelBadge: (p) => `IK Lv. ${p.level}`,
  secondaryLevelBadge: (p) => p.world_level_name || null,
  getHeaderMetrics: (profile, allAgents) => {
    if (profile.summary_stats.length > 0) {
      return profile.summary_stats.slice(0, 5).map((s) => ({ label: s.label, value: s.value }));
    }
    const fallback: { label: string; value: string | number }[] = [];
    if (profile.player.active_days > 0) fallback.push({ label: "Active days", value: profile.player.active_days });
    if (allAgents.length > 0 || profile.player.character_count > 0) {
      fallback.push({ label: "Agents", value: profile.player.character_count || allAgents.length });
    }
    if (profile.bangboos.length > 0) fallback.push({ label: "Bangboo", value: profile.bangboos.length });
    if (profile.player.achievements > 0) fallback.push({ label: "Medals", value: profile.player.achievements });
    return fallback;
  },
  compactHeaderMetrics: true,

  tabOrder: ZZZ_TAB_ORDER,
  overviewTabId: "overview",
  rosterTabId: "agents",
  extraTabId: "hollow",
  getTabOptions: (profile, allAgents) => {
    const hasHollowOrBangboo = Boolean(profile.hollow) || profile.bangboos.length > 0;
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
  },
  renderExtraTab: ({ profile, showDitherTextures }) => (
    <ZzzHollowBangbooTab profile={profile} showDitherTextures={showDitherTextures} />
  ),

  detailHydration: {
    game: "ZenlessZoneZero",
    autoHydrateSpotlight: true,
    loadingBannerBgClass: "bg-black/20",
    loadingMessage: "Loading W-Engine & Drive Discs from HoYoLAB…",
    spotlightLoadingMessage: "Loading agent combat profile…",
    fallbackError: "Could not load W-Engine & Drive Discs.",
    emptyGearErrorMessage: "Drive Disc data could not be loaded right now.",
  },

  getPalette: (ag) => getZzzAttributePalette(resolveZzzAgentAttribute(ag)),
  getElementLabel: resolveZzzAgentAttribute,
  renderElementIcon: (ag, className, style) => (
    <ZzzAttributeIcon attribute={resolveZzzAgentAttribute(ag)} className={className} style={style} />
  ),
  getPortraitFocal: getZzzPortraitFocal,
  rankPrefix: "M",
  rankPipShape: "film",
  rankSectionTitle: "Mindscape Cinema",
  showRankFallbackSlots: true,
  weaponRefinementPrefix: "U",
  showWeaponRarity: false,
  weaponLevelColor: "var(--zzz-accent)",
  weaponIconClassName: "h-11 w-11 shrink-0 rounded-lg bg-white/[0.03] p-0.5",
  spotlightWeaponIconClassName: "h-9 w-9 shrink-0 rounded-lg bg-white/[0.03] p-0.5",
  shortenWeaponStat: (name) => shortenZzzStatName(name, true),
  studioBandBSplit: "6-6",

  getShowcaseChars: (allAgents, profile, loadedDetails) =>
    profile.showcase.length > 0
      ? profile.showcase.slice(0, 8).map((c) => loadedDetails[c.id] ?? c)
      : [...allAgents]
          .sort((a, b) => b.level - a.level || (isZzzSRank(b) ? 1 : 0) - (isZzzSRank(a) ? 1 : 0) || b.rank - a.rank || b.gear.length - a.gear.length)
          .slice(0, 4),

  spotlightAriaLabel: "Live agent showcase spotlight",
  spotlightEmptyLabel: "No showcase agents available for this account.",
  selectorAriaLabel: "Showcase agents",
  balanceSixShowcaseGrid: true,
  getSpotlightHeaderBadge: (ag) =>
    ag.faction ? (
      <span title={ag.faction} className="shrink-0 max-w-[260px] truncate text-[11px] font-medium text-[var(--text-subtle)]">
        {ag.faction}
      </span>
    ) : null,
  getSpotlightRoleClassName: () => "text-[var(--text-secondary)]",
  getSpotlightBeforeLevelMeta: (ag) => {
    const isS = isZzzSRank(ag);
    return (
      <>
        <MetaDot />
        <span className="font-semibold" style={{ color: isS ? S_RANK_GOLD : "var(--text-muted)" }}>
          {isS ? "S-Rank" : "A-Rank"}
        </span>
      </>
    );
  },
  getStudioHeaderExtraMeta: (ag) => {
    const isS = isZzzSRank(ag);
    return {
      beforeLevel: (
        <>
          <MetaDot />
          <span className="font-semibold" style={{ color: isS ? S_RANK_GOLD : "var(--text-muted)" }}>
            {isS ? "S-Rank" : "A-Rank"}
          </span>
        </>
      ),
      afterRank: ag.faction ? (
        <>
          <MetaDot className="hidden xl:inline" />
          <span className="hidden xl:inline text-[11.5px] text-[var(--text-subtle)] truncate max-w-[200px]">{ag.faction}</span>
        </>
      ) : null,
    };
  },
  getStudioPosterWatermark: (ag) =>
    ag.faction ? (
      <div className="pointer-events-none absolute bottom-3 left-4 right-4 z-30 select-none [text-shadow:0_1px_6px_rgba(12,11,14,0.95)]">
        <div className="text-[11px] font-medium leading-snug text-[var(--text-secondary)]/90 truncate">{ag.faction}</div>
      </div>
    ) : null,
  studioLayout: "wide-top",

  buildCharacterViewModel: (ag, palette: AccentPalette) => {
    const cv = computeCharacterCv(ag, "ZenlessZoneZero");
    const crit = computeCritRatioInsight(ag.stats, { zzzCritBuiltRule: true });
    const anomalyFocus = isAnomalyScaledAgent(ag);
    const { primary, secondary } = partitionZzzStats(ag.stats, ag.role);
    const totalDiscAp = ag.gear.reduce((sum, disc) => sum + computeZzzDiscSubstatAp(disc), 0);
    const totalCvColor = cv.totalSubstatCv >= 145 ? LUMINOUS_GOLD : cvTierColor(cv.tier);
    const coreSkill = ag.skills.find((s) => s.kind === "Core") ?? null;
    const orderedSkills = getOrderedCombatSkills(ag);

    const mapStat = (st: HoyoCombatStat, isPrimary: boolean): HoyoStudioStatItem => ({
      key: st.name,
      label: shortenZzzStatName(st.name, !isPrimary),
      value: st.total,
      title: formatStatBreakdownTitle(st, { skipZeroBonus: true }),
      valueColor: isPrimary ? getZzzKpiHighlight(st.name, ag.role, anomalyFocus, palette.cssVar)?.color : undefined,
    });

    const spotlightAnomalyLeading = anomalyFocus ? (
      <>
        <span className="text-[var(--text-subtle)]">Anomaly Focus</span>
        {totalDiscAp > 0 && (
          <span className="font-semibold" style={{ color: getZzzTotalApColor(totalDiscAp) }}>
            +{totalDiscAp} disc AP
          </span>
        )}
      </>
    ) : null;

    const studioAnomalyLeading =
      anomalyFocus && totalDiscAp > 0 ? (
        <span className="font-semibold" style={{ color: getZzzTotalApColor(totalDiscAp) }}>
          +{totalDiscAp} disc AP
        </span>
      ) : null;

    return {
      primaryStats: primary.map((st) => mapStat(st, true)),
      secondaryStats: secondary.map((st) => mapStat(st, false)),
      spotlightInsight:
        crit || cv.totalSubstatCv > 0 || (anomalyFocus && totalDiscAp > 0) ? (
          <HoyoCritCvReadout
            crit={crit}
            showCue
            hideCritRatio={anomalyFocus}
            leadingNode={spotlightAnomalyLeading}
            cvValue={cv.totalSubstatCv}
            cvColor={totalCvColor}
          />
        ) : null,
      studioInsight: (
        <HoyoCritCvReadout
          crit={crit}
          showCue
          hideCritRatio={anomalyFocus}
          leadingNode={studioAnomalyLeading}
          cvValue={cv.totalSubstatCv}
          cvColor={totalCvColor}
          className="inline-flex items-center"
        />
      ),
      setBonuses: getActiveZzzSetBonuses(ag).map((sb) => ({
        key: sb.name,
        count: sb.count,
        name: sb.name,
        desc: sb.desc,
        countColor: sb.count >= 4 ? palette.cssVar : "var(--text-secondary)",
      })),
      buildSummary: buildZzzDiscordSummary(ag, cv.totalSubstatCv, crit),
      hasSpotlightSkills: Boolean(coreSkill || orderedSkills.length > 0),
      renderSpotlightSkills: () => (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11.5px]">
          {coreSkill && (
            <span
              className="tabular-nums-ui font-semibold"
              style={{ color: coreSkill.level >= 6 ? LUMINOUS_GOLD : "var(--zzz-accent)" }}
            >
              Core {coreSkill.display_level}
            </span>
          )}
          {coreSkill && orderedSkills.length > 0 && <span aria-hidden="true" className="text-[var(--text-subtle)]/55">·</span>}
          {orderedSkills.length > 0 && (
            <span className="tabular-nums-ui inline-flex flex-wrap items-baseline gap-1">
              {orderedSkills.map((sk, idx) => (
                <span
                  key={sk.kind}
                  title={`${sk.kind}${sk.name && sk.name !== sk.kind ? ` · ${sk.name}` : ""} (Lv. ${sk.level})`}
                  className="inline-flex items-baseline gap-1"
                >
                  {idx > 0 && <span aria-hidden="true" className="text-[var(--text-subtle)]/55">/</span>}
                  <span
                    className={cn("font-semibold", sk.level < 11 && "text-[var(--text-primary)]")}
                    style={sk.level >= 12 ? { color: LUMINOUS_GOLD } : sk.level >= 11 ? { color: "var(--zzz-accent)" } : undefined}
                  >
                    {sk.level}
                  </span>
                </span>
              ))}
            </span>
          )}
        </div>
      ),
      hasStudioSkills: Boolean(coreSkill || orderedSkills.length > 0),
      renderStudioSkills: () => (
        <>
          {coreSkill && (
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-[var(--text-subtle)] font-medium">Core Skill</span>
              <div className="inline-flex items-center gap-1.5 font-display" aria-label={`Core Skill Rank ${coreSkill.display_level}`}>
                {CORE_LETTERS.map((letter, idx) => {
                  const unlocked = idx < coreSkill.level;
                  const isCap = idx === coreSkill.level - 1;
                  return (
                    <span
                      key={letter}
                      className={cn(
                        "text-[12px] leading-none transition-colors",
                        isCap ? "font-bold" : unlocked ? "font-semibold text-[var(--text-secondary)]" : "font-medium text-[var(--text-subtle)]/35"
                      )}
                      style={isCap ? { color: coreSkill.level >= 6 ? LUMINOUS_GOLD : "var(--zzz-accent)" } : undefined}
                    >
                      {letter}
                    </span>
                  );
                })}
              </div>
            </div>
          )}
          {orderedSkills.length > 0 && (
            <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1 text-[11.5px]">
              {orderedSkills.map((sk) => {
                const isMaxed = sk.level >= 12;
                const isHigh = sk.level >= 11 && !isMaxed;
                return (
                  <span
                    key={sk.kind}
                    title={`${sk.kind}${sk.name && sk.name !== sk.kind ? ` · ${sk.name}` : ""} (Lv. ${sk.level})`}
                    className="inline-flex items-baseline gap-1 whitespace-nowrap"
                  >
                    <span className="text-[var(--text-subtle)]">{sk.kind}</span>
                    <span
                      className={cn("font-display tabular-nums-ui text-[14px] font-semibold leading-none", !isMaxed && !isHigh && "text-[var(--text-primary)]")}
                      style={isMaxed ? { color: LUMINOUS_GOLD } : isHigh ? { color: "var(--zzz-accent)" } : undefined}
                    >
                      {sk.level}
                    </span>
                  </span>
                );
              })}
            </div>
          )}
        </>
      ),
      gearHeaderIcon: <Disc3 aria-hidden="true" className="h-3.5 w-3.5 text-[var(--zzz-accent)]" />,
      gearHeaderTitle: "Drive Discs",
      gearMaxSlots: 6,
      gearTotalSummary: (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11.5px]">
          {anomalyFocus && totalDiscAp > 0 && (
            <span
              className="tabular-nums-ui font-semibold"
              style={{ color: getZzzTotalApColor(totalDiscAp) }}
              title="Total Anomaly Proficiency from Drive Disc substats"
            >
              +{totalDiscAp} disc AP
            </span>
          )}
          {anomalyFocus && totalDiscAp > 0 && (cv.totalSubstatCv > 0 || cv.totalMainStatCv > 0) && <MetaDot />}
          <HoyoGearCvHeaderSummary
            cv={cv}
            cvColor={totalCvColor}
            tooltipPrefix="Drive Disc substat Crit Value"
            mainStatSourceLabel="slot [4] main stat"
          />
        </div>
      ),
      gearGridColumns: 3,
      gearCells: buildZzzGearCells(ag, palette, cv, anomalyFocus),
      emptyGearMessage: "No Drive Discs equipped on this agent.",
      showWeaponStats: true,
    };
  },

  getSelectorMeta: (ag) => {
    const isS = isZzzSRank(ag);
    const powerCue = getZzzAgentBuildPowerCue(ag);
    return {
      title: `${ag.name} · Lv. ${ag.level} · M${ag.rank}${powerCue ? ` · ${powerCue.label}` : ""}`,
      displayName: ag.name,
      rightTag: (
        <span className="font-display shrink-0 text-[10px] font-bold leading-none" style={{ color: isS ? S_RANK_GOLD : "var(--text-subtle)" }}>
          {isS ? "S" : "A"}
        </span>
      ),
      metricText: powerCue ? powerCue.shortLabel : `Lv. ${ag.level}`,
      metricColor: powerCue ? powerCue.color : "var(--text-subtle)",
    };
  },

  mapEndgameItems: (sourceCycles, cyclePeriod, fallbackModes) =>
    buildEndgameCycleItems(sourceCycles, cyclePeriod, fallbackModes, {
      defaultAccent: "var(--zzz-accent)",
      fallbackSubtitle: "Active cycle",
      getAccent: getZzzEndgameAccent,
      getSecondaryMetric: (c) => (c.total_score && c.total_score > 0 ? `${c.total_score.toLocaleString()} pts` : undefined),
      hasDetails: (c) => c.stages.length > 0,
      getDetailsLabel: (c) =>
        c.stages.length > 0 ? `${c.stages.length} cleared node${c.stages.length === 1 ? "" : "s"}` : undefined,
    }),
  getEndgameDrawerTitle: (c) =>
    `${c.name} — ${c.progress_label}${c.total_score ? ` (${c.total_score.toLocaleString()} pts)` : ""}`,
  getEndgameDrawerAccent: (c) =>
    c.cleared ? "var(--tone-success)" : c.id === "deadly_assault" ? "var(--zzz-fire)" : "var(--zzz-accent)",
  renderEndgameDrawerContent: renderZzzEndgameDrawerContent,

  getInvestmentSection: ({ profile, allCharacters: allAgents, showcaseChars, onOpenExtraTab }) => {
    const hollow = profile.hollow;
    const bangbooTotal = profile.bangboos.length;
    const hasHollowOrBangboo = Boolean(hollow) || bangbooTotal > 0;
    if (allAgents.length === 0 && !hasHollowOrBangboo) return null;

    const cells = buildInvestmentOverviewCells({
      allCharacters: allAgents,
      showcaseChars,
      game: "ZenlessZoneZero",
      rankPrefix: "M",
      topTierLabel: "S-Rank Agents",
      topTierColor: S_RANK_GOLD,
      isTopTier: isZzzSRank,
      maxLevelLabel: "Lv. 60 Maxed",
      maxLevelThreshold: 60,
      rankCellLabel: "M1+ S-Rank · M6",
      isLimitedRanked: (ag) => ag.rank >= 1,
      rankTooltipPrefix: "M1+ S-Rank",
      rankEmptyTooltip: "S-Rank Agents with Mindscape Cinema unlocked / total M6 Agents",
      rankNameFormatter: (ag) => ag.short_name || ag.name,
      getAvgCvColor: (avg) =>
        avg >= 145 ? LUMINOUS_GOLD : avg >= 115 ? "var(--tone-warning)" : avg >= 85 ? "var(--tone-success)" : "var(--text-primary)",
    });

    const secondaryLink = hasHollowOrBangboo
      ? {
          label: hollow && bangbooTotal > 0 ? "Hollow Zero & Bangboo" : hollow ? "Hollow Zero" : "Bangboo",
          compactLabel: hollow && bangbooTotal > 0 ? "Hollow & Bangboo" : hollow ? "Hollow Zero" : "Bangboo",
          value:
            hollow && bangbooTotal > 0
              ? `Lv. ${hollow.license_level} · ${bangbooTotal} Bangboo`
              : hollow
              ? `License Lv. ${hollow.license_level}`
              : `${bangbooTotal} owned`,
          compactValue: hollow ? `Lv. ${hollow.license_level}` : `${bangbooTotal} owned`,
          valueColor: "var(--zzz-accent)",
          onClick: onOpenExtraTab,
        }
      : null;

    return {
      ariaLabel: "Proxy investment and Hollow summary",
      ditherKey: `zzz-inv:${profile.player.uid || "zzz"}`,
      cells,
      secondaryLink,
    };
  },

  rosterItemLabel: "agents",
  rosterSearchPlaceholder: "Search agent, specialty, faction, attribute…",
  backToRosterLabel: "Back to Agents",
  defaultRosterSort: "level",
  getRosterSortOptions: () => ZZZ_SORT_OPTIONS,
  rosterFilterDimensions: [
    {
      id: "attribute",
      label: "Attribute",
      getOptions: (pool) => {
        const hasWind = pool.some((ag) => normalizeZzzBaseAttribute(ag.element, resolveZzzAgentAttribute(ag)) === "Wind");
        const hasLumiflux = pool.some((ag) => resolveZzzAgentAttribute(ag) === "Lumiflux");
        const attrs = [...ZZZ_BASE_ATTRIBUTES, ...(hasWind ? ["Wind"] : []), ...(hasLumiflux ? ["Lumiflux"] : [])];
        return attrs.map((attr) => {
          const pal = getZzzAttributePalette(attr);
          return {
            id: attr,
            label: attr,
            accent: pal.cssVar,
            icon: <ZzzAttributeIcon attribute={attr} className="h-3 w-3 shrink-0" style={{ color: pal.cssVar }} />,
          };
        });
      },
    },
    {
      id: "role",
      label: "Specialty",
      getOptions: (pool) => {
        const seen = new Map<string, string>();
        for (const ag of pool) {
          const raw = ag.role.trim();
          if (raw && !seen.has(raw.toLowerCase())) seen.set(raw.toLowerCase(), raw);
        }
        return Array.from(seen.values())
          .sort((a, b) => {
            const ai = ZZZ_ROLE_ORDER.findIndex((r) => r.toLowerCase() === a.toLowerCase());
            const bi = ZZZ_ROLE_ORDER.findIndex((r) => r.toLowerCase() === b.toLowerCase());
            if (ai !== -1 && bi !== -1) return ai - bi;
            if (ai !== -1) return -1;
            if (bi !== -1) return 1;
            return a.localeCompare(b);
          })
          .map((role) => ({ id: role.toLowerCase(), label: role }));
      },
    },
    {
      id: "rank",
      label: "Rank",
      getOptions: () => [
        { id: "S", label: "S-Rank", accent: S_RANK_GOLD },
        { id: "A", label: "A-Rank", accent: "#9e9890" },
      ],
    },
  ],
  matchesRosterFilter: (c, selected, q) => {
    const attrs = selected.attribute ?? [];
    if (attrs.length > 0) {
      const resolvedAttr = resolveZzzAgentAttribute(c);
      const baseAttr = normalizeZzzBaseAttribute(c.element, resolvedAttr);
      if (!attrs.includes(baseAttr) && !attrs.includes(resolvedAttr)) return false;
    }
    const roles = selected.role ?? [];
    if (roles.length > 0 && !roles.includes(c.role.trim().toLowerCase())) return false;
    const ranks = selected.rank ?? [];
    if (ranks.length > 0 && !ranks.includes(isZzzSRank(c) ? "S" : "A")) return false;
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
  },
  sortRoster: (list, sort) => {
    if (sort === "rarity") {
      return [...list].sort(
        (a, b) => (isZzzSRank(b) ? 1 : 0) - (isZzzSRank(a) ? 1 : 0) || b.level - a.level || b.rank - a.rank || a.name.localeCompare(b.name)
      );
    }
    if (sort === "mindscape") {
      return [...list].sort(
        (a, b) => b.rank - a.rank || (isZzzSRank(b) ? 1 : 0) - (isZzzSRank(a) ? 1 : 0) || b.level - a.level || a.name.localeCompare(b.name)
      );
    }
    if (sort === "name") return [...list].sort((a, b) => (a.short_name || a.name).localeCompare(b.short_name || b.name));
    return [...list].sort(
      (a, b) => b.level - a.level || (isZzzSRank(b) ? 1 : 0) - (isZzzSRank(a) ? 1 : 0) || b.rank - a.rank || a.name.localeCompare(b.name)
    );
  },
  renderRosterCard: (ag, pal, openStudio) => {
    const attrLabel = resolveZzzAgentAttribute(ag);
    const isSRank = isZzzSRank(ag);
    const buildCue = getZzzAgentBuildPowerCue(ag);
    return (
      <button
        key={ag.id}
        type="button"
        title={ag.weapon ? `${ag.name} · ${ag.weapon.name} U${ag.weapon.refinement}` : ag.name}
        onClick={openStudio}
        style={getInteractiveCardStyle(pal.cssVar, false)}
        className="surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl border-white/[0.06] text-left"
      >
        <div
          className="relative aspect-[3/3.6] w-full overflow-hidden bg-[#131215]"
          style={{ background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${pal.bright} 20%, transparent), #131215 76%)` }}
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
            <span title={ag.name} className="text-[12px] font-semibold text-[var(--text-primary)] truncate">
              {ag.short_name || ag.name}
            </span>
            <span
              className={cn("tabular-nums-ui shrink-0 text-[10.5px] font-bold leading-none", ag.rank === 0 && "text-[var(--text-muted)]")}
              style={ag.rank > 0 ? { color: pal.cssVar } : undefined}
            >
              M{ag.rank}
            </span>
          </div>
          <div className="flex items-center justify-between gap-1.5 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <ZzzAttributeIcon attribute={attrLabel} className="h-3 w-3 shrink-0" style={{ color: pal.cssVar }} />
              <span className="text-[10.5px] text-[var(--text-muted)] truncate">{ag.role}</span>
            </div>
            {buildCue && (
              <span title={buildCue.title} className="tabular-nums-ui shrink-0 text-[10px] font-semibold leading-none" style={{ color: buildCue.color }}>
                {buildCue.label}
              </span>
            )}
          </div>
        </div>
      </button>
    );
  },
};

export function ZzzProfileView({
  profile,
  fallbackModes,
}: {
  profile: HoyoProfile;
  fallbackModes: EndgameModeEntry[];
}) {
  return <HoyoProfileStudio profile={profile} fallbackModes={fallbackModes} adapter={ZZZ_ADAPTER} />;
}
