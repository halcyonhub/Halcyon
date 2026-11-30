import { useEffect, useMemo, useState } from "react";
import { Disc3, ExternalLink, Loader2, RefreshCw, Search } from "../icons";
import { cn } from "../../lib/utils";
import {
  classifyCritStat,
  computeCharacterCv,
  cvTierColor,
  cvTierLabel,
} from "../../lib/buildRating";
import {
  fetchHoyoCharacterDetail,
  type EndgameModeEntry,
  type HoyoCharacter,
  type HoyoCombatStat,
  type HoyoMiniAvatar,
  type HoyoProfile,
} from "../../lib/tauri";
import { SegmentedControl } from "../SegmentedControl";
import { ZzzAttributeIcon } from "./GameElementIcons";
import {
  DossierHeaderShell,
  EndgameClearDrawer,
  EndgameCycleGrid,
  EndgameSquadStrip,
  HoyoMonthlyLedgerCard,
  InspectorDrawer,
  PortraitFrame,
  ProfileTabPanel,
  SafeIcon,
  getDistinctSubtitle,
  getInteractiveCardStyle,
  getZzzAttributePalette,
  openProfileExternal,
  useTabDirection,
  type EndgameCycleItem,
  type EndgameSquadMember,
} from "./ProfilePrimitives";

const ZZZ_ATTRS = ["All", "Physical", "Fire", "Ice", "Electric", "Ether"] as const;
const CORE_LETTERS = ["A", "B", "C", "D", "E", "F"] as const;
const ZZZ_SKILL_ORDER: readonly string[] = ["Basic", "Special", "Dodge", "Chain", "Assist"];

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

function shortenZzzStatName(name: string): string {
  const trimmed = name.replace(/\u00a0/g, " ").trim();
  const lower = trimmed.toLowerCase();
  if (lower === "anomaly proficiency") return "AP";
  if (lower === "anomaly mastery") return "AM";
  if (lower === "max hp") return "HP";
  if (lower === "critical rate") return "CRIT Rate";
  if (lower === "critical dmg" || lower === "critical damage") return "CRIT DMG";
  if (lower === "energy generation rate") return "Energy Regen";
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
    priorityKeys = ["sheer_force", "hp", "crit_rate", "crit_dmg", "elem_dmg", "atk"];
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
    priorityKeys = ["atk", "crit_rate", "crit_dmg", "elem_dmg", "ap", "impact", "hp"];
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

type ZzzTab = "overview" | "agents" | "hollow";
const ZZZ_TAB_ORDER: readonly ZzzTab[] = ["overview", "agents", "hollow"];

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

function MindscapeCinemaReel({
  rank,
  accent,
}: {
  rank: number;
  accent: string;
}) {
  const safeRank = Math.max(0, Math.min(6, Math.round(rank)));
  return (
    <div
      className="flex items-center gap-1.5"
      aria-label={`Mindscape Cinema ${safeRank} of 6`}
    >
      <div className="flex flex-1 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[#131215]/90 px-1.5 py-1">
        {[0, 1, 2, 3, 4, 5].map((idx) => {
          const unlocked = idx < safeRank;
          return (
            <span
              key={idx}
              className={cn(
                "flex h-4 flex-1 items-center justify-center rounded-[2px] border font-mono-tech text-[8.5px] font-bold leading-none transition-colors",
                unlocked
                  ? ""
                  : "border-[var(--border-subtle)] bg-[#1a191e] text-[var(--text-muted)] opacity-35"
              )}
              style={
                unlocked
                  ? {
                      backgroundColor: `color-mix(in srgb, ${accent} 26%, #131215)`,
                      borderColor: `color-mix(in srgb, ${accent} 70%, transparent)`,
                      color: accent,
                    }
                  : undefined
              }
            >
              {idx + 1}
            </span>
          );
        })}
      </div>
      <span
        className={cn(
          "font-mono-tech tabular-nums-ui shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold leading-none",
          safeRank === 0 && "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
        )}
        style={
          safeRank > 0
            ? {
                backgroundColor: `color-mix(in srgb, ${accent} 16%, transparent)`,
                color: accent,
                boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${accent} 38%, transparent)`,
              }
            : undefined
        }
      >
        M{safeRank}
      </span>
    </div>
  );
}

export function ZzzProfileView({
  profile,
  fallbackModes,
}: {
  profile: HoyoProfile;
  fallbackModes: EndgameModeEntry[];
}) {
  const [activeTab, setActiveTab] = useState<ZzzTab>("overview");
  const [cyclePeriod, setCyclePeriod] = useState<"current" | "previous">("current");
  const [attrFilter, setAttrFilter] = useState<string>("All");
  const [rosterSearch, setRosterSearch] = useState("");
  const [visibleRosterCount, setVisibleRosterCount] = useState(36);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [loadedDetails, setLoadedDetails] = useState<Record<number, HoyoCharacter>>({});
  const [loadingDetailId, setLoadingDetailId] = useState<number | null>(null);
  const [detailErrors, setDetailErrors] = useState<Record<number, string>>({});
  const [expandedCycleId, setExpandedCycleId] = useState<string | null>(null);

  const allAgents = useMemo(() => {
    const map = new Map<number, HoyoCharacter>();
    for (const c of profile.roster) map.set(c.id, loadedDetails[c.id] ?? c);
    for (const c of profile.showcase) {
      if (!map.has(c.id)) map.set(c.id, loadedDetails[c.id] ?? c);
    }
    return Array.from(map.values());
  }, [profile.roster, profile.showcase, loadedDetails]);

  const featuredAgents = useMemo(
    () => profile.showcase.slice(0, 6).map((c) => loadedDetails[c.id] ?? c),
    [profile.showcase, loadedDetails]
  );

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    return allAgents.filter((c) => {
      if (
        attrFilter !== "All" &&
        c.element.toLowerCase() !== attrFilter.toLowerCase()
      ) {
        return false;
      }
      if (
        q &&
        !c.name.toLowerCase().includes(q) &&
        !(c.short_name || "").toLowerCase().includes(q) &&
        !c.role.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [allAgents, attrFilter, rosterSearch]);

  useEffect(() => {
    setVisibleRosterCount(36);
  }, [attrFilter, rosterSearch]);

  const visibleRoster = useMemo(
    () => filteredRoster.slice(0, visibleRosterCount),
    [filteredRoster, visibleRosterCount]
  );

  const selectedAgent =
    selectedId !== null
      ? allAgents.find((c) => c.id === selectedId) ?? null
      : null;

  const selectedCv = useMemo(
    () => computeCharacterCv(selectedAgent, "ZenlessZoneZero"),
    [selectedAgent]
  );

  const loadAgentDetail = async (id: number) => {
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
        [id]: e instanceof Error ? e.message : "Could not load W-Engine & Drive Discs.",
      }));
    } finally {
      setLoadingDetailId((cur) => (cur === id ? null : cur));
    }
  };

  const handleSelectAgent = (agent: HoyoCharacter) => {
    if (selectedId === agent.id) {
      setSelectedId(null);
      return;
    }
    setSelectedId(agent.id);
    const resolved = loadedDetails[agent.id] ?? agent;
    if (!resolved.detail_loaded) {
      void loadAgentDetail(agent.id);
    }
  };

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
          c.id === "deadly_assault" ? "var(--zzz-fire)" : "var(--zzz-accent)",
        secondaryMetric:
          c.total_score && c.total_score > 0
            ? `${c.total_score.toLocaleString()} pts`
            : undefined,
        hasDetails: c.stages.length > 0,
        detailsLabel:
          c.stages.length > 0
            ? `${c.stages.length} cleared node${c.stages.length === 1 ? "" : "s"}`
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

  const activeCycle =
    sourceCycles.find((c) => c.id === expandedCycleId) ?? null;

  const selectedPalette = selectedAgent
    ? getZzzAttributePalette(selectedAgent.element)
    : getZzzAttributePalette("Physical");

  const coreSkill = selectedAgent?.skills.find((s) => s.kind === "Core") ?? null;
  const nonCoreSkills =
    selectedAgent?.skills.filter((s) => s.kind !== "Core") ?? [];

  const hasHollowOrBangboo =
    Boolean(profile.hollow) || profile.bangboos.length > 0;

  const tabOptions = useMemo(() => {
    const opts: { id: ZzzTab; label: string }[] = [
      { id: "overview", label: "Summary" },
      { id: "agents", label: `Agents (${allAgents.length})` },
    ];
    if (hasHollowOrBangboo) {
      opts.push({
        id: "hollow",
        label:
          profile.hollow && profile.bangboos.length > 0
            ? "Hollow & Bangboo"
            : profile.hollow
            ? "Hollow Zero"
            : `Bangboo (${profile.bangboos.length})`,
      });
    }
    return opts;
  }, [allAgents.length, hasHollowOrBangboo, profile.hollow, profile.bangboos.length]);

  const effectiveTab: ZzzTab = tabOptions.some((t) => t.id === activeTab)
    ? activeTab
    : "overview";
  const tabDir = useTabDirection(effectiveTab, ZZZ_TAB_ORDER);

  const selectedDetailError =
    selectedAgent !== null ? detailErrors[selectedAgent.id] : undefined;

  const renderAgentInspector = () => {
    const selectedAttrLabel = selectedAgent
      ? selectedAgent.sub_element || selectedAgent.element
      : "Physical";
    const { primary: primaryStats, secondary: secondaryStats } = selectedAgent
      ? partitionZzzStats(selectedAgent.stats, selectedAgent.role)
      : { primary: [], secondary: [] };
    const orderedSkills = [...nonCoreSkills]
      .sort((a, b) => {
        const ai = ZZZ_SKILL_ORDER.indexOf(a.kind);
        const bi = ZZZ_SKILL_ORDER.indexOf(b.kind);
        return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
      })
      .slice(0, 5);
    const hasCoreOrSkills = Boolean(coreSkill || orderedSkills.length > 0);
    const hasLoadoutRow = Boolean(
      selectedAgent && (selectedAgent.weapon || hasCoreOrSkills)
    );

    return (
      <InspectorDrawer
        open={Boolean(selectedAgent)}
        title={selectedAgent?.name ?? ""}
        subtitle={
          selectedAgent
            ? `${selectedAttrLabel} · ${selectedAgent.role}${
                selectedAgent.faction ? ` · ${selectedAgent.faction}` : ""
              }`
            : undefined
        }
        avatarSrc={selectedAgent?.icon_url}
        avatarFallbackSrc={selectedAgent?.portrait_url}
        accentColor={selectedPalette.cssVar}
        badge={
          selectedAgent && (
            <>
              <ZzzRankStamp isSRank={isZzzSRank(selectedAgent)} />
              <span className="font-mono-tech tabular-nums-ui rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--text-secondary)]">
                LV.{selectedAgent.level}
              </span>
              <span
                className={cn(
                  "font-mono-tech tabular-nums-ui rounded px-1.5 py-0.5 text-[10.5px] font-bold leading-none",
                  selectedAgent.rank === 0 &&
                    "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                )}
                style={
                  selectedAgent.rank > 0
                    ? {
                        backgroundColor: `color-mix(in srgb, ${selectedPalette.cssVar} 16%, transparent)`,
                        color: selectedPalette.cssVar,
                        boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${selectedPalette.cssVar} 38%, transparent)`,
                      }
                    : undefined
                }
              >
                M{selectedAgent.rank}
              </span>
            </>
          )
        }
        onClose={() => setSelectedId(null)}
      >
        {selectedAgent && (
          <div>
            {loadingDetailId === selectedAgent.id && (
              <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-4 py-2 text-[11.5px] text-[var(--text-muted)]">
                <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                <span>Loading W-Engine &amp; Drive Discs from HoYoLAB…</span>
              </div>
            )}

            {selectedDetailError && loadingDetailId !== selectedAgent.id && (
              <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-4 py-2 text-[11.5px] text-[var(--text-muted)]">
                <span className="truncate">{selectedDetailError}</span>
                <button
                  type="button"
                  onClick={() => void loadAgentDetail(selectedAgent.id)}
                  className="btn-press inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <RefreshCw aria-hidden="true" className="h-3 w-3" />
                  <span>Retry</span>
                </button>
              </div>
            )}

            {/* Band 1: Inter-Knot Hero Build Strip */}
            <div className="grid grid-cols-1 lg:grid-cols-12 border-b border-[var(--border-hairline)]">
              {/* Left Vertical Painting Bay */}
              <div
                className="relative lg:col-span-3 h-[230px] lg:h-auto lg:min-h-[220px] overflow-hidden border-b lg:border-b-0 lg:border-r border-[var(--border-hairline)] bg-[#131215]"
                style={{
                  background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${selectedPalette.bright} 26%, transparent), #131215 76%)`,
                }}
              >
                <div
                  aria-hidden="true"
                  className="chrome-dither pointer-events-none absolute inset-0 opacity-35"
                  style={{
                    backgroundPosition: `${(selectedAgent.id * 73) % 240}px ${(selectedAgent.id * 131) % 240}px`,
                  }}
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-0 z-20 w-[2.5px]"
                  style={{ backgroundColor: selectedPalette.bright }}
                />
                <PortraitFrame
                  src={selectedAgent.portrait_url || selectedAgent.icon_url}
                  fallbackSrc={selectedAgent.icon_url}
                  alt={selectedAgent.name}
                  variant="bust"
                  focalPosition={getZzzPortraitFocal(selectedAgent.id)}
                  scrim={false}
                  accentColor={selectedPalette.bright}
                  className="!absolute inset-0 z-10 h-full w-full !bg-transparent"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-14 bg-gradient-to-t from-[#131215]/85 via-[#131215]/30 to-transparent"
                />
                <span className="pointer-events-none absolute left-2.5 top-2.5 z-20">
                  <ZzzRankStamp isSRank={isZzzSRank(selectedAgent)} />
                </span>
                <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-20 inline-flex items-center gap-1.5 rounded-md bg-[#131215]/82 px-2 py-1 ring-1 ring-white/10 backdrop-blur-[3px]">
                  <ZzzAttributeIcon
                    attribute={selectedAttrLabel}
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: selectedPalette.bright }}
                  />
                  <span className="font-mono-tech tabular-nums-ui text-[10.5px] font-semibold leading-none text-[#ece7df]">
                    LV.{selectedAgent.level}
                  </span>
                </div>
              </div>

              {/* Right Priority Telemetry */}
              <div className="lg:col-span-9 p-4 space-y-3.5">
                {/* Priority Combat KPI Strip + Secondary Telemetry Bar */}
                {(primaryStats.length > 0 || secondaryStats.length > 0) && (
                  <div className="space-y-2">
                    {primaryStats.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {primaryStats.map((st) => {
                          const statKey = classifyZzzStatKey(st.name);
                          const shortLabel = shortenZzzStatName(st.name);
                          const isElemDmg = statKey === "elem_dmg";
                          const breakdown =
                            st.base && st.bonus && !isZeroStatValue(st.bonus)
                              ? `${st.name}: ${st.base} + ${st.bonus}`
                              : st.name;
                          return (
                            <div
                              key={st.name}
                              title={breakdown}
                              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-3 py-2 min-w-0"
                            >
                              <div className="text-[10.5px] font-medium text-[var(--text-muted)] truncate">
                                {shortLabel}
                              </div>
                              <div
                                className="font-display tabular-nums-ui mt-0.5 text-[17px] font-bold leading-tight truncate text-[var(--text-primary)]"
                                style={
                                  isElemDmg
                                    ? { color: selectedPalette.cssVar }
                                    : undefined
                                }
                              >
                                {st.total}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {secondaryStats.length > 0 && (
                      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 rounded-lg border border-[var(--border-subtle)] bg-[#131215]/45 px-3 py-1.5 text-[11px]">
                        {secondaryStats.map((st) => (
                          <span
                            key={st.name}
                            title={st.name}
                            className="inline-flex items-baseline gap-1.5"
                          >
                            <span className="text-[var(--text-muted)]">
                              {shortenZzzStatName(st.name)}
                            </span>
                            <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                              {st.total}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* W-Engine + Core Skill A-F + Skills Row */}
                {hasLoadoutRow && (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                    {selectedAgent.weapon && (
                      <div
                        className={cn(
                          "rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-3 flex flex-col justify-between gap-2.5 min-w-0",
                          hasCoreOrSkills ? "md:col-span-5" : "md:col-span-12"
                        )}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-icon-well)] p-1">
                            <SafeIcon
                              src={selectedAgent.weapon.icon_url}
                              alt={selectedAgent.weapon.name}
                              className="h-full w-full"
                            />
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-medium text-[var(--text-muted)]">
                                W-Engine
                              </span>
                              <span
                                className="tabular-nums-ui shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none text-[var(--zzz-accent)]"
                                style={{
                                  backgroundColor:
                                    "color-mix(in srgb, var(--zzz-accent) 14%, transparent)",
                                  boxShadow:
                                    "inset 0 0 0 1px color-mix(in srgb, var(--zzz-accent) 34%, transparent)",
                                }}
                              >
                                Lv. {selectedAgent.weapon.level} · U
                                {selectedAgent.weapon.refinement}
                              </span>
                            </div>
                            <div
                              title={selectedAgent.weapon.name}
                              className="text-[12.5px] font-semibold leading-snug text-[var(--text-primary)] truncate"
                            >
                              {selectedAgent.weapon.name}
                            </div>
                          </div>
                        </div>

                        {(selectedAgent.weapon.main_stat ||
                          selectedAgent.weapon.sub_stat) && (
                          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[var(--border-subtle)] pt-2 text-[11px]">
                            {selectedAgent.weapon.main_stat && (
                              <span className="inline-flex items-baseline gap-1.5 text-[var(--text-muted)]">
                                <span>
                                  {shortenZzzStatName(
                                    selectedAgent.weapon.main_stat.name
                                  )}
                                </span>
                                <strong className="tabular-nums-ui font-semibold text-[var(--text-primary)]">
                                  {selectedAgent.weapon.main_stat.value}
                                </strong>
                              </span>
                            )}
                            {selectedAgent.weapon.sub_stat && (
                              <span className="inline-flex items-baseline gap-1.5 text-[var(--text-muted)]">
                                <span>
                                  {shortenZzzStatName(
                                    selectedAgent.weapon.sub_stat.name
                                  )}
                                </span>
                                <strong className="tabular-nums-ui font-semibold text-[var(--text-primary)]">
                                  {selectedAgent.weapon.sub_stat.value}
                                </strong>
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {hasCoreOrSkills && (
                      <div
                        className={cn(
                          "rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-3 flex flex-col justify-between gap-2.5 min-w-0",
                          selectedAgent.weapon
                            ? "md:col-span-7"
                            : "md:col-span-12"
                        )}
                      >
                        {coreSkill && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10.5px] font-medium text-[var(--text-muted)]">
                                Core skill
                              </span>
                              <span
                                className="tabular-nums-ui rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none"
                                style={{
                                  color:
                                    coreSkill.level >= 6
                                      ? "var(--tone-warning)"
                                      : "var(--zzz-accent)",
                                  backgroundColor:
                                    coreSkill.level >= 6
                                      ? "color-mix(in srgb, var(--tone-warning) 16%, transparent)"
                                      : "color-mix(in srgb, var(--zzz-accent) 16%, transparent)",
                                  boxShadow:
                                    coreSkill.level >= 6
                                      ? "inset 0 0 0 1px color-mix(in srgb, var(--tone-warning) 38%, transparent)"
                                      : "inset 0 0 0 1px color-mix(in srgb, var(--zzz-accent) 36%, transparent)",
                                }}
                              >
                                Rank {coreSkill.display_level}
                              </span>
                            </div>
                            <div className="grid grid-cols-6 gap-1">
                              {CORE_LETTERS.map((letter, idx) => {
                                const unlocked = idx < coreSkill.level;
                                const isActiveCap = idx === coreSkill.level - 1;
                                const tone =
                                  coreSkill.level >= 6 && isActiveCap
                                    ? "var(--tone-warning)"
                                    : "var(--zzz-accent)";
                                return (
                                  <div
                                    key={letter}
                                    className={cn(
                                      "font-display tabular-nums-ui flex h-6 items-center justify-center rounded-[5px] border text-[11px] font-bold leading-none transition-colors",
                                      !unlocked &&
                                        "border-[var(--border-subtle)] bg-[#131215]/70 text-[var(--text-subtle)] opacity-50"
                                    )}
                                    style={
                                      unlocked
                                        ? {
                                            backgroundColor: `color-mix(in srgb, ${tone} ${
                                              isActiveCap ? "24%" : "16%"
                                            }, #131215)`,
                                            borderColor: `color-mix(in srgb, ${tone} ${
                                              isActiveCap ? "74%" : "44%"
                                            }, transparent)`,
                                            color: tone,
                                          }
                                        : undefined
                                    }
                                  >
                                    {letter}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {orderedSkills.length > 0 && (
                          <div className="grid grid-cols-5 divide-x divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] bg-[#131215]/60 overflow-hidden">
                            {orderedSkills.map((sk) => {
                              const isHigh = sk.level >= 11;
                              return (
                                <div
                                  key={sk.kind}
                                  className="px-1.5 py-1.5 text-center"
                                >
                                  <div className="text-[9.5px] font-medium text-[var(--text-muted)] truncate">
                                    {sk.kind}
                                  </div>
                                  <div
                                    className={cn(
                                      "font-display tabular-nums-ui mt-0.5 text-[13.5px] font-bold leading-none",
                                      isHigh
                                        ? "text-[var(--zzz-accent)]"
                                        : "text-[var(--text-primary)]"
                                    )}
                                  >
                                    {sk.level}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Mindscape Cinema Strip */}
                <div className="flex items-center gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-3 py-2">
                  <span className="shrink-0 text-[11px] font-medium text-[var(--text-muted)]">
                    Mindscape Cinema
                  </span>
                  <div className="min-w-0 flex-1">
                    <MindscapeCinemaReel
                      rank={selectedAgent.rank}
                      accent={selectedPalette.cssVar}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Band 2: Drive Discs [1]-[6] Vinyl Matrix */}
            <div className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text-primary)]">
                    <Disc3
                      aria-hidden="true"
                      className="h-4 w-4 text-[var(--zzz-accent)]"
                    />
                    <span>Drive Discs</span>
                  </span>
                  {selectedAgent.set_bonuses.map((sb) => (
                    <span
                      key={sb.name}
                      title={sb.desc || `${sb.name} (${sb.count}pc)`}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)]"
                    >
                      <span>{sb.name}</span>
                      <span
                        className="tabular-nums-ui font-semibold"
                        style={{
                          color:
                            sb.count >= 4
                              ? "var(--zzz-accent)"
                              : "var(--text-secondary)",
                        }}
                      >
                        {sb.count}pc
                      </span>
                    </span>
                  ))}
                </div>

                {(selectedCv.totalSubstatCv > 0 ||
                  selectedCv.totalMainStatCv > 0) && (
                  <span
                    className="tabular-nums-ui inline-flex items-baseline gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-2.5 py-1 text-[11.5px] font-semibold"
                    style={{ color: cvTierColor(selectedCv.tier) }}
                    title={`Drive Disc substat Crit Value (2×CR + CD)${
                      selectedCv.totalMainStatCv > 0
                        ? ` · +${selectedCv.totalMainStatCv} from slot [4] main stat`
                        : ""
                    }`}
                  >
                    <span>{selectedCv.totalSubstatCv.toFixed(1)} CV</span>
                    {cvTierLabel(selectedCv.tier) && (
                      <span className="font-medium text-[11px] text-[var(--text-secondary)]">
                        · {cvTierLabel(selectedCv.tier)}
                      </span>
                    )}
                    {selectedCv.totalMainStatCv > 0 && (
                      <span className="text-[10.5px] font-normal text-[var(--text-muted)]">
                        (+{selectedCv.totalMainStatCv.toFixed(0)} main)
                      </span>
                    )}
                  </span>
                )}
              </div>

              {selectedDetailError && selectedAgent.gear.length === 0 ? (
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-3.5 py-4 text-[12px] text-[var(--text-muted)]">
                  Drive Disc data could not be loaded right now.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
                  {[1, 2, 3, 4, 5, 6].map((slotNum) => {
                    const disc = selectedAgent.gear.find(
                      (g) => g.slot === slotNum
                    );
                    const pCv = selectedCv.bySlot[slotNum];

                    if (!disc) {
                      return (
                        <div
                          key={slotNum}
                          className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-recessed)]/55 p-3 flex items-center justify-between opacity-60"
                        >
                          <span className="font-mono-tech tabular-nums-ui text-[11px] font-bold text-[var(--text-muted)]">
                            [{slotNum}]
                          </span>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            Empty slot
                          </span>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={slotNum}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-3 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono-tech tabular-nums-ui shrink-0 text-[11px] font-bold text-[var(--text-muted)]">
                              [{slotNum}]
                            </span>
                            <div className="h-7 w-7 shrink-0 overflow-hidden rounded-full bg-[#131215] ring-1 ring-[var(--border-strong)]">
                              <SafeIcon
                                src={disc.icon_url}
                                alt={disc.set_name || disc.name}
                                className="h-full w-full rounded-full"
                              />
                            </div>
                            <div className="min-w-0">
                              <div
                                title={disc.set_name || disc.name}
                                className="text-[10.5px] font-medium leading-tight text-[var(--text-muted)] truncate"
                              >
                                {disc.set_name || disc.name}
                              </div>
                              {disc.main_stat && (
                                <div
                                  title={`${disc.main_stat.name} ${disc.main_stat.value}`}
                                  className="tabular-nums-ui mt-0.5 flex items-baseline gap-1 text-[12px] font-semibold leading-tight text-[var(--text-primary)] truncate"
                                >
                                  <span className="truncate">
                                    {shortenZzzStatName(disc.main_stat.name)}
                                  </span>
                                  <span className="shrink-0 text-[var(--zzz-accent)]">
                                    {disc.main_stat.value}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex shrink-0 flex-col items-end gap-0.5 text-right leading-tight">
                            {pCv && pCv.substatCv > 0 && (
                              <span
                                className="tabular-nums-ui text-[11px] font-semibold"
                                style={{ color: cvTierColor(pCv.tier) }}
                                title="Disc substat Crit Value (2×CR + CD)"
                              >
                                {pCv.substatCv.toFixed(1)} CV
                              </span>
                            )}
                            <span className="tabular-nums-ui text-[10px] text-[var(--text-muted)]">
                              Lv. {disc.level}
                            </span>
                          </div>
                        </div>

                        {disc.sub_stats.length > 0 && (
                          <div className="grid grid-cols-2 gap-x-3 gap-y-1 border-t border-[var(--border-subtle)] pt-2 text-[11.5px]">
                            {disc.sub_stats.slice(0, 4).map((sub, si) => {
                              const isCrit =
                                classifyCritStat(sub.name) !== null;
                              const shortLabel = shortenZzzStatName(sub.name);
                              return (
                                <div
                                  key={`${sub.name}-${si}`}
                                  title={
                                    sub.rolls && sub.rolls > 0
                                      ? `${sub.name} ${sub.value} (+${sub.rolls})`
                                      : `${sub.name} ${sub.value}`
                                  }
                                  className="flex items-baseline justify-between gap-1.5 min-w-0"
                                >
                                  <span
                                    className={cn(
                                      "truncate",
                                      isCrit
                                        ? "font-medium text-[var(--text-primary)]"
                                        : "text-[var(--text-muted)]"
                                    )}
                                  >
                                    {shortLabel}
                                    {sub.rolls && sub.rolls > 0 ? (
                                      <span
                                        className={cn(
                                          "tabular-nums-ui ml-1 text-[9.5px] font-semibold",
                                          isCrit
                                            ? "text-[var(--zzz-accent)]"
                                            : "text-[var(--text-subtle)]"
                                        )}
                                      >
                                        +{sub.rolls}
                                      </span>
                                    ) : null}
                                  </span>
                                  <span
                                    className={cn(
                                      "tabular-nums-ui shrink-0",
                                      isCrit
                                        ? "font-semibold text-[var(--tone-warning)]"
                                        : "font-medium text-[var(--text-secondary)]"
                                    )}
                                  >
                                    {sub.value}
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
            </div>
          </div>
        )}
      </InspectorDrawer>
    );
  };

  const hollow = profile.hollow;
  const licensePct =
    hollow && hollow.license_max_level > 0
      ? Math.min(100, Math.round((hollow.license_level / hollow.license_max_level) * 100))
      : 0;
  const talentPct =
    hollow && hollow.talent_max > 0
      ? Math.min(100, Math.round((hollow.talent_current / hollow.talent_max) * 100))
      : 0;

  return (
    <div className="mt-4 space-y-5">
      {/* 1. Inter-Knot Proxy Dossier Header */}
      <DossierHeaderShell
        name={profile.player.nickname}
        uid={profile.player.uid}
        avatarUrl={profile.player.avatar_url}
        avatarShape="circle"
        accentColor="var(--zzz-accent)"
        backdropUrl={profile.player.banner_url || undefined}
        backdropFit="banner"
        ditherCorner
        badges={
          <>
            <span className="tabular-nums-ui rounded-md bg-[var(--zzz-accent)]/15 px-2 py-0.5 text-[11px] font-medium text-[var(--zzz-accent)]">
              IK Lv. {profile.player.level}
            </span>
            {profile.player.world_level_name && (
              <span className="rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                {profile.player.world_level_name}
              </span>
            )}
          </>
        }
        meta={[
          { label: "Server", value: profile.player.region_name || profile.player.region },
          {
            label: "Source",
            value:
              profile.player.source === "hoyolab+enka"
                ? "HoYoLAB + Enka"
                : "HoYoLAB",
          },
        ]}
        signature={profile.player.signature}
        rightSlot={
          <button
            type="button"
            onClick={() => openProfileExternal(`https://enka.network/zzz/${profile.player.uid}/`)}
            className="btn-press inline-flex h-7 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <span>Enka.Network</span>
            <ExternalLink aria-hidden="true" className="h-3 w-3" />
          </button>
        }
        stats={profile.summary_stats.slice(0, 6).map((s) => ({
          label: s.label,
          value: s.value,
        }))}
      />

      {/* Profile Sub-navigation */}
      <SegmentedControl
        variant="underline"
        accentColor="var(--zzz-accent)"
        value={effectiveTab}
        options={tabOptions}
        onChange={(next) => {
          setActiveTab(next);
          setSelectedId(null);
          setExpandedCycleId(null);
        }}
      />

      <ProfileTabPanel tabKey={effectiveTab} direction={tabDir} className="space-y-6">
        {effectiveTab === "overview" && (
          <>
            {/* Endgame Cycles */}
            {(endgameItems.length > 0 || hasPreviousEndgame) && (
              <section className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
                    Hollow endgame &amp; cycles
                  </h3>
                  {hasPreviousEndgame && (
                    <SegmentedControl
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
                  <EndgameCycleGrid
                    items={endgameItems}
                    expandedId={expandedCycleId}
                    onToggle={(id) =>
                      setExpandedCycleId((cur) => (cur === id ? null : id))
                    }
                  />
                ) : (
                  <div className="surface-strip rounded-xl px-4 py-5 text-[12px] text-[var(--text-muted)]">
                    No previous cycle clears recorded.
                  </div>
                )}

                <EndgameClearDrawer
                  open={Boolean(activeCycle)}
                  title={
                    activeCycle
                      ? `${activeCycle.name} — ${activeCycle.progress_label}${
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
                          activeCycle.stages.every((st) => st.sides.length <= 1));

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
                                  <span
                                    aria-hidden="true"
                                    className="block h-[2px] w-full shrink-0"
                                    style={{
                                      backgroundColor: stageAccent,
                                      opacity: 0.9,
                                    }}
                                  />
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
                                          members={mapZzzSquadMembers(
                                            side.avatars
                                          )}
                                          companion={
                                            side.buddy_icon
                                              ? {
                                                  iconUrl: side.buddy_icon,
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
                                    {st.score !== null && st.score > 0 && (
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
                                              {side.label || `Side ${si + 1}`}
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
                                                  iconUrl: side.buddy_icon,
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

            {/* Inter-Knot Monthly Ledger */}
            {profile.ledger && (
              <HoyoMonthlyLedgerCard
                ledger={profile.ledger}
                accentColor="var(--zzz-accent)"
              />
            )}

            {/* Featured Agents */}
            {featuredAgents.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
                    Featured agents
                  </h3>
                  {allAgents.length > featuredAgents.length && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("agents");
                        setSelectedId(null);
                      }}
                      className="btn-press text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      View all {allAgents.length}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                  {featuredAgents.map((agent) => {
                    const attrLabel = agent.sub_element || agent.element;
                    const pal = getZzzAttributePalette(attrLabel);
                    const isSelected = selectedId === agent.id;
                    const isSRank = isZzzSRank(agent);
                    const coreDisplay = agent.skills.find(
                      (s) => s.kind === "Core"
                    )?.display_level;
                    return (
                      <button
                        key={agent.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => handleSelectAgent(agent)}
                        style={getInteractiveCardStyle(pal.cssVar, isSelected)}
                        className="surface-card group relative flex flex-col overflow-hidden rounded-xl text-left"
                      >
                        <div className="flex items-stretch min-h-[186px]">
                          {/* Left vertical painting bay */}
                          <div
                            className="relative w-[124px] sm:w-[132px] shrink-0 overflow-hidden border-r border-[var(--border-hairline)] bg-[#131215]"
                            style={{
                              background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${pal.bright} 24%, transparent), #131215 76%)`,
                            }}
                          >
                            <div
                              aria-hidden="true"
                              className="chrome-dither pointer-events-none absolute inset-0 opacity-35"
                              style={{
                                backgroundPosition: `${(agent.id * 73) % 240}px ${(agent.id * 131) % 240}px`,
                              }}
                            />
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-y-0 left-0 z-20 w-[2.5px]"
                              style={{ backgroundColor: pal.bright }}
                            />
                            <PortraitFrame
                              src={agent.portrait_url || agent.icon_url}
                              fallbackSrc={agent.icon_url}
                              alt={agent.name}
                              variant="bust"
                              focalPosition={getZzzPortraitFocal(agent.id)}
                              scrim={false}
                              accentColor={pal.bright}
                              hoverScale
                              className="relative z-10 h-full w-full !bg-transparent"
                            />
                            <span className="pointer-events-none absolute left-2 top-2 z-20">
                              <ZzzRankStamp isSRank={isSRank} />
                            </span>
                            {isSelected && (
                              <span
                                className="font-mono-tech pointer-events-none absolute bottom-2 left-2 z-20 rounded bg-[#131215]/90 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.04em]"
                                style={{
                                  color: pal.bright,
                                  boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${pal.bright} 42%, transparent)`,
                                }}
                              >
                                Inspecting
                              </span>
                            )}
                          </div>

                          {/* Right Inter-Knot Dossier */}
                          <div className="flex flex-1 min-w-0 flex-col justify-between p-3.5 gap-2.5">
                            <div className="space-y-1.5 min-w-0">
                              <div className="flex items-start justify-between gap-2">
                                <div
                                  title={agent.name}
                                  className="font-display text-[16px] font-bold leading-snug tracking-[-0.02em] text-[var(--text-primary)] line-clamp-2"
                                >
                                  {agent.name}
                                </div>
                                <span className="font-mono-tech tabular-nums-ui shrink-0 self-start rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--text-secondary)]">
                                  LV.{agent.level}
                                </span>
                              </div>

                              <div className="space-y-0.5 min-w-0">
                                <div className="flex items-center gap-1.5 text-[11.5px] font-medium min-w-0">
                                  <ZzzAttributeIcon
                                    attribute={attrLabel}
                                    className="h-3.5 w-3.5 shrink-0"
                                    style={{ color: pal.cssVar }}
                                  />
                                  <span
                                    className="shrink-0"
                                    style={{ color: pal.cssVar }}
                                  >
                                    {attrLabel}
                                  </span>
                                  <span className="text-[var(--text-subtle)]">/</span>
                                  <span className="text-[var(--text-secondary)] truncate">
                                    {agent.role}
                                  </span>
                                </div>
                                {agent.faction && (
                                  <div
                                    title={agent.faction}
                                    className="text-[10.5px] text-[var(--text-muted)] truncate"
                                  >
                                    {agent.faction}
                                  </div>
                                )}
                              </div>
                            </div>

                            <MindscapeCinemaReel
                              rank={agent.rank}
                              accent={pal.cssVar}
                            />

                            <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2 text-[10.5px]">
                              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                {agent.weapon ? (
                                  <>
                                    <SafeIcon
                                      src={agent.weapon.icon_url}
                                      alt={agent.weapon.name}
                                      className="h-4 w-4 shrink-0 rounded bg-[var(--bg-icon-well)]"
                                    />
                                    <span
                                      title={agent.weapon.name}
                                      className="truncate text-[var(--text-secondary)]"
                                    >
                                      {agent.weapon.name}
                                    </span>
                                    <span className="font-mono-tech tabular-nums-ui shrink-0 font-semibold text-[var(--zzz-accent)]">
                                      U{agent.weapon.refinement}
                                    </span>
                                  </>
                                ) : coreDisplay ? (
                                  <span className="font-mono-tech tabular-nums-ui rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--zzz-accent)]">
                                    Core {coreDisplay}
                                  </span>
                                ) : (
                                  <span className="truncate text-[var(--text-muted)]">
                                    Click to inspect build
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {renderAgentInspector()}
              </section>
            )}
          </>
        )}

        {effectiveTab === "agents" && (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="relative flex-1 min-w-[180px] max-w-[260px]">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-subtle)]"
                />
                <input
                  type="text"
                  value={rosterSearch}
                  onChange={(e) => setRosterSearch(e.target.value)}
                  placeholder="Search agents…"
                  aria-label="Search ZZZ agents"
                  className="h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] pl-8 pr-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] focus:border-[var(--border-strong)]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {ZZZ_ATTRS.map((attr) => {
                  const pal = attr === "All" ? null : getZzzAttributePalette(attr);
                  return (
                    <button
                      key={attr}
                      type="button"
                      aria-pressed={attrFilter === attr}
                      onClick={() => setAttrFilter(attr)}
                      className={cn(
                        "btn-press inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px]",
                        attrFilter === attr
                          ? "bg-[var(--bg-hover)] font-medium text-[var(--text-primary)]"
                          : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                      )}
                    >
                      {pal && (
                        <ZzzAttributeIcon
                          attribute={attr}
                          className="h-3 w-3 shrink-0"
                          style={{ color: pal.cssVar }}
                        />
                      )}
                      <span>{attr}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {renderAgentInspector()}

            {filteredRoster.length > 0 ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
                  {visibleRoster.map((ag) => {
                  const attrLabel = ag.sub_element || ag.element;
                  const pal = getZzzAttributePalette(attrLabel);
                  const isSelected = selectedId === ag.id;
                  const isSRank = isZzzSRank(ag);
                  return (
                    <button
                      key={ag.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => handleSelectAgent(ag)}
                      style={getInteractiveCardStyle(pal.cssVar, isSelected)}
                      className="surface-card group relative flex flex-col overflow-hidden rounded-xl text-left"
                    >
                      <div
                        className="relative aspect-[3/3.6] w-full overflow-hidden bg-[#131215]"
                        style={{
                          background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${pal.bright} 20%, transparent), #131215 76%)`,
                        }}
                      >
                        <div
                          aria-hidden="true"
                          className="chrome-dither pointer-events-none absolute inset-0 opacity-35"
                          style={{
                            backgroundPosition: `${(ag.id * 73) % 240}px ${(ag.id * 131) % 240}px`,
                          }}
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[2px]"
                          style={{ backgroundColor: pal.bright }}
                        />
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
                          <span className="font-mono-tech tabular-nums-ui rounded-[5px] bg-[#131215]/88 px-1.5 py-0.5 text-[10px] font-medium leading-none text-[#ece7df] ring-1 ring-white/10">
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
                              "font-mono-tech tabular-nums-ui shrink-0 text-[10.5px] font-bold leading-none",
                              ag.rank === 0 && "text-[var(--text-muted)]"
                            )}
                            style={ag.rank > 0 ? { color: pal.cssVar } : undefined}
                          >
                            M{ag.rank}
                          </span>
                        </div>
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
                      </div>
                    </button>
                  );
                })}
                </div>
                {filteredRoster.length > visibleRoster.length && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                      Showing {visibleRoster.length} of {filteredRoster.length} agents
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
                <span>No agents match the current filters.</span>
                <button
                  type="button"
                  onClick={() => {
                    setAttrFilter("All");
                    setRosterSearch("");
                  }}
                  className="btn-press text-[var(--text-primary)] underline-offset-2 hover:underline"
                >
                  Reset filters
                </button>
              </div>
            )}
          </section>
        )}

        {effectiveTab === "hollow" && (
          <>
            {/* Hollow Zero / Lost Void */}
            {hollow && (
              <section className="surface-card rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--border-hairline)]">
                <div className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {hollow.license_icon && (
                        <SafeIcon
                          src={hollow.license_icon}
                          alt="Hollow Zero License"
                          className="h-8 w-8 shrink-0 rounded-lg bg-[var(--bg-icon-well)] p-0.5"
                        />
                      )}
                      <div>
                        <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                          Hollow Zero license
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          Investigation level
                        </div>
                      </div>
                    </div>
                    <span className="font-display tabular-nums-ui text-[20px] font-semibold text-[var(--zzz-accent)]">
                      Lv. {hollow.license_level}
                      {hollow.license_max_level > 0 && (
                        <span className="text-[12px] font-normal text-[var(--text-muted)]">
                          /{hollow.license_max_level}
                        </span>
                      )}
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label="Hollow Zero license level"
                    aria-valuenow={hollow.license_level}
                    aria-valuemin={0}
                    aria-valuemax={hollow.license_max_level}
                    className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]"
                  >
                    <div
                      className="h-full rounded-full bg-[var(--zzz-accent)] transition-[width] duration-300"
                      style={{ width: `${licensePct}%` }}
                    />
                  </div>
                </div>

                <div className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                        Operating potential
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        Hollow Zero talent nodes
                      </div>
                    </div>
                    <span className="font-display tabular-nums-ui text-[20px] font-semibold text-[var(--zzz-physical)]">
                      {hollow.talent_current}
                      {hollow.talent_max > 0 && (
                        <span className="text-[12px] font-normal text-[var(--text-muted)]">
                          /{hollow.talent_max}
                        </span>
                      )}
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label="Operating potential"
                    aria-valuenow={hollow.talent_current}
                    aria-valuemin={0}
                    aria-valuemax={hollow.talent_max}
                    className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]"
                  >
                    <div
                      className="h-full rounded-full bg-[var(--zzz-physical)] transition-[width] duration-300"
                      style={{ width: `${talentPct}%` }}
                    />
                  </div>
                </div>
              </section>
            )}

            {/* Bangboo Shelf */}
            {profile.bangboos.length > 0 && (
              <section className="space-y-2.5">
                <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
                  Bangboo ({profile.bangboos.length})
                </h3>
                <div className="surface-card rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-px bg-[var(--border-subtle)]">
                  {profile.bangboos.map((b) => (
                    <div
                      key={b.id}
                      className="flex items-center gap-2.5 bg-[var(--bg-surface)] px-3 py-2.5"
                    >
                      <SafeIcon
                        src={b.icon_url}
                        alt={b.name}
                        className="h-8 w-8 shrink-0 rounded-md bg-[var(--bg-icon-well)] p-0.5"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[11.5px] font-medium text-[var(--text-primary)] truncate">
                          {b.name}
                        </div>
                        <div className="tabular-nums-ui text-[10px] text-[var(--text-muted)]">
                          Lv. {b.level} · ★{b.star}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </ProfileTabPanel>
    </div>
  );
}
