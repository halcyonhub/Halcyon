import { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  Compass,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
} from "../icons";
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
  type HoyoMiniAvatar,
  type HoyoProfile,
} from "../../lib/tauri";
import { SegmentedControl } from "../SegmentedControl";
import { GenshinElementIcon } from "./GameElementIcons";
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
  getGenshinElementPalette,
  getInteractiveCardStyle,
  openProfileExternal,
  useTabDirection,
  type EndgameCycleItem,
  type EndgameSquadMember,
} from "./ProfilePrimitives";

const GI_ELEMENTS = [
  "All",
  "Pyro",
  "Hydro",
  "Anemo",
  "Electro",
  "Dendro",
  "Cryo",
  "Geo",
] as const;

type GiTab = "overview" | "characters" | "world";
const GI_TAB_ORDER: readonly GiTab[] = ["overview", "characters", "world"];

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
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[#131215]">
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
          className="h-7 w-7 object-contain"
        />
      </div>
    );
  }

  return (
    <div
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)]"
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

export function GenshinProfileView({
  profile,
  fallbackModes,
}: {
  profile: HoyoProfile;
  fallbackModes: EndgameModeEntry[];
}) {
  const [activeTab, setActiveTab] = useState<GiTab>("overview");
  const [cyclePeriod, setCyclePeriod] = useState<"current" | "previous">("current");
  const [elementFilter, setElementFilter] = useState<string>("All");
  const [rosterSearch, setRosterSearch] = useState("");
  const [visibleRosterCount, setVisibleRosterCount] = useState(36);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [loadedDetails, setLoadedDetails] = useState<Record<number, HoyoCharacter>>({});
  const [loadingDetailId, setLoadingDetailId] = useState<number | null>(null);
  const [detailErrors, setDetailErrors] = useState<Record<number, string>>({});
  const [expandedCycleId, setExpandedCycleId] = useState<string | null>(null);
  const [expandedOfferingsIds, setExpandedOfferingsIds] = useState<Record<number, boolean>>({});
  const [expandedSubAreaIds, setExpandedSubAreaIds] = useState<Record<number, boolean>>({});

  const allCharacters = useMemo(() => {
    const map = new Map<number, HoyoCharacter>();
    for (const c of profile.roster) map.set(c.id, loadedDetails[c.id] ?? c);
    for (const c of profile.showcase) {
      if (!map.has(c.id)) map.set(c.id, loadedDetails[c.id] ?? c);
    }
    return Array.from(map.values());
  }, [profile.roster, profile.showcase, loadedDetails]);

  const showcaseChars = useMemo(
    () => profile.showcase.slice(0, 8).map((c) => loadedDetails[c.id] ?? c),
    [profile.showcase, loadedDetails]
  );

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    return allCharacters.filter((c) => {
      if (
        elementFilter !== "All" &&
        c.element.toLowerCase() !== elementFilter.toLowerCase()
      ) {
        return false;
      }
      if (q && !c.name.toLowerCase().includes(q) && !c.role.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [allCharacters, elementFilter, rosterSearch]);

  useEffect(() => {
    setVisibleRosterCount(36);
  }, [elementFilter, rosterSearch]);

  const visibleRoster = useMemo(
    () => filteredRoster.slice(0, visibleRosterCount),
    [filteredRoster, visibleRosterCount]
  );

  const selectedChar =
    selectedId !== null
      ? allCharacters.find((c) => c.id === selectedId) ?? null
      : null;

  const selectedCv = useMemo(
    () => computeCharacterCv(selectedChar, "GenshinImpact"),
    [selectedChar]
  );

  const loadCharacterDetail = async (id: number) => {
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
        [id]: e instanceof Error ? e.message : "Could not load full build from HoYoLAB.",
      }));
    } finally {
      setLoadingDetailId((cur) => (cur === id ? null : cur));
    }
  };

  const handleSelectCharacter = (ch: HoyoCharacter) => {
    if (selectedId === ch.id) {
      setSelectedId(null);
      return;
    }
    setSelectedId(ch.id);
    const resolved = loadedDetails[ch.id] ?? ch;
    if (!resolved.detail_loaded) {
      void loadCharacterDetail(ch.id);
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

  const activeCycle =
    sourceCycles.find((c) => c.id === expandedCycleId) ?? null;

  const headerStats = profile.summary_stats.slice(0, 6).map((s) => ({
    label: s.label,
    value: s.value,
  }));

  const selectedPalette = selectedChar
    ? getGenshinElementPalette(selectedChar.element)
    : getGenshinElementPalette("Geo");

  const hasWorldOrTcg =
    profile.explorations.length > 0 || Boolean(profile.tcg);

  const tabOptions = useMemo(() => {
    const opts: { id: GiTab; label: string }[] = [
      { id: "overview", label: "Summary" },
      { id: "characters", label: `Characters (${allCharacters.length})` },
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

  const selectedDetailError =
    selectedChar !== null ? detailErrors[selectedChar.id] : undefined;

  const shortenStatLabel = (raw: string): string => {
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
  };

  const shortenArtifactSlot = (slot: number, slotName: string): string => {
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
  };

  const parseNumericStat = (raw: string): number => {
    const cleaned = raw.replace(/,/g, "").replace(/[%,+\s]/g, "");
    const n = Number.parseFloat(cleaned);
    return Number.isFinite(n) ? n : 0;
  };

  const formatStatBreakdownTitle = (st: HoyoCharacter["stats"][number]): string => {
    if (st.base && st.bonus && st.bonus !== "0" && st.bonus !== "+0") {
      const bonusStr =
        st.bonus.startsWith("+") || st.bonus.startsWith("-")
          ? st.bonus
          : `+${st.bonus}`;
      return `${st.name}: ${st.total} (${st.base} ${bonusStr})`;
    }
    return `${st.name}: ${st.total}`;
  };

  const renderCharacterInspector = () => {
    type CoreKpiEntry = {
      stat: HoyoCharacter["stats"][number];
      label: string;
      priority: number;
      tone: "crit" | "dmg" | "neutral";
    };

    const coreKpis: CoreKpiEntry[] = [];
    const secondaryStats: HoyoCharacter["stats"][number][] = [];

    if (selectedChar) {
      const charEl = selectedChar.element.trim().toLowerCase();
      for (const st of selectedChar.stats) {
        const lo = st.name.trim().toLowerCase();
        if (lo.includes("stamina")) continue;
        const num = parseNumericStat(st.total);
        if (num <= 0) continue;

        const critKind = classifyCritStat(st.name);
        if (critKind === "cr") {
          coreKpis.push({
            stat: st,
            label: "CRIT Rate",
            priority: 1,
            tone: "crit",
          });
        } else if (critKind === "cd") {
          coreKpis.push({
            stat: st,
            label: "CRIT DMG",
            priority: 2,
            tone: "crit",
          });
        } else if (lo === "atk" || lo === "attack") {
          coreKpis.push({
            stat: st,
            label: "ATK",
            priority: 3,
            tone: "neutral",
          });
        } else if (lo === "max hp" || lo === "hp") {
          coreKpis.push({
            stat: st,
            label: "Max HP",
            priority: 4,
            tone: "neutral",
          });
        } else if (/\bdmg(\s+bonus)?$/i.test(lo)) {
          const matchesOwnElement = charEl.length > 0 && lo.includes(charEl);
          coreKpis.push({
            stat: st,
            label: shortenStatLabel(st.name),
            priority: matchesOwnElement ? 5 : 5.5,
            tone: "dmg",
          });
        } else if (lo === "energy recharge" || lo === "er") {
          coreKpis.push({
            stat: st,
            label: "ER",
            priority: 6,
            tone: "neutral",
          });
        } else if (lo === "elemental mastery" || lo === "em") {
          coreKpis.push({
            stat: st,
            label: "EM",
            priority: 7,
            tone: "neutral",
          });
        } else {
          secondaryStats.push(st);
        }
      }
      coreKpis.sort((a, b) => a.priority - b.priority);
      if (coreKpis.length % 4 === 3 && secondaryStats.length > 0) {
        const promoted = secondaryStats.shift()!;
        coreKpis.push({
          stat: promoted,
          label: shortenStatLabel(promoted.name),
          priority: 99,
          tone: "neutral",
        });
      }
    }

    const sortedGear = selectedChar
      ? [...selectedChar.gear].sort((a, b) => a.slot - b.slot)
      : [];
    const combatSkills = selectedChar ? selectedChar.skills.slice(0, 3) : [];
    const hasWeaponOrSkills = Boolean(
      selectedChar && (selectedChar.weapon || combatSkills.length > 0)
    );
    const hasTotalCv =
      selectedCv.totalSubstatCv > 0 || selectedCv.totalMainStatCv > 0;
    const totalCvColor = cvTierColor(selectedCv.tier);
    const totalCvLabel = cvTierLabel(selectedCv.tier);

    return (
      <InspectorDrawer
        open={Boolean(selectedChar)}
        title={selectedChar?.name ?? ""}
        subtitle={
          selectedChar
            ? `${selectedChar.element} · ${selectedChar.role}${
                selectedChar.friendship !== null
                  ? ` · Friendship ${selectedChar.friendship}`
                  : ""
              }`
            : undefined
        }
        accentColor={selectedPalette.cssVar}
        badge={
          selectedChar && (
            <span
              className="tabular-nums-ui rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold"
              style={
                selectedChar.rarity >= 5
                  ? {
                      color: "var(--gi-geo)",
                      backgroundColor:
                        "color-mix(in srgb, var(--gi-geo) 14%, transparent)",
                    }
                  : {
                      color: "var(--gi-electro)",
                      backgroundColor:
                        "color-mix(in srgb, var(--gi-electro) 14%, transparent)",
                    }
              }
            >
              {selectedChar.rarity_label || `${selectedChar.rarity}★`}
            </span>
          )
        }
        onClose={() => setSelectedId(null)}
      >
        {selectedChar && (
          <div className="relative">
            {loadingDetailId === selectedChar.id && (
              <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-4 py-2 text-[11.5px] text-[var(--text-muted)]">
                <Loader2
                  aria-hidden="true"
                  className="h-3.5 w-3.5 animate-spin"
                />
                <span>Loading full build from HoYoLAB…</span>
              </div>
            )}

            {selectedDetailError && loadingDetailId !== selectedChar.id && (
              <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-4 py-2 text-[11.5px] text-[var(--text-muted)]">
                <span className="truncate">{selectedDetailError}</span>
                <button
                  type="button"
                  onClick={() => void loadCharacterDetail(selectedChar.id)}
                  className="btn-press inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <RefreshCw aria-hidden="true" className="h-3 w-3" />
                  <span>Retry</span>
                </button>
              </div>
            )}

            {/* Band 1 — Hero Portrait Stage + Priority Combat KPIs + Weapon & Talents */}
            <div className="grid grid-cols-1 lg:grid-cols-12 border-b border-[var(--border-hairline)]">
              {/* Left Portrait Stage */}
              <div
                className="relative min-h-[200px] lg:min-h-[240px] lg:col-span-3 overflow-hidden bg-[#131215] border-b lg:border-b-0 lg:border-r border-[var(--border-hairline)]"
                style={{
                  background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${selectedPalette.bright} 28%, transparent), #131215 74%)`,
                }}
              >
                <div
                  aria-hidden="true"
                  className="chrome-dither pointer-events-none absolute inset-0 opacity-35"
                  style={{
                    backgroundPosition: `${(selectedChar.id * 73) % 240}px ${(selectedChar.id * 131) % 240}px`,
                  }}
                />
                <PortraitFrame
                  src={selectedChar.portrait_url || selectedChar.icon_url}
                  fallbackSrc={selectedChar.icon_url}
                  alt={selectedChar.name}
                  variant="bust"
                  focalPosition={getGenshinPortraitFocal(selectedChar.id)}
                  scrim={false}
                  accentColor={selectedPalette.bright}
                  className="!absolute inset-0 z-10 h-full w-full !bg-transparent"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-20 bg-gradient-to-t from-[#131215]/92 via-[#131215]/46 to-transparent"
                />
                <div className="absolute inset-x-2.5 bottom-2.5 z-20 flex flex-wrap items-center justify-between gap-1.5">
                  <span className="tabular-nums-ui inline-flex items-center gap-1.5 rounded-md bg-[#131215]/78 px-2 py-1 text-[11px] font-semibold text-[#ece7df] ring-1 ring-white/10 backdrop-blur-[4px]">
                    <GenshinElementIcon
                      element={selectedChar.element}
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: selectedPalette.bright }}
                    />
                    <span>Lv. {selectedChar.level}</span>
                  </span>
                  <span
                    className="tabular-nums-ui inline-flex items-center gap-1.5 rounded-md bg-[#131215]/78 px-2 py-1 text-[11px] font-semibold ring-1 ring-white/10 backdrop-blur-[4px]"
                    style={{ color: selectedPalette.bright }}
                    title={`Constellation ${selectedChar.rank} of 6`}
                  >
                    <span
                      aria-hidden="true"
                      className="inline-block h-[6px] w-[6px] rotate-45 rounded-[1px]"
                      style={
                        selectedChar.rank > 0
                          ? {
                              backgroundColor: selectedPalette.bright,
                              boxShadow: `0 0 6px color-mix(in srgb, ${selectedPalette.bright} 55%, transparent)`,
                            }
                          : { border: "1px solid rgba(236, 231, 223, 0.35)" }
                      }
                    />
                    <span>C{selectedChar.rank}</span>
                  </span>
                </div>
              </div>

              {/* Right Priority Telemetry */}
              <div className="lg:col-span-9 p-4 space-y-3.5">
                {coreKpis.length > 0 && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {coreKpis.map(({ stat, label, tone }) => (
                        <div
                          key={stat.name}
                          title={formatStatBreakdownTitle(stat)}
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-3 py-2"
                          style={
                            tone === "crit"
                              ? {
                                  background: `linear-gradient(135deg, color-mix(in srgb, var(--gi-geo) 11%, var(--bg-recessed)), color-mix(in srgb, ${selectedPalette.cssVar} 6%, var(--bg-recessed)))`,
                                  borderColor:
                                    "color-mix(in srgb, var(--gi-geo) 24%, var(--border-subtle))",
                                }
                              : tone === "dmg"
                              ? {
                                  borderColor: `color-mix(in srgb, ${selectedPalette.cssVar} 22%, var(--border-subtle))`,
                                }
                              : undefined
                          }
                        >
                          <div
                            className={cn(
                              "text-[10.5px] font-medium truncate",
                              tone === "crit"
                                ? "text-[var(--text-secondary)]"
                                : "text-[var(--text-muted)]"
                            )}
                          >
                            {label}
                          </div>
                          <div
                            className="font-display tabular-nums-ui mt-0.5 text-[17px] font-semibold leading-tight"
                            style={{
                              color:
                                tone === "crit"
                                  ? "var(--gi-geo)"
                                  : tone === "dmg"
                                  ? selectedPalette.cssVar
                                  : "var(--text-primary)",
                            }}
                          >
                            {stat.total}
                          </div>
                        </div>
                      ))}
                    </div>

                    {secondaryStats.length > 0 && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-0.5 text-[11px] text-[var(--text-muted)]">
                        {secondaryStats.map((st) => (
                          <span
                            key={st.name}
                            title={formatStatBreakdownTitle(st)}
                            className="inline-flex items-baseline gap-1.5"
                          >
                            <span className="text-[var(--text-subtle)]">
                              {shortenStatLabel(st.name)}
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

                {hasWeaponOrSkills && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    {selectedChar.weapon && (
                      <div
                        className={cn(
                          "flex items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-2.5",
                          combatSkills.length > 0
                            ? "sm:col-span-7"
                            : "sm:col-span-12"
                        )}
                      >
                        <div
                          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-icon-well)] p-1"
                          style={
                            selectedChar.weapon.rarity >= 5
                              ? {
                                  background:
                                    "radial-gradient(circle at 50% 65%, color-mix(in srgb, var(--gi-geo) 20%, transparent), var(--bg-icon-well) 74%)",
                                }
                              : selectedChar.weapon.rarity === 4
                              ? {
                                  background:
                                    "radial-gradient(circle at 50% 65%, color-mix(in srgb, var(--gi-electro) 18%, transparent), var(--bg-icon-well) 74%)",
                                }
                              : undefined
                          }
                        >
                          <SafeIcon
                            src={selectedChar.weapon.icon_url}
                            alt={selectedChar.weapon.name}
                            className="h-full w-full"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className="text-[13px] font-semibold text-[var(--text-primary)] truncate"
                              title={selectedChar.weapon.name}
                            >
                              {selectedChar.weapon.name}
                            </span>
                            <span className="tabular-nums-ui shrink-0 rounded-md bg-[var(--gi-geo)]/14 px-2 py-0.5 text-[10.5px] font-semibold text-[var(--gi-geo)]">
                              Lv. {selectedChar.weapon.level} · R
                              {selectedChar.weapon.refinement}
                            </span>
                          </div>
                          <div className="tabular-nums-ui mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11.5px] text-[var(--text-muted)]">
                            {selectedChar.weapon.main_stat && (
                              <span>
                                {shortenStatLabel(
                                  selectedChar.weapon.main_stat.name
                                )}{" "}
                                <strong className="font-semibold text-[var(--text-primary)]">
                                  {selectedChar.weapon.main_stat.value}
                                </strong>
                              </span>
                            )}
                            {selectedChar.weapon.sub_stat && (
                              <span>
                                {shortenStatLabel(
                                  selectedChar.weapon.sub_stat.name
                                )}{" "}
                                <strong className="font-semibold text-[var(--text-secondary)]">
                                  {selectedChar.weapon.sub_stat.value}
                                </strong>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {combatSkills.length > 0 && (
                      <div
                        className={cn(
                          "grid grid-cols-3 gap-1.5",
                          selectedChar.weapon
                            ? "sm:col-span-5"
                            : "sm:col-span-12"
                        )}
                      >
                        {combatSkills.map((sk) => {
                          const isCrowned = sk.level >= 10;
                          return (
                            <div
                              key={`${sk.kind}-${sk.name}`}
                              title={`${sk.name} · ${sk.display_level}`}
                              className="flex flex-col items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-2 py-2 text-center"
                              style={
                                isCrowned
                                  ? {
                                      borderColor:
                                        "color-mix(in srgb, var(--gi-geo) 28%, var(--border-subtle))",
                                      backgroundColor:
                                        "color-mix(in srgb, var(--gi-geo) 7%, var(--bg-recessed))",
                                    }
                                  : undefined
                              }
                            >
                              <div className="max-w-full truncate text-[10.5px] font-medium text-[var(--text-muted)]">
                                {sk.kind}
                              </div>
                              <div
                                className="font-display tabular-nums-ui mt-0.5 text-[17px] font-bold leading-tight"
                                style={{
                                  color: isCrowned
                                    ? "var(--gi-geo)"
                                    : "var(--text-primary)",
                                }}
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
            </div>

            {/* Band 2 — Artifacts 5-Piece Matrix + Set Bonuses & CV Rating */}
            <div className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    Artifacts
                  </span>
                  {selectedChar.set_bonuses.map((sb) => {
                    const activePc =
                      sb.count >= 4 ? 4 : sb.count >= 2 ? 2 : sb.count;
                    return (
                      <span
                        key={sb.name}
                        title={
                          sb.desc
                            ? `${sb.name} (${sb.count} equipped) — ${sb.desc}`
                            : `${sb.name} (${sb.count} equipped)`
                        }
                        className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]"
                      >
                        <span className="truncate max-w-[220px]">{sb.name}</span>
                        <span className="tabular-nums-ui shrink-0 font-semibold text-[var(--gi-geo)]">
                          {activePc}pc
                        </span>
                      </span>
                    );
                  })}
                </div>

                {hasTotalCv && (
                  <span
                    className="tabular-nums-ui inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-semibold"
                    style={{
                      color: totalCvColor,
                      backgroundColor: `color-mix(in srgb, ${totalCvColor} 12%, var(--bg-elevated))`,
                      boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${totalCvColor} 26%, transparent)`,
                    }}
                    title={`Artifact substat Crit Value (2×CR + CD)${
                      selectedCv.totalMainStatCv > 0
                        ? ` · +${selectedCv.totalMainStatCv.toFixed(1)} from circlet main stat`
                        : ""
                    }`}
                  >
                    <span>{selectedCv.totalSubstatCv.toFixed(1)} CV</span>
                    {totalCvLabel && (
                      <span className="font-medium opacity-85">
                        · {totalCvLabel}
                      </span>
                    )}
                  </span>
                )}
              </div>

              {sortedGear.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
                  {sortedGear.map((piece) => {
                    const pCv = selectedCv.bySlot[piece.slot];
                    const slotShort = shortenArtifactSlot(
                      piece.slot,
                      piece.slot_name
                    );
                    return (
                      <div
                        key={`${piece.slot}-${piece.name}`}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-3 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-icon-well)] p-1">
                              <SafeIcon
                                src={piece.icon_url}
                                alt={slotShort}
                                className="h-full w-full"
                              />
                            </div>
                            <div className="min-w-0">
                              <div
                                className="text-[10.5px] font-medium text-[var(--text-muted)] truncate"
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
                                <div className="tabular-nums-ui text-[12px] font-semibold text-[var(--text-primary)] truncate">
                                  <span>
                                    {shortenStatLabel(piece.main_stat.name)}
                                  </span>{" "}
                                  <span className="text-[var(--gi-geo)]">
                                    {piece.main_stat.value}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                            {pCv && pCv.substatCv > 0 && (
                              <span
                                className="tabular-nums-ui rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold leading-none"
                                style={{
                                  color: cvTierColor(pCv.tier),
                                  backgroundColor: `color-mix(in srgb, ${cvTierColor(
                                    pCv.tier
                                  )} 12%, transparent)`,
                                }}
                                title="Piece substat Crit Value (2×CR + CD)"
                              >
                                {pCv.substatCv.toFixed(1)} CV
                              </span>
                            )}
                            <span className="tabular-nums-ui rounded-md bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] font-medium leading-none text-[var(--text-muted)]">
                              +{piece.level}
                            </span>
                          </div>
                        </div>

                        {piece.sub_stats.length > 0 && (
                          <div className="grid grid-cols-2 gap-x-3 gap-y-1 border-t border-[var(--border-subtle)] pt-2 text-[11.5px]">
                            {piece.sub_stats.map((sub, si) => {
                              const isCrit =
                                classifyCritStat(sub.name) !== null;
                              const shortSub = shortenStatLabel(sub.name);
                              return (
                                <div
                                  key={`${sub.name}-${si}`}
                                  title={
                                    sub.rolls && sub.rolls > 1
                                      ? `${sub.name} ${sub.value} (${sub.rolls} rolls)`
                                      : `${sub.name} ${sub.value}`
                                  }
                                  className="flex items-baseline justify-between gap-1.5 min-w-0"
                                >
                                  <span
                                    className={cn(
                                      "inline-flex items-center gap-1 min-w-0 whitespace-nowrap",
                                      isCrit
                                        ? "font-medium text-[var(--text-primary)]"
                                        : "text-[var(--text-muted)]"
                                    )}
                                  >
                                    {isCrit && (
                                      <span
                                        aria-hidden="true"
                                        className="inline-block h-1 w-1 shrink-0 rounded-full bg-[var(--gi-geo)]"
                                      />
                                    )}
                                    <span className="truncate">{shortSub}</span>
                                  </span>
                                  <span
                                    className={cn(
                                      "tabular-nums-ui shrink-0",
                                      isCrit
                                        ? "font-semibold text-[var(--text-primary)]"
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
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-3.5 py-4 text-[12px] text-[var(--text-muted)]">
                  {loadingDetailId === selectedChar.id
                    ? "Fetching artifacts & constellation nodes…"
                    : selectedDetailError
                    ? "Build details could not be loaded right now."
                    : "No artifacts equipped on this character."}
                </div>
              )}
            </div>

            {/* Band 3 — Compact Constellation Strip */}
            {selectedChar.ranks.length > 0 && (
              <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)]/50 px-4 py-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    Constellations
                  </span>
                  <span
                    className="tabular-nums-ui text-[11px] font-medium"
                    style={{
                      color:
                        selectedChar.rank > 0
                          ? selectedPalette.cssVar
                          : "var(--text-muted)",
                    }}
                  >
                    {selectedChar.rank}/6 unlocked
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5">
                  {selectedChar.ranks.map((rn) => (
                    <div
                      key={rn.pos}
                      title={`${rn.name}${rn.desc ? ` — ${rn.desc}` : ""}`}
                      className={cn(
                        "flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] min-w-0",
                        rn.unlocked
                          ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-recessed)] text-[var(--text-muted)] opacity-55"
                      )}
                      style={
                        rn.unlocked
                          ? {
                              borderColor: `color-mix(in srgb, ${selectedPalette.cssVar} 30%, var(--border-hairline))`,
                            }
                          : undefined
                      }
                    >
                      <span
                        aria-hidden="true"
                        className="inline-block h-[6px] w-[6px] shrink-0 rotate-45 rounded-[1px]"
                        style={
                          rn.unlocked
                            ? {
                                backgroundColor: selectedPalette.cssVar,
                                boxShadow: `0 0 6px color-mix(in srgb, ${selectedPalette.cssVar} 45%, transparent)`,
                              }
                            : { border: "1px solid var(--border-strong)" }
                        }
                      />
                      <span
                        className="tabular-nums-ui shrink-0 font-semibold"
                        style={{
                          color: rn.unlocked
                            ? selectedPalette.cssVar
                            : undefined,
                        }}
                      >
                        C{rn.pos}
                      </span>
                      <span
                        className={cn(
                          "truncate",
                          rn.unlocked
                            ? "text-[var(--text-secondary)]"
                            : "text-[var(--text-subtle)]"
                        )}
                      >
                        {rn.name}
                      </span>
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

  return (
    <div className="mt-4 space-y-5">
      {/* 1. Teyvat Adventurer's Chronicle Header */}
      <DossierHeaderShell
        name={profile.player.nickname}
        uid={profile.player.uid}
        avatarUrl={profile.player.avatar_url}
        avatarShape="circle"
        accentColor="var(--gi-geo)"
        backdropUrl={profile.player.banner_url || undefined}
        backdropFit="banner"
        badges={
          <>
            <span className="tabular-nums-ui rounded-md bg-[var(--gi-geo)]/15 px-2 py-0.5 text-[11px] font-medium text-[var(--gi-geo)]">
              AR {profile.player.level}
            </span>
            {profile.player.world_level !== null && (
              <span className="tabular-nums-ui rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                WL {profile.player.world_level}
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
            onClick={() => openProfileExternal(`https://enka.network/u/${profile.player.uid}/`)}
            className="btn-press inline-flex h-7 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <span>Enka.Network</span>
            <ExternalLink aria-hidden="true" className="h-3 w-3" />
          </button>
        }
        stats={headerStats}
      />

      {/* Profile Sub-navigation */}
      <SegmentedControl
        variant="underline"
        accentColor="var(--gi-geo)"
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
            {/* Endgame & Cycles with Current / Previous toggle */}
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
                                getDistinctSubtitle(st.name, st.boss_name) ||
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
                                  <span
                                    aria-hidden="true"
                                    className="block h-[2px] w-full shrink-0"
                                    style={{
                                      background:
                                        "linear-gradient(90deg, var(--gi-pyro), var(--gi-geo))",
                                      opacity: 0.88,
                                    }}
                                  />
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
                                        <span className="tabular-nums-ui shrink-0 rounded-md bg-[var(--gi-geo)]/14 px-2 py-0.5 text-[11.5px] font-semibold text-[var(--gi-geo)]">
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
                          activeCycle.stages.some((st) => st.sides.length >= 2) ? (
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
                                            members={toGiSquadMembers(side.avatars)}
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
                              const isArcana = st.name.startsWith("Arcana");
                              const isStella =
                                st.rating.includes("★") ||
                                st.rating.toLowerCase().includes("stella");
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
                                          "tabular-nums-ui shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold",
                                          isStella
                                            ? "bg-[var(--gi-geo)]/14 text-[var(--gi-geo)]"
                                            : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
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

            {/* Monthly Traveler's Diary Ledger */}
            {profile.ledger && (
              <HoyoMonthlyLedgerCard
                ledger={profile.ledger}
                accentColor="var(--gi-geo)"
              />
            )}

            {/* Featured Character Showcase */}
            {showcaseChars.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
                    Character showcase
                  </h3>
                  {allCharacters.length > showcaseChars.length && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("characters");
                        setSelectedId(null);
                      }}
                      className="btn-press inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <span>View all {allCharacters.length}</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {showcaseChars.map((ch) => {
                    const pal = getGenshinElementPalette(ch.element);
                    const isSelected = selectedId === ch.id;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => handleSelectCharacter(ch)}
                        style={getInteractiveCardStyle(pal.cssVar, isSelected)}
                        className="surface-card group relative flex flex-col overflow-hidden rounded-xl text-left"
                      >
                        <div
                          className="relative h-[228px] w-full overflow-hidden bg-[#131215]"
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
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[2px]"
                            style={{ backgroundColor: pal.bright }}
                          />
                          <PortraitFrame
                            src={ch.portrait_url || ch.icon_url}
                            fallbackSrc={ch.icon_url}
                            alt={ch.name}
                            variant="bust"
                            focalPosition={getGenshinPortraitFocal(ch.id)}
                            accentColor={pal.bright}
                            hoverScale
                            className="relative z-10 h-full w-full !bg-transparent"
                          />
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-24 bg-gradient-to-t from-[#131215]/92 via-[#131215]/42 to-transparent"
                          />
                          <div className="absolute inset-x-2 top-2 z-20 flex items-center justify-between gap-1.5">
                            <span className="inline-flex items-center gap-1 rounded bg-[#131215]/88 px-1.5 py-0.5 text-[10px] font-medium text-[#ece7df] ring-1 ring-white/10">
                              <GenshinElementIcon
                                element={ch.element}
                                className="h-3 w-3 shrink-0"
                                style={{ color: pal.bright }}
                              />
                              <span>{ch.element || pal.label}</span>
                            </span>
                            <span className="tabular-nums-ui rounded bg-[#131215]/82 px-1.5 py-0.5 text-[10px] font-medium text-[#ece7df] ring-1 ring-white/10">
                              Lv. {ch.level}
                            </span>
                          </div>
                          <div className="absolute inset-x-3 bottom-2.5 z-20">
                            <div className="font-display text-[16px] font-semibold leading-tight text-[#ece7df] truncate">
                              {ch.name}
                            </div>
                            <div className="mt-1">
                              <ProgressionPips
                                count={ch.rank}
                                max={6}
                                shape="diamond"
                                color={pal.bright}
                                label={`C${ch.rank}`}
                                onPhoto
                                compact
                              />
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-3 py-2 text-[11px]">
                          <div className="flex items-center gap-2 min-w-0">
                            {ch.weapon?.icon_url && (
                              <SafeIcon
                                src={ch.weapon.icon_url}
                                alt={ch.weapon.name}
                                fit="contain"
                                className="h-5 w-5 shrink-0 rounded bg-[var(--bg-icon-well)] p-0.5"
                              />
                            )}
                            <span className="truncate text-[var(--text-secondary)]">
                              {ch.weapon ? ch.weapon.name : ch.role || ch.element}
                            </span>
                          </div>
                          {ch.weapon && (
                            <span className="tabular-nums-ui shrink-0 text-[10.5px] font-semibold text-[var(--gi-geo)]">
                              R{ch.weapon.refinement}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {renderCharacterInspector()}
              </section>
            )}
          </>
        )}

        {effectiveTab === "characters" && (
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
                  placeholder="Search characters…"
                  aria-label="Search Genshin characters"
                  className="h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] pl-8 pr-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] focus:border-[var(--border-strong)]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {GI_ELEMENTS.map((el) => {
                  const active = elementFilter === el;
                  const pal = el === "All" ? null : getGenshinElementPalette(el);
                  return (
                    <button
                      key={el}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setElementFilter(el)}
                      className={cn(
                        "btn-press inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] transition-[background-color,color] duration-150",
                        active
                          ? "bg-[var(--bg-hover)] font-medium text-[var(--text-primary)]"
                          : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                      )}
                    >
                      {pal && (
                        <GenshinElementIcon
                          element={el}
                          className="h-3 w-3 shrink-0"
                          style={{ color: pal.cssVar }}
                        />
                      )}
                      <span>{el}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {renderCharacterInspector()}

            {filteredRoster.length > 0 ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
                  {visibleRoster.map((ch) => {
                  const pal = getGenshinElementPalette(ch.element);
                  const isSelected = selectedId === ch.id;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      aria-pressed={isSelected}
                      title={
                        ch.weapon
                          ? `${ch.name} · ${ch.weapon.name} R${ch.weapon.refinement}`
                          : ch.name
                      }
                      onClick={() => handleSelectCharacter(ch)}
                      style={getInteractiveCardStyle(pal.cssVar, isSelected)}
                      className="surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl text-left"
                    >
                      <div
                        className="relative aspect-[3/3.5] w-full overflow-hidden bg-[#131215]"
                        style={{
                          background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${pal.bright} 20%, transparent), #131215 76%)`,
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
                          focalPosition={getGenshinPortraitFocal(ch.id)}
                          scrim={false}
                          accentColor={pal.bright}
                          hoverScale
                          className="relative z-10 h-full w-full !bg-transparent"
                        />
                        <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex items-center justify-between gap-1">
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#131215]/88 ring-1 ring-white/12">
                            <GenshinElementIcon
                              element={ch.element}
                              className="h-3.5 w-3.5"
                              style={{ color: pal.bright }}
                            />
                          </span>
                          <span
                            className="tabular-nums-ui rounded bg-[#131215]/88 px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-white/10"
                            style={{ color: pal.bright }}
                          >
                            C{ch.rank}
                          </span>
                        </div>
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
                            <GenshinElementIcon
                              element={ch.element}
                              className="h-3 w-3 shrink-0"
                              style={{ color: pal.cssVar }}
                            />
                            <span className="truncate">{ch.element || pal.label}</span>
                          </span>
                          <span className="tabular-nums-ui shrink-0 text-[var(--text-subtle)]">
                            {ch.role || `${ch.rarity}★`}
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
                      Showing {visibleRoster.length} of {filteredRoster.length} characters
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
                <span>No characters match the current filters.</span>
                <button
                  type="button"
                  onClick={() => {
                    setElementFilter("All");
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

        {effectiveTab === "world" && (
          <>
            {/* Genius Invokation TCG */}
            {profile.tcg && (
              <section className="surface-card rounded-xl overflow-hidden">
                <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
                  <div className="lg:col-span-4 p-4 flex flex-col justify-between gap-2">
                    <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                      Genius Invokation TCG
                    </div>
                    <div>
                      <div className="font-display tabular-nums-ui text-[26px] font-semibold leading-none text-[var(--gi-geo)]">
                        Lv. {profile.tcg.level}
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                        Player level
                      </div>
                    </div>
                  </div>

                  <div
                    className={cn(
                      "p-4 space-y-3",
                      profile.tcg.covers.length > 0 ? "lg:col-span-5" : "lg:col-span-8"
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
                          ? Math.min(100, Math.round((row.gained / row.total) * 100))
                          : 0;
                      return (
                        <div key={row.label} className="space-y-1">
                          <div className="flex items-baseline justify-between text-[11.5px]">
                            <span className="text-[var(--text-secondary)]">{row.label}</span>
                            <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                              {row.gained}
                              {row.total > 0 && (
                                <span className="text-[var(--text-muted)]"> / {row.total}</span>
                              )}
                            </span>
                          </div>
                          <div
                            role="progressbar"
                            aria-label={row.label}
                            aria-valuenow={row.gained}
                            aria-valuemin={0}
                            aria-valuemax={row.total}
                            className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]"
                          >
                            <div
                              className="h-full rounded-full bg-[var(--gi-geo)] transition-[width] duration-300"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {profile.tcg.covers.length > 0 && (
                    <div className="lg:col-span-3 p-4 flex items-center gap-2">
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

            {/* World Exploration Ledger + Oculi */}
            {profile.explorations.length > 0 && (
              <section className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-secondary)]">
                    <Compass aria-hidden="true" className="h-3.5 w-3.5 text-[var(--gi-geo)]" />
                    <span>World exploration</span>
                  </h3>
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

                  const renderRegionCard = (exp: (typeof profile.explorations)[number], isCompact: boolean) => {
                    const done = exp.percent >= 99.9;
                    const regionAccent = getRegionAccent(exp.name);
                    const accentBarColor = done ? "var(--tone-success)" : regionAccent;
                    const offeringsExpanded = Boolean(expandedOfferingsIds[exp.id]);
                    const subAreasExpanded = Boolean(expandedSubAreaIds[exp.id]);
                    const offeringCap = 3;
                    const visibleOfferings = offeringsExpanded
                      ? exp.offerings
                      : exp.offerings.slice(0, offeringCap);
                    const showReputation =
                      exp.level !== null &&
                      exp.region_type.toLowerCase() === "reputation";
                    const fallbackIcon = exp.offerings.find((o) => Boolean(o.icon_url))?.icon_url ?? null;

                    return (
                      <div
                        key={exp.id}
                        className="surface-card flex flex-col overflow-hidden rounded-xl"
                        style={{
                          backgroundImage: `radial-gradient(180px 70px at 100% 0%, color-mix(in srgb, ${regionAccent} 12%, transparent), transparent 72%)`,
                        }}
                      >
                        <div
                          aria-hidden="true"
                          className="h-[2px] w-full shrink-0"
                          style={{ backgroundColor: accentBarColor }}
                        />

                        <div className={cn("space-y-2.5", isCompact ? "p-3.5" : "p-4 pb-3")}>
                          <div className="flex items-center justify-between gap-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <RegionEmblem
                                src={exp.icon_url}
                                fallbackIconUrl={fallbackIcon}
                                name={exp.name}
                                accent={regionAccent}
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="font-display text-[14.5px] font-semibold leading-tight text-[var(--text-primary)] truncate">
                                    {exp.name}
                                  </span>
                                  {showReputation && (
                                    <span className="tabular-nums-ui shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                                      Rep Lv. {exp.level}
                                    </span>
                                  )}
                                </div>
                                {isCompact && exp.offerings.length === 1 && (
                                  <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-[var(--text-muted)] truncate">
                                    <span className="truncate">{exp.offerings[0].name}</span>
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
                              className="font-display tabular-nums-ui shrink-0 text-[17px] font-semibold leading-none"
                              style={{ color: accentBarColor }}
                            >
                              {exp.percent.toFixed(exp.percent % 1 === 0 ? 0 : 1)}%
                            </span>
                          </div>

                          <div
                            role="progressbar"
                            aria-label={`${exp.name} exploration`}
                            aria-valuenow={Math.round(exp.percent)}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]"
                          >
                            <div
                              className="h-full rounded-full transition-[width] duration-300"
                              style={{
                                width: `${Math.min(100, exp.percent)}%`,
                                backgroundColor: accentBarColor,
                              }}
                            />
                          </div>
                        </div>

                        {!isCompact && exp.offerings.length > 0 && (
                          <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-recessed)]/55 px-4 py-2.5 space-y-1.5">
                            <div className="divide-y divide-[var(--border-subtle)]/70">
                              {visibleOfferings.map((off, idx) => (
                                <div
                                  key={`${exp.id}-${off.name}-${idx}`}
                                  className={cn(
                                    "flex items-center justify-between gap-2.5 py-1.5 first:pt-0.5 last:pb-0.5 text-[11.5px]",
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
                                      "tabular-nums-ui shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-semibold",
                                      off.level === 0
                                        ? "bg-[var(--bg-elevated)] text-[var(--text-subtle)]"
                                        : ""
                                    )}
                                    style={
                                      off.level > 0
                                        ? {
                                            color: regionAccent,
                                            backgroundColor: `color-mix(in srgb, ${regionAccent} 14%, transparent)`,
                                          }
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
                                className="btn-press inline-flex items-center gap-1 pt-0.5 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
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
                              className="mt-auto flex w-full items-center justify-between border-t border-[var(--border-hairline)] px-4 py-2 text-[11px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                            >
                              <span className="tabular-nums-ui">
                                {exp.sub_areas.length}{" "}
                                {exp.sub_areas.length === 1 ? "sub-area" : "sub-areas"}
                              </span>
                              <ChevronDown
                                aria-hidden="true"
                                className={cn(
                                  "h-3.5 w-3.5 transition-transform duration-200",
                                  subAreasExpanded && "rotate-180"
                                )}
                              />
                            </button>

                            <div
                              className="collapsible-grid"
                              data-open={subAreasExpanded ? "true" : "false"}
                            >
                              <div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 border-t border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-3">
                                  {exp.sub_areas.map((z, idx) => {
                                    const subPct = Math.min(100, z.percent);
                                    const subDone = subPct >= 99.9;
                                    return (
                                      <div
                                        key={`${exp.id}-${z.name}-${idx}`}
                                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 space-y-1.5"
                                      >
                                        <div className="flex items-center justify-between gap-2 text-[11px]">
                                          <span
                                            className="truncate text-[var(--text-secondary)]"
                                            title={z.name}
                                          >
                                            {z.name}
                                          </span>
                                          <span
                                            className="tabular-nums-ui shrink-0 font-medium"
                                            style={{
                                              color: subDone
                                                ? "var(--tone-success)"
                                                : "var(--text-primary)",
                                            }}
                                          >
                                            {subPct.toFixed(subPct % 1 === 0 ? 0 : 1)}%
                                          </span>
                                        </div>
                                        <div className="h-[3px] w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                                          <div
                                            className="h-full rounded-full transition-[width] duration-300"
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
                            </div>
                          </>
                        )}
                      </div>
                    );
                  };

                  return (
                    <div className="space-y-4">
                      {majorRegions.length > 0 && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
                          {majorRegions.map((exp) => renderRegionCard(exp, false))}
                        </div>
                      )}
                      {specialRealms.length > 0 && (
                        <div className="space-y-2">
                          <div className="text-[11.5px] font-medium text-[var(--text-muted)]">
                            Special realms &amp; regions
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                            {specialRealms.map((exp) => renderRegionCard(exp, true))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </section>
            )}
          </>
        )}
      </ProfileTabPanel>
    </div>
  );
}
