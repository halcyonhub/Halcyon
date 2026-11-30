import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Search } from "../icons";
import { cn } from "../../lib/utils";
import {
  classifyCritStat,
  computeCharacterCv,
  cvTierColor,
  cvTierLabel,
  type CvTier,
} from "../../lib/buildRating";
import type { EndgameModeEntry, HoyoCharacter, HoyoProfile } from "../../lib/tauri";
import { SegmentedControl } from "../SegmentedControl";
import { HsrElementIcon } from "./GameElementIcons";
import {
  DossierHeaderShell,
  EndgameClearDrawer,
  EndgameCycleGrid,
  EndgameSquadStrip,
  HoyoMonthlyLedgerCard,
  InspectorDrawer,
  PortraitFrame,
  ProfileTabPanel,
  ProgressionPips,
  SafeIcon,
  getDistinctSubtitle,
  getHsrCombatTypePalette,
  getInteractiveCardStyle,
  openProfileExternal,
  useTabDirection,
  type EndgameCycleItem,
  type EndgameSquadMember,
} from "./ProfilePrimitives";

const HSR_PATHS = [
  "All",
  "Destruction",
  "The Hunt",
  "Erudition",
  "Harmony",
  "Nihility",
  "Preservation",
  "Abundance",
  "Remembrance",
  "Elation",
] as const;

const HSR_COMBAT_TYPES = [
  "All",
  "Physical",
  "Fire",
  "Ice",
  "Lightning",
  "Wind",
  "Quantum",
  "Imaginary",
] as const;

type HsrCrewSort = "built" | "eidolons" | "name";
type HsrTab = "overview" | "crew" | "universe";
const HSR_TAB_ORDER: readonly HsrTab[] = ["overview", "crew", "universe"];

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

function cvTierShortGrade(tier: CvTier): string {
  switch (tier) {
    case "exceptional":
      return "S+";
    case "great":
      return "S";
    case "solid":
      return "A";
    case "low":
      return "B";
    default:
      return "";
  }
}

function shortenHsrStat(name: string, compact = true): string {
  const trimmed = name.trim();
  const norm = trimmed.toLowerCase();
  if (norm === "max hp" || norm === "hp") return "HP";
  if (norm === "atk" || norm === "attack") return "ATK";
  if (norm === "def" || norm === "defense") return "DEF";
  if (norm === "spd" || norm === "speed") return "SPD";
  if (norm === "crit rate" || norm === "critical rate") return "CRIT Rate";
  if (norm === "crit dmg" || norm === "crit damage" || norm === "critical dmg") {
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
  const norm = name.trim().toLowerCase();
  if (norm === "crit rate" || norm === "critical rate") return 0;
  if (norm === "crit dmg" || norm === "crit damage" || norm === "critical dmg") {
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
): { color: string; tint: string } | null {
  const norm = name.trim().toLowerCase();
  if (
    norm === "crit rate" ||
    norm === "critical rate" ||
    norm === "crit dmg" ||
    norm === "crit damage" ||
    norm === "critical dmg"
  ) {
    return {
      color: "var(--hsr-imaginary)",
      tint: "var(--hsr-imaginary)",
    };
  }
  if (norm === "spd" || norm === "speed") {
    return {
      color: accentVar,
      tint: accentVar,
    };
  }
  return null;
}

function shortenHsrTraceKind(kind: string): string {
  const trimmed = kind.trim();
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

function EidolonConstellationTrack({
  rank,
  color,
}: {
  rank: number;
  color: string;
}) {
  const clamped = Math.max(0, Math.min(6, rank));
  const litLinePct = clamped >= 2 ? ((clamped - 1) / 5) * 100 : 0;

  return (
    <div
      className="flex items-center justify-between gap-2.5"
      aria-label={`Eidolon ${clamped} of 6`}
    >
      <div className="relative flex flex-1 items-center justify-between max-w-[120px] py-0.5">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-[4px] top-1/2 h-px -translate-y-1/2 bg-[var(--border-strong)] opacity-60"
        />
        {litLinePct > 0 && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-[4px] top-1/2 h-[1.5px] -translate-y-1/2 transition-[width] duration-300"
            style={{
              width: `calc((100% - 8px) * ${litLinePct / 100})`,
              backgroundColor: color,
              opacity: 0.72,
            }}
          />
        )}
        {Array.from({ length: 6 }, (_, idx) => {
          const unlocked = idx < clamped;
          return (
            <span
              key={idx}
              aria-hidden="true"
              className={cn(
                "relative z-10 block h-[7px] w-[7px] rotate-45 rounded-[1.5px] transition-[background-color,border-color,transform] duration-200",
                unlocked
                  ? "scale-105"
                  : "border border-[var(--border-strong)] bg-[var(--bg-surface)]"
              )}
              style={
                unlocked
                  ? {
                      backgroundColor: color,
                      boxShadow: `0 0 6px color-mix(in srgb, ${color} 55%, transparent)`,
                    }
                  : undefined
              }
            />
          );
        })}
      </div>
      <span
        className="tabular-nums-ui shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-semibold leading-none"
        style={{
          color,
          backgroundColor: `color-mix(in srgb, ${color} 14%, transparent)`,
        }}
      >
        E{clamped}
      </span>
    </div>
  );
}

export function StarRailProfileView({
  profile,
  fallbackModes,
}: {
  profile: HoyoProfile;
  fallbackModes: EndgameModeEntry[];
}) {
  const [activeTab, setActiveTab] = useState<HsrTab>("overview");
  const [cyclePeriod, setCyclePeriod] = useState<"current" | "previous">("current");
  const [pathFilter, setPathFilter] = useState<string>("All");
  const [combatTypeFilter, setCombatTypeFilter] = useState<string>("All");
  const [crewSort, setCrewSort] = useState<HsrCrewSort>("built");
  const [rosterSearch, setRosterSearch] = useState("");
  const [visibleRosterCount, setVisibleRosterCount] = useState(36);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [expandedCycleId, setExpandedCycleId] = useState<string | null>(null);

  const supportUnits = useMemo(() => {
    const sups = profile.showcase.filter((c) => c.is_support);
    return (sups.length > 0 ? sups : profile.showcase).slice(0, 3);
  }, [profile.showcase]);

  const companionIds = useMemo(
    () => new Set(supportUnits.map((c) => c.id)),
    [supportUnits]
  );

  const starfaringCompanions = useMemo(
    () => profile.showcase.filter((c) => !companionIds.has(c.id)).slice(0, 5),
    [profile.showcase, companionIds]
  );

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    const list = profile.roster.filter((c) => {
      if (
        pathFilter !== "All" &&
        c.role.toLowerCase() !== pathFilter.toLowerCase()
      ) {
        return false;
      }
      if (
        combatTypeFilter !== "All" &&
        getHsrCombatTypePalette(c.element).label.toLowerCase() !==
          combatTypeFilter.toLowerCase()
      ) {
        return false;
      }
      if (
        q &&
        !c.name.toLowerCase().includes(q) &&
        !c.element.toLowerCase().includes(q) &&
        !c.role.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    if (crewSort === "eidolons") {
      return list.sort(
        (a, b) =>
          b.rank - a.rank ||
          b.rarity - a.rarity ||
          b.level - a.level ||
          a.name.localeCompare(b.name)
      );
    }
    if (crewSort === "name") {
      return list.sort((a, b) => a.name.localeCompare(b.name));
    }
    return list.sort(
      (a, b) =>
        b.level - a.level ||
        b.rarity - a.rarity ||
        b.rank - a.rank ||
        b.gear.length - a.gear.length ||
        Number(Boolean(b.weapon)) - Number(Boolean(a.weapon)) ||
        a.name.localeCompare(b.name)
    );
  }, [profile.roster, pathFilter, combatTypeFilter, rosterSearch, crewSort]);

  useEffect(() => {
    setVisibleRosterCount(36);
  }, [pathFilter, combatTypeFilter, rosterSearch, crewSort]);

  const visibleRoster = useMemo(
    () => filteredRoster.slice(0, visibleRosterCount),
    [filteredRoster, visibleRosterCount]
  );

  const selectedChar: HoyoCharacter | null =
    selectedId !== null
      ? profile.roster.find((c) => c.id === selectedId) ??
        profile.showcase.find((c) => c.id === selectedId) ??
        null
      : null;

  const selectedCv = useMemo(
    () => computeCharacterCv(selectedChar, "StarRail"),
    [selectedChar]
  );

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

  const activeCycle =
    sourceCycles.find((c) => c.id === expandedCycleId) ?? null;

  const selectedPalette = selectedChar
    ? getHsrCombatTypePalette(selectedChar.element)
    : getHsrCombatTypePalette("Lightning");

  const rogue = profile.rogue;

  const tabOptions = useMemo(() => {
    const opts: { id: HsrTab; label: string }[] = [
      { id: "overview", label: "Summary" },
    ];
    if (profile.roster.length > 0) {
      opts.push({ id: "crew", label: `Crew (${profile.roster.length})` });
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

  const renderCharacterInspector = () => {
    const sortedStats = selectedChar
      ? [...selectedChar.stats].sort(
          (a, b) => getHsrStatPriority(a.name) - getHsrStatPriority(b.name)
        )
      : [];
    const primaryCandidates = sortedStats.filter(
      (st) => getHsrStatPriority(st.name) <= 10
    );
    const priorityStats =
      primaryCandidates.length > 0
        ? primaryCandidates.slice(0, 8)
        : sortedStats.slice(0, 4);
    const priorityStatSet = new Set(priorityStats);
    const minorStats = sortedStats.filter((st) => !priorityStatSet.has(st));

    const sortedGear = selectedChar
      ? [...selectedChar.gear].sort((a, b) => a.slot - b.slot)
      : [];
    const hasWeapon = Boolean(selectedChar?.weapon);
    const hasTraces = (selectedChar?.skills.length ?? 0) > 0;

    return (
      <InspectorDrawer
        open={Boolean(selectedChar)}
        title={selectedChar?.name ?? ""}
        subtitle={
          selectedChar ? `${selectedChar.element} · ${selectedChar.role}` : undefined
        }
        avatarSrc={selectedChar?.icon_url}
        avatarFallbackSrc={selectedChar?.portrait_url}
        accentColor={selectedPalette.cssVar}
        badge={
          selectedChar && (
            <>
              <span className="tabular-nums-ui rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
                Lv. {selectedChar.level}
              </span>
              <ProgressionPips
                count={selectedChar.rank}
                max={6}
                shape="ring"
                color={selectedPalette.cssVar}
                label={`E${selectedChar.rank}`}
                compact
              />
            </>
          )
        }
        onClose={() => setSelectedId(null)}
      >
        {selectedChar && (
          <div>
            {/* Band 1 — Astral Hero Build Strip */}
            <div className="grid grid-cols-1 lg:grid-cols-12 border-b border-[var(--border-hairline)]">
              {/* Left Portrait Bay */}
              <div
                className="relative min-h-[210px] lg:col-span-3 overflow-hidden border-b lg:border-b-0 lg:border-r border-[var(--border-hairline)] bg-[#131215]"
                style={{
                  background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${selectedPalette.bright} 22%, transparent), #131215 76%)`,
                }}
              >
                <div
                  aria-hidden="true"
                  className="chrome-dither pointer-events-none absolute inset-0 opacity-35"
                  style={{
                    backgroundPosition: `${(selectedChar.id * 73) % 240}px ${(selectedChar.id * 131) % 240}px`,
                  }}
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-0 z-20 w-[2.5px]"
                  style={{ backgroundColor: selectedPalette.bright }}
                />
                <PortraitFrame
                  src={selectedChar.portrait_url || selectedChar.icon_url}
                  fallbackSrc={selectedChar.icon_url}
                  alt={selectedChar.name}
                  variant="bust"
                  focalPosition={getHsrPortraitFocal(selectedChar.id)}
                  scrim={false}
                  accentColor={selectedPalette.bright}
                  className="relative z-10 h-full w-full !bg-transparent"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-16 bg-gradient-to-t from-[#131215]/92 via-[#131215]/42 to-transparent"
                />
                <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5 z-20 flex items-center justify-between gap-2 rounded-lg bg-[#131215]/82 px-2.5 py-1.5 backdrop-blur-md ring-1 ring-white/10">
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <HsrElementIcon
                      element={selectedChar.element}
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: selectedPalette.bright }}
                    />
                    <span className="tabular-nums-ui text-[11px] font-medium text-[#ece7df]">
                      Lv. {selectedChar.level}
                    </span>
                  </span>
                  <span
                    className="tabular-nums-ui shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-semibold leading-none"
                    style={{
                      color: selectedPalette.bright,
                      backgroundColor: `color-mix(in srgb, ${selectedPalette.bright} 18%, transparent)`,
                    }}
                  >
                    E{selectedChar.rank}
                  </span>
                </div>
              </div>

              {/* Right Priority Telemetry */}
              <div className="lg:col-span-9 p-4 space-y-3.5">
                {priorityStats.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {priorityStats.map((st) => {
                        const hl = getHsrKpiHighlight(
                          st.name,
                          selectedPalette.cssVar
                        );
                        const label = shortenHsrStat(st.name, false);
                        const detailTitle =
                          st.base && st.bonus
                            ? `${st.name}: ${st.total} (${st.base} + ${st.bonus})`
                            : `${st.name}: ${st.total}`;
                        return (
                          <div
                            key={st.name}
                            title={detailTitle}
                            className="rounded-lg bg-[var(--bg-recessed)] px-3 py-2"
                            style={
                              hl
                                ? {
                                    backgroundColor: `color-mix(in srgb, ${hl.tint} 7%, var(--bg-recessed))`,
                                    boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${hl.tint} 18%, transparent)`,
                                  }
                                : undefined
                            }
                          >
                            <div className="text-[10.5px] font-medium text-[var(--text-muted)] truncate">
                              {label}
                            </div>
                            <div
                              className="font-display tabular-nums-ui mt-0.5 text-[17px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)]"
                              style={hl ? { color: hl.color } : undefined}
                            >
                              {st.total}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {minorStats.length > 0 && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--border-subtle)] pt-2 text-[11px]">
                        {minorStats.map((st) => (
                          <span
                            key={st.name}
                            title={
                              st.base && st.bonus
                                ? `${st.name}: ${st.total} (${st.base} + ${st.bonus})`
                                : `${st.name}: ${st.total}`
                            }
                            className="inline-flex items-baseline gap-1.5"
                          >
                            <span className="text-[var(--text-muted)]">
                              {shortenHsrStat(st.name, false)}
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

                {(hasWeapon || hasTraces) && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-stretch">
                    {/* Light Cone Showcase */}
                    {selectedChar.weapon && (
                      <div
                        className={cn(
                          "flex items-center gap-3 rounded-lg bg-[var(--bg-recessed)] px-3 py-2.5",
                          hasTraces ? "sm:col-span-6" : "sm:col-span-12"
                        )}
                      >
                        <SafeIcon
                          src={selectedChar.weapon.icon_url}
                          alt={selectedChar.weapon.name}
                          fit="contain"
                          className="h-14 w-11 shrink-0 rounded-md bg-[var(--bg-icon-well)] p-1 ring-1 ring-[var(--border-hairline)]"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="text-[10.5px] font-medium text-[var(--text-muted)]">
                            Light Cone
                          </div>
                          <div
                            className="text-[13px] font-semibold leading-snug text-[var(--text-primary)] truncate"
                            title={selectedChar.weapon.name}
                          >
                            {selectedChar.weapon.name}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="tabular-nums-ui inline-flex items-center rounded-md px-2 py-0.5 text-[10.5px] font-semibold leading-none text-[var(--hsr-imaginary)]"
                              style={{
                                backgroundColor:
                                  "color-mix(in srgb, var(--hsr-imaginary) 14%, transparent)",
                              }}
                            >
                              Lv. {selectedChar.weapon.level} · S
                              {selectedChar.weapon.refinement}
                            </span>
                            {selectedChar.weapon.rarity > 0 && (
                              <span className="tabular-nums-ui text-[10.5px] text-[var(--text-muted)]">
                                {selectedChar.weapon.rarity}★
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Traces Compact Matrix */}
                    {hasTraces && (
                      <div
                        className={cn(
                          "flex flex-col justify-between gap-2 rounded-lg bg-[var(--bg-recessed)] px-3 py-2.5",
                          hasWeapon ? "sm:col-span-6" : "sm:col-span-12"
                        )}
                      >
                        <div className="text-[10.5px] font-medium text-[var(--text-muted)]">
                          Traces
                        </div>
                        <div
                          className={cn(
                            "grid gap-1.5",
                            selectedChar.skills.length <= 5
                              ? "grid-cols-5"
                              : "grid-cols-[repeat(auto-fit,minmax(48px,1fr))]"
                          )}
                        >
                          {selectedChar.skills.map((sk, idx) => {
                            const isMaxTier = sk.level >= 10;
                            const shortKind = shortenHsrTraceKind(sk.kind);
                            return (
                              <div
                                key={`${sk.kind}-${sk.name}-${idx}`}
                                title={`${sk.kind}${sk.name && sk.name !== sk.kind ? ` · ${sk.name}` : ""} (${sk.display_level})`}
                                className="flex flex-col items-center justify-center rounded-md bg-[var(--bg-surface)]/75 px-1.5 py-1.5 text-center"
                                style={
                                  isMaxTier
                                    ? {
                                        backgroundColor:
                                          "color-mix(in srgb, var(--hsr-imaginary) 10%, var(--bg-surface))",
                                        boxShadow:
                                          "inset 0 0 0 1px color-mix(in srgb, var(--hsr-imaginary) 24%, transparent)",
                                      }
                                    : undefined
                                }
                              >
                                <span className="w-full truncate text-[10px] font-medium text-[var(--text-muted)]">
                                  {shortKind}
                                </span>
                                <span
                                  className={cn(
                                    "font-display tabular-nums-ui mt-0.5 text-[14px] font-semibold leading-none",
                                    isMaxTier
                                      ? "text-[var(--hsr-imaginary)]"
                                      : "text-[var(--text-primary)]"
                                  )}
                                >
                                  {sk.level > 0 ? sk.level : sk.display_level}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Band 2 — Relics (4pc Cavern) & Planar Ornaments (2pc) */}
            <div className="p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
                    Relics &amp; Planar Ornaments
                  </span>
                  <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                    {sortedGear.length}/6
                  </span>
                </div>
                {(selectedCv.totalSubstatCv > 0 ||
                  selectedCv.totalMainStatCv > 0) && (
                  <span
                    className="tabular-nums-ui inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11.5px] font-semibold"
                    style={{
                      color: cvTierColor(selectedCv.tier),
                      backgroundColor: `color-mix(in srgb, ${cvTierColor(selectedCv.tier)} 12%, transparent)`,
                      boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${cvTierColor(selectedCv.tier)} 24%, transparent)`,
                    }}
                    title={`Relic substat Crit Value (2×CR + CD)${
                      selectedCv.totalMainStatCv > 0
                        ? ` · +${selectedCv.totalMainStatCv} from body main stat`
                        : ""
                    }`}
                  >
                    <span>{selectedCv.totalSubstatCv.toFixed(1)} CV</span>
                    {cvTierLabel(selectedCv.tier) && (
                      <span className="font-medium opacity-90">
                        · {cvTierLabel(selectedCv.tier)}
                      </span>
                    )}
                    {selectedCv.totalMainStatCv > 0 && (
                      <span className="text-[10.5px] font-normal text-[var(--text-secondary)]">
                        (+{selectedCv.totalMainStatCv.toFixed(0)} main)
                      </span>
                    )}
                  </span>
                )}
              </div>

              {sortedGear.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
                  {sortedGear.map((piece) => {
                    const pCv = selectedCv.bySlot[piece.slot];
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
                        className="rounded-lg bg-[var(--bg-recessed)] p-3 space-y-2"
                        style={
                          isPlanar
                            ? {
                                backgroundColor:
                                  "color-mix(in srgb, var(--hsr-imaginary) 4%, var(--bg-recessed))",
                                boxShadow:
                                  "inset 0 1px 0 color-mix(in srgb, var(--hsr-imaginary) 24%, transparent)",
                              }
                            : {
                                boxShadow:
                                  "inset 0 1px 0 var(--surface-highlight)",
                              }
                        }
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <SafeIcon
                              src={piece.icon_url}
                              alt={piece.slot_name}
                              className="h-8 w-8 shrink-0 rounded-md bg-[var(--bg-icon-well)] p-0.5"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className="text-[11.5px] font-medium text-[var(--text-primary)] truncate"
                                  title={piece.name || piece.slot_name}
                                >
                                  {slotLabel}
                                </span>
                                {isPlanar && (
                                  <span
                                    className="shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-semibold leading-none text-[var(--hsr-imaginary)]"
                                    style={{
                                      backgroundColor:
                                        "color-mix(in srgb, var(--hsr-imaginary) 15%, transparent)",
                                    }}
                                  >
                                    Planar
                                  </span>
                                )}
                              </div>
                              {piece.main_stat && mainStatShort && (
                                <div
                                  className="tabular-nums-ui mt-0.5 flex items-baseline gap-1.5 text-[11.5px] leading-tight"
                                  title={`${piece.main_stat.name} ${piece.main_stat.value}`}
                                >
                                  <span className="text-[var(--text-secondary)] truncate">
                                    {mainStatShort}
                                  </span>
                                  <span
                                    className="shrink-0 font-semibold"
                                    style={{
                                      color: isPlanar
                                        ? "var(--hsr-imaginary)"
                                        : selectedPalette.cssVar,
                                    }}
                                  >
                                    {piece.main_stat.value}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-col items-end gap-0.5 shrink-0">
                            <span className="tabular-nums-ui text-[10.5px] font-medium text-[var(--text-muted)]">
                              +{piece.level}
                            </span>
                            {pCv && pCv.substatCv > 0 && (
                              <span
                                className="tabular-nums-ui text-[10.5px] font-semibold leading-none"
                                style={{ color: cvTierColor(pCv.tier) }}
                                title="Piece substat Crit Value (2×CR + CD)"
                              >
                                {pCv.substatCv.toFixed(1)} CV
                              </span>
                            )}
                          </div>
                        </div>

                        {piece.sub_stats.length > 0 && (
                          <div className="grid grid-cols-2 gap-x-3 gap-y-1 border-t border-[var(--border-subtle)] pt-2 text-[11.5px]">
                            {piece.sub_stats.map((sub, si) => {
                              const isCrit = classifyCritStat(sub.name) !== null;
                              const subShort = shortenHsrStat(sub.name, true);
                              const subTitle =
                                sub.rolls && sub.rolls > 1
                                  ? `${sub.name} ${sub.value} (${sub.rolls} rolls)`
                                  : `${sub.name} ${sub.value}`;
                              return (
                                <div
                                  key={`${sub.name}-${si}`}
                                  title={subTitle}
                                  className="flex items-baseline justify-between gap-1 min-w-0"
                                >
                                  <span
                                    className={cn(
                                      "truncate",
                                      isCrit
                                        ? "font-medium text-[var(--text-primary)]"
                                        : "text-[var(--text-muted)]"
                                    )}
                                  >
                                    {subShort}
                                  </span>
                                  <span
                                    className={cn(
                                      "tabular-nums-ui shrink-0",
                                      isCrit
                                        ? "font-semibold text-[var(--hsr-imaginary)]"
                                        : "text-[var(--text-secondary)]"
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
              ) : (
                <div className="rounded-lg bg-[var(--bg-recessed)] px-3.5 py-4 text-[12px] text-[var(--text-muted)]">
                  No relics equipped on this character.
                </div>
              )}
            </div>

            {/* Band 3 — Compact Eidolon Constellation Bar */}
            {selectedChar.ranks.length > 0 && (
              <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)]/50 px-4 py-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    Eidolons
                  </span>
                  <span className="tabular-nums-ui text-[10.5px] text-[var(--text-muted)]">
                    {selectedChar.rank}/6
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5">
                  {selectedChar.ranks.map((rn) => (
                    <div
                      key={rn.pos}
                      title={
                        rn.desc
                          ? `E${rn.pos} · ${rn.name}\n\n${rn.desc}`
                          : `E${rn.pos} · ${rn.name}`
                      }
                      className={cn(
                        "flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 min-w-0",
                        rn.unlocked
                          ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                          : "bg-[var(--bg-surface)]/55 text-[var(--text-muted)] opacity-55"
                      )}
                      style={
                        rn.unlocked
                          ? {
                              boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${selectedPalette.cssVar} 26%, transparent)`,
                            }
                          : undefined
                      }
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "block h-[6px] w-[6px] shrink-0 rotate-45 rounded-[1px]",
                          rn.unlocked
                            ? ""
                            : "border border-[var(--border-strong)] bg-transparent"
                        )}
                        style={
                          rn.unlocked
                            ? {
                                backgroundColor: selectedPalette.cssVar,
                                boxShadow: `0 0 6px color-mix(in srgb, ${selectedPalette.cssVar} 60%, transparent)`,
                              }
                            : undefined
                        }
                      />
                      <span
                        className="tabular-nums-ui shrink-0 text-[10.5px] font-semibold"
                        style={{
                          color: rn.unlocked ? selectedPalette.cssVar : undefined,
                        }}
                      >
                        E{rn.pos}
                      </span>
                      <span className="truncate text-[11px]">{rn.name}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </InspectorDrawer>
    );
  };

  const duWeeklyPct =
    rogue && rogue.du_weekly_score_max > 0
      ? Math.min(100, Math.round((rogue.du_weekly_score / rogue.du_weekly_score_max) * 100))
      : 0;

  return (
    <div className="mt-4 space-y-5">
      {/* 1. Astral Express Boarding Manifest Header */}
      <DossierHeaderShell
        name={profile.player.nickname}
        uid={profile.player.uid}
        avatarUrl={profile.player.avatar_url}
        avatarShape="circle"
        accentColor="var(--hsr-lightning)"
        backdropUrl={profile.player.banner_url || undefined}
        backdropFit="banner"
        badges={
          <>
            <span className="tabular-nums-ui rounded-md bg-[var(--hsr-lightning)]/16 px-2 py-0.5 text-[11px] font-medium text-[var(--hsr-lightning)]">
              TL {profile.player.level}
            </span>
            {profile.player.world_level !== null && (
              <span className="tabular-nums-ui rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                EQ {profile.player.world_level}
              </span>
            )}
          </>
        }
        meta={[
          { label: "Server", value: profile.player.region_name || profile.player.region },
          ...(profile.player.friend_count !== null
            ? [{ label: "Friends", value: String(profile.player.friend_count) }]
            : []),
        ]}
        signature={profile.player.signature}
        rightSlot={
          <button
            type="button"
            onClick={() => openProfileExternal(`https://enka.network/hsr/${profile.player.uid}/`)}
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
      {tabOptions.length > 1 && (
        <SegmentedControl
          variant="underline"
          accentColor="var(--hsr-lightning)"
          value={effectiveTab}
          options={tabOptions}
          onChange={(next) => {
            setActiveTab(next);
            setSelectedId(null);
            setExpandedCycleId(null);
          }}
        />
      )}

      <ProfileTabPanel tabKey={effectiveTab} direction={tabDir} className="space-y-6">
        {effectiveTab === "overview" && (
          <>
            {/* Endgame Cycles */}
            {(endgameItems.length > 0 || hasPreviousEndgame) && (
              <section className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
                    Endgame &amp; cycles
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
                      : "var(--hsr-lightning)"
                  }
                  onClose={() => setExpandedCycleId(null)}
                >
                  {activeCycle && (
                    <div className="divide-y divide-[var(--border-hairline)] bg-[var(--bg-recessed)]">
                      {activeCycle.stages.map((st, idx) => (
                        <div key={`${st.name}-${idx}`} className="p-4 space-y-2.5">
                          <div className="flex flex-wrap items-baseline justify-between gap-2 text-[12px]">
                            <div className="flex items-baseline gap-2 min-w-0">
                              <span className="font-medium text-[var(--text-primary)]">
                                {st.name}
                              </span>
                              {getDistinctSubtitle(st.name, st.rounds_or_time) && (
                                <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                                  {getDistinctSubtitle(st.name, st.rounds_or_time)}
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
                                          ? getHsrCombatTypePalette(av.element).bright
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

            {/* Trailblaze Monthly Calendar Ledger */}
            {profile.ledger && (
              <HoyoMonthlyLedgerCard
                ledger={profile.ledger}
                accentColor="var(--hsr-lightning)"
              />
            )}

            {/* Support Units Triad + Starfaring Companions */}
            {supportUnits.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
                    Support units &amp; companions
                  </h3>
                  {profile.roster.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("crew");
                        setSelectedId(null);
                      }}
                      className="btn-press text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      View all {profile.roster.length}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                  {supportUnits.map((ch) => {
                    const pal = getHsrCombatTypePalette(ch.element);
                    const isSelected = selectedId === ch.id;
                    const cv = computeCharacterCv(ch, "StarRail");
                    const cvGrade = cvTierShortGrade(cv.tier);
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() =>
                          setSelectedId((cur) => (cur === ch.id ? null : ch.id))
                        }
                        style={getInteractiveCardStyle(pal.cssVar, isSelected)}
                        className="surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl text-left"
                      >
                        {/* Upper Astral Express Boarding Ticket Body */}
                        <div className="flex flex-1 items-stretch min-h-[178px]">
                          {/* Left Vertical Portrait Bay */}
                          <div
                            className="relative w-[114px] xl:w-[126px] shrink-0 overflow-hidden border-r border-[var(--border-hairline)] bg-[#131215]"
                            style={{
                              background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${pal.bright} 22%, transparent), #131215 76%)`,
                            }}
                          >
                            <div
                              aria-hidden="true"
                              className="chrome-dither pointer-events-none absolute inset-0 opacity-35"
                              style={{
                                backgroundPosition: `${(ch.id * 73) % 240}px ${(ch.id * 131) % 240}px`,
                              }}
                            />
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-y-0 left-0 z-20 w-[2.5px]"
                              style={{ backgroundColor: pal.bright }}
                            />
                            {isSelected && (
                              <span className="pointer-events-none absolute top-2 left-2.5 z-20 inline-flex items-center gap-1 rounded bg-[#131215]/90 px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--hsr-imaginary)] ring-1 ring-white/15">
                                <span
                                  aria-hidden="true"
                                  className="h-1.5 w-1.5 rounded-full"
                                  style={{ backgroundColor: pal.bright }}
                                />
                                Inspecting
                              </span>
                            )}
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
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-12 bg-gradient-to-t from-[#131215]/88 via-[#131215]/32 to-transparent"
                            />
                            <span className="tabular-nums-ui pointer-events-none absolute bottom-2 left-2.5 z-20 rounded bg-[#131215]/88 px-1.5 py-0.5 text-[10px] font-medium text-[#ece7df] ring-1 ring-white/10">
                              Lv. {ch.level}
                            </span>
                          </div>

                          {/* Right Astral Dossier Column */}
                          <div className="flex flex-1 min-w-0 flex-col justify-between p-3.5">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <HsrElementIcon
                                element={ch.element}
                                className="h-3.5 w-3.5 shrink-0"
                                style={{ color: pal.cssVar }}
                              />
                              <span className="truncate text-[11.5px] font-medium text-[var(--text-secondary)]">
                                {ch.role || "Path"}
                              </span>
                            </div>

                            <div className="space-y-1.5 py-2">
                              <div className="font-display text-[17px] font-semibold leading-tight text-[var(--text-primary)] line-clamp-2">
                                {ch.name}
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                                <span
                                  className="text-[11px] font-medium"
                                  style={{ color: pal.cssVar }}
                                >
                                  {ch.element || pal.label}
                                </span>
                                {cv.totalSubstatCv > 0 && (
                                  <span
                                    className="tabular-nums-ui shrink-0 text-[10.5px] font-semibold"
                                    style={{ color: cvTierColor(cv.tier) }}
                                    title={`${cv.totalSubstatCv.toFixed(1)} substat CV · ${cvTierLabel(cv.tier)}`}
                                  >
                                    {Math.round(cv.totalSubstatCv)} CV
                                    {cvGrade ? ` · ${cvGrade}` : ""}
                                  </span>
                                )}
                              </div>
                            </div>

                            <EidolonConstellationTrack
                              rank={ch.rank}
                              color={pal.cssVar}
                            />
                          </div>
                        </div>

                        {/* Lower Perforated Light Cone Ticket Stub */}
                        <div className="relative flex min-h-[44px] items-center justify-between gap-2.5 border-t border-dashed border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-3.5 py-2 text-[11px]">
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute -top-[4px] -left-[4px] h-2 w-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                          />
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute -top-[4px] -right-[4px] h-2 w-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                          />
                          {ch.weapon ? (
                            <>
                              <div className="flex min-w-0 items-center gap-2">
                                {ch.weapon.icon_url && (
                                  <SafeIcon
                                    src={ch.weapon.icon_url}
                                    alt={ch.weapon.name}
                                    fit="contain"
                                    className="h-7 w-5 shrink-0 rounded-[4px] bg-[var(--bg-icon-well)] p-0.5"
                                  />
                                )}
                                <span className="truncate font-medium text-[var(--text-secondary)]">
                                  {ch.weapon.name}
                                </span>
                              </div>
                              <span className="tabular-nums-ui shrink-0 rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--hsr-imaginary)]">
                                Lv. {ch.weapon.level} · S{ch.weapon.refinement}
                              </span>
                            </>
                          ) : (
                            <span className="truncate text-[var(--text-muted)]">
                              No Light Cone
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {starfaringCompanions.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <div className="text-[11.5px] font-medium text-[var(--text-muted)]">
                      Starfaring companions
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                      {starfaringCompanions.map((ch) => {
                        const pal = getHsrCombatTypePalette(ch.element);
                        const isSelected = selectedId === ch.id;
                        return (
                          <button
                            key={ch.id}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() =>
                              setSelectedId((cur) => (cur === ch.id ? null : ch.id))
                            }
                            style={getInteractiveCardStyle(pal.cssVar, isSelected)}
                            className="surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl text-left"
                          >
                            <div
                              className="relative aspect-[3/3.6] w-full overflow-hidden bg-[#131215]"
                              style={{
                                background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${pal.bright} 18%, transparent), #131215 76%)`,
                              }}
                            >
                              <div
                                aria-hidden="true"
                                className="chrome-dither pointer-events-none absolute inset-0 opacity-35"
                                style={{
                                  backgroundPosition: `${(ch.id * 73) % 240}px ${(ch.id * 131) % 240}px`,
                                }}
                              />
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[2px]"
                                style={{ backgroundColor: pal.bright }}
                              />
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
                  </div>
                )}

                {renderCharacterInspector()}
              </section>
            )}
          </>
        )}

        {effectiveTab === "crew" && (
          <section className="space-y-3">
            <div className="space-y-2">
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
                    placeholder="Search crew…"
                    aria-label="Search Star Rail characters"
                    className="h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] pl-8 pr-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] focus:border-[var(--border-strong)]"
                  />
                </div>

                <SegmentedControl
                  value={crewSort}
                  options={[
                    { id: "built", label: "Built" },
                    { id: "eidolons", label: "Eidolons" },
                    { id: "name", label: "A–Z" },
                  ]}
                  onChange={setCrewSort}
                />
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {HSR_COMBAT_TYPES.map((ct) => {
                  const active = combatTypeFilter === ct;
                  const ctPal =
                    ct === "All" ? null : getHsrCombatTypePalette(ct);
                  return (
                    <button
                      key={ct}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setCombatTypeFilter(ct)}
                      style={
                        active && ctPal
                          ? {
                              backgroundColor: `color-mix(in srgb, ${ctPal.cssVar} 16%, transparent)`,
                              color: ctPal.cssVar,
                            }
                          : undefined
                      }
                      className={cn(
                        "btn-press inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] transition-[background-color,color] duration-150",
                        active
                          ? ctPal
                            ? "font-medium"
                            : "bg-[var(--bg-hover)] font-medium text-[var(--text-primary)]"
                          : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                      )}
                    >
                      {ctPal && (
                        <HsrElementIcon
                          element={ct}
                          className="h-3 w-3 shrink-0"
                          style={{ color: ctPal.cssVar }}
                        />
                      )}
                      <span>{ct}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {HSR_PATHS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={pathFilter === p}
                    onClick={() => setPathFilter(p)}
                    className={cn(
                      "btn-press rounded-md px-2 py-1 text-[11px] transition-[background-color,color] duration-150",
                      pathFilter === p
                        ? "bg-[var(--bg-hover)] font-medium text-[var(--text-primary)]"
                        : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            {renderCharacterInspector()}

            {filteredRoster.length > 0 ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
                  {visibleRoster.map((ch) => {
                  const pal = getHsrCombatTypePalette(ch.element);
                  const isSelected = selectedId === ch.id;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      aria-pressed={isSelected}
                      title={
                        ch.weapon
                          ? `${ch.name} · ${ch.weapon.name} S${ch.weapon.refinement}`
                          : ch.name
                      }
                      onClick={() =>
                        setSelectedId((cur) => (cur === ch.id ? null : ch.id))
                      }
                      style={getInteractiveCardStyle(pal.cssVar, isSelected)}
                      className="surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl text-left"
                    >
                      <div
                        className="relative aspect-[3/3.4] w-full overflow-hidden bg-[#131215]"
                        style={{
                          background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${pal.bright} 18%, transparent), #131215 76%)`,
                        }}
                      >
                        <div
                          aria-hidden="true"
                          className="chrome-dither pointer-events-none absolute inset-0 opacity-35"
                          style={{
                            backgroundPosition: `${(ch.id * 73) % 240}px ${(ch.id * 131) % 240}px`,
                          }}
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[2px]"
                          style={{ backgroundColor: pal.bright }}
                        />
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
                      Showing {visibleRoster.length} of {filteredRoster.length} crew members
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
                <span>No crew members match the current filters.</span>
                <button
                  type="button"
                  onClick={() => {
                    setPathFilter("All");
                    setCombatTypeFilter("All");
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

        {effectiveTab === "universe" && rogue && (
          <section className="surface-card rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
            {/* Divergent Universe */}
            <div className="lg:col-span-7 p-4 space-y-3.5">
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
                  Synchronicity Lv. {rogue.du_season_level}
                </span>
              </div>

              {rogue.du_weekly_score_max > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-baseline justify-between text-[11.5px]">
                    <span className="text-[var(--text-muted)]">Weekly points</span>
                    <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                      {rogue.du_weekly_score.toLocaleString()}{" "}
                      <span className="text-[var(--text-muted)]">
                        / {rogue.du_weekly_score_max.toLocaleString()}
                      </span>
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label="Divergent Universe weekly points"
                    aria-valuenow={rogue.du_weekly_score}
                    aria-valuemin={0}
                    aria-valuemax={rogue.du_weekly_score_max}
                    className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]"
                  >
                    <div
                      className="h-full rounded-full transition-[width] duration-300"
                      style={{
                        width: `${duWeeklyPct}%`,
                        backgroundColor:
                          duWeeklyPct >= 100
                            ? "var(--tone-success)"
                            : "var(--hsr-lightning)",
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="tabular-nums-ui flex flex-wrap gap-x-5 gap-y-1 text-[11.5px] text-[var(--text-muted)]">
                <span>
                  Inspiration Circuit{" "}
                  <strong className="font-medium text-[var(--text-primary)]">
                    {rogue.du_skill_tree}
                  </strong>
                </span>
                {rogue.du_tasks_total > 0 && (
                  <span>
                    Stable Computing Array{" "}
                    <strong className="font-medium text-[var(--text-primary)]">
                      {rogue.du_tasks_finished}/{rogue.du_tasks_total}
                    </strong>
                  </span>
                )}
              </div>
            </div>

            {/* Simulated Universe */}
            <div className="lg:col-span-5 p-4 space-y-2.5">
              <div className="text-[13px] font-medium text-[var(--text-primary)]">
                Simulated Universe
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
                    <span className="text-[var(--text-muted)]">{row.label}</span>
                    <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                      {row.val.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}
      </ProfileTabPanel>
    </div>
  );
}
