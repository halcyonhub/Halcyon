import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import NumberFlow from "@number-flow/react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  ArrowUpRight,
  Building,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Layers,
  RefreshCw,
  Shield,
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
  fetchNikkeCharacterDetail,
  type NikkeProfile,
  type NikkeUnit,
  type NikkeUnitDetailPatch,
} from "../../lib/tauri";
import { MaskedUid } from "../AccountConnectPrimitives";
import type { SelectOption } from "../HalcyonSelect";
import { PixelLoader } from "../PixelLoader";
import { SegmentedControl } from "../SegmentedControl";
import {
  AsciiHalftoneAccent,
  CORNER_DITHER_BR_MASK,
  CORNER_DITHER_TR_MASK,
  DossierMetricValue,
  FAST_NUMBER_SPIN_TIMING,
  InspectorPagerControls,
  PortraitFrame,
  ProfileDitherOverlay,
  ProfileTabPanel,
  ProfileTabs,
  RosterToolbar,
  getInteractiveCardStyle,
  getNikkeManufacturerPalette,
  hashProfileDitherOffset,
  useTabDirection,
  type ProfileTabOption,
  type RosterFilterGroup,
} from "./ProfilePrimitives";

const NIKKE_MANUF_OPTIONS = [
  { id: "Elysion", label: "Elysion", accent: "var(--nikke-elysion)" },
  { id: "Missilis", label: "Missilis", accent: "var(--nikke-missilis)" },
  { id: "Tetra", label: "Tetra", accent: "var(--nikke-tetra)" },
  { id: "Pilgrim", label: "Pilgrim", accent: "var(--nikke-pilgrim)" },
  { id: "Abnormal", label: "Abnormal", accent: "var(--nikke-abnormal)" },
];

const NIKKE_BURST_OPTIONS = [
  { id: "I", label: "I", accent: "var(--nikke-accent)" },
  { id: "II", label: "II", accent: "var(--nikke-accent)" },
  { id: "III", label: "III", accent: "var(--nikke-accent)" },
];

const NIKKE_OL_FILTER_OPTIONS = [
  { id: "full", label: "4/4 OL", accent: "#efd28d" },
  { id: "partial", label: "Has OL", accent: "var(--nikke-accent)" },
  { id: "none", label: "No OL", accent: "var(--text-muted)" },
];

type NikkeRosterSort = "combat" | "limit_break" | "rarity" | "name";

const NIKKE_SORT_OPTIONS: SelectOption[] = [
  { value: "combat", label: "Combat Power" },
  { value: "limit_break", label: "Limit Break" },
  { value: "rarity", label: "Rarity" },
  { value: "name", label: "A–Z" },
];

const NIKKE_ELEMENT_ORDER = ["Fire", "Water", "Wind", "Electric", "Iron"];
const NIKKE_WEAPON_ORDER = ["AR", "SMG", "SG", "SR", "MG", "RL"];

const OL_STAT_SPECS: ReadonlyArray<{
  key: string;
  label: string;
  match: RegExp;
}> = [
  { key: "max_ammo", label: "Max Ammo", match: /max\s*ammo|ammunition/i },
  { key: "elemental", label: "Elemental", match: /elemental/i },
  { key: "atk", label: "ATK", match: /\batk\b|attack/i },
  { key: "crit_dmg", label: "Crit DMG", match: /crit(?:ical)?\s*(?:dmg|damage)/i },
  { key: "crit_rate", label: "Crit Rate", match: /crit(?:ical)?\s*rate/i },
  { key: "charge_speed", label: "Charge Speed", match: /charge\s*(?:speed|time)/i },
  { key: "charge_dmg", label: "Charge DMG", match: /charge\s*(?:dmg|damage)/i },
  { key: "hit_rate", label: "Hit Rate", match: /hit\s*rate|accuracy/i },
];

function getNikkeElementAccent(el: string): string {
  const k = el.toLowerCase();
  if (k.includes("fire")) return "#d67d65";
  if (k.includes("water")) return "#6ea8cc";
  if (k.includes("wind")) return "#7ab896";
  if (k.includes("electric")) return "#b496d6";
  if (k.includes("iron")) return "#d6b46a";
  return "var(--nikke-accent)";
}

function getNikkeWeaponCode(weapon: string): string {
  const k = weapon.trim().toLowerCase();
  if (k === "ar" || k.includes("assault")) return "AR";
  if (k === "smg" || k.includes("submachine")) return "SMG";
  if (k === "sg" || k.includes("shotgun")) return "SG";
  if (k === "sr" || k.includes("sniper")) return "SR";
  if (k === "mg" || k.includes("machine")) return "MG";
  if (k === "rl" || k.includes("rocket")) return "RL";
  return weapon.trim();
}

function getNikkeRarityRank(rarity: string): number {
  const r = rarity.trim().toUpperCase();
  if (r === "SSR") return 3;
  if (r === "SR") return 2;
  if (r === "R") return 1;
  return 0;
}

function countOverloadPieces(unit: NikkeUnit): number {
  return unit.equipments.reduce((acc, eq) => acc + (eq.is_overload ? 1 : 0), 0);
}

function formatLimitBreakLabel(unit: NikkeUnit): string {
  if (unit.core_level > 0) return `Core +${unit.core_level}`;
  if (unit.limit_break >= 3) return "MLB";
  if (unit.limit_break > 0) return `★${unit.limit_break}`;
  return unit.rarity || "—";
}

type OlStatPriority = "core" | "meta" | "normal";

function classifyOlStatPriority(effectText: string): OlStatPriority {
  if (/elemental|\batk\b|attack|max\s*ammo|ammunition/i.test(effectText)) {
    return "core";
  }
  if (
    /crit(?:ical)?\s*(?:rate|dmg|damage)|charge\s*(?:speed|time)|hit\s*rate|accuracy/i.test(
      effectText
    )
  ) {
    return "meta";
  }
  return "normal";
}

interface NikkeOlStatAggregate {
  key: string;
  label: string;
  total: number;
  count: number;
  maxLv: number;
}

interface NikkeOverloadSummary {
  olPieceCount: number;
  maxRollCount: number;
  blueRollCount: number;
  totals: NikkeOlStatAggregate[];
}

function computeUnitOverloadSummary(
  unit: NikkeUnit | null,
  maxTotals = 5
): NikkeOverloadSummary {
  if (!unit) {
    return { olPieceCount: 0, maxRollCount: 0, blueRollCount: 0, totals: [] };
  }

  const olAgg = new Map<string, NikkeOlStatAggregate>();
  let olPieceCount = 0;
  let maxRollCount = 0;
  let blueRollCount = 0;

  for (const eq of unit.equipments) {
    if (eq.is_overload) olPieceCount += 1;
    eq.effects.forEach((ef, idx) => {
      const lv = eq.effect_levels?.[idx] ?? 0;
      if (lv >= 15) maxRollCount += 1;
      else if (lv >= 11) blueRollCount += 1;

      const valMatch = ef.match(/([+-]?\d+(?:\.\d+)?)\s*%/);
      if (!valMatch) return;
      const val = Math.abs(Number.parseFloat(valMatch[1]));
      if (!Number.isFinite(val) || val <= 0) return;

      const spec = OL_STAT_SPECS.find((s) => s.match.test(ef));
      if (!spec) return;

      const cur = olAgg.get(spec.key);
      if (cur) {
        cur.total += val;
        cur.count += 1;
        if (lv > cur.maxLv) cur.maxLv = lv;
      } else {
        olAgg.set(spec.key, {
          key: spec.key,
          label: spec.label,
          total: val,
          count: 1,
          maxLv: lv,
        });
      }
    });
  }

  const totals = Array.from(olAgg.values())
    .filter((s) => s.total > 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, maxTotals);

  return { olPieceCount, maxRollCount, blueRollCount, totals };
}

function buildNikkeDiscordSummary(
  unit: NikkeUnit | null,
  ol: NikkeOverloadSummary
): string | null {
  if (!unit) return null;
  const meta = [
    unit.manufacturer,
    unit.element,
    unit.burst ? `Burst ${unit.burst}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const lbStr = `★${unit.limit_break}${
    unit.core_level > 0 ? `+${unit.core_level}` : ""
  }`;
  const parts: string[] = [
    meta ? `${unit.name} (${meta})` : unit.name,
    `Lv.${unit.level}`,
    `${unit.combat.toLocaleString()} CP`,
    lbStr,
  ];
  if (
    unit.skill1_lv !== null ||
    unit.skill2_lv !== null ||
    unit.burst_lv !== null
  ) {
    parts.push(
      `Skills ${unit.skill1_lv ?? "?"}/${unit.skill2_lv ?? "?"}/${
        unit.burst_lv ?? "?"
      }`
    );
  }
  if (ol.olPieceCount > 0) {
    const totalsStr =
      ol.totals.length > 0
        ? ` (${ol.totals
            .slice(0, 4)
            .map((s) => `${s.label} +${s.total.toFixed(1)}%`)
            .join(", ")})`
        : "";
    parts.push(`OL ${ol.olPieceCount}/4${totalsStr}`);
  }
  if (unit.cube_name) {
    parts.push(
      `Cube: ${unit.cube_name}${unit.cube_level ? ` Lv.${unit.cube_level}` : ""}`
    );
  }
  if (
    unit.favorite_item_name ||
    unit.favorite_item_phase ||
    unit.favorite_item_level !== null
  ) {
    const dollLabel =
      unit.favorite_item_name ||
      (unit.favorite_item_phase ? "Favorite Item" : "Collection Doll");
    const dollMeta = [
      unit.favorite_item_rarity,
      unit.favorite_item_level !== null ? `Lv.${unit.favorite_item_level}` : "",
      unit.favorite_item_phase ? `Phase ${unit.favorite_item_phase}` : "",
    ]
      .filter(Boolean)
      .join(" ");
    parts.push(dollMeta ? `${dollLabel} (${dollMeta})` : dollLabel);
  }
  return parts.join(" · ");
}

function getOlAggregateColorClass(stat: NikkeOlStatAggregate): string {
  if (stat.maxLv >= 15) return "text-[#efd28d]";
  if (stat.maxLv >= 11) return "text-[#7eb5e6]";
  if (
    stat.key === "elemental" ||
    stat.key === "atk" ||
    stat.key === "max_ammo"
  ) {
    return "text-[#d6b46a]";
  }
  if (
    stat.key === "crit_rate" ||
    stat.key === "crit_dmg" ||
    stat.key === "charge_speed" ||
    stat.key === "hit_rate"
  ) {
    return "text-[#8fb89d]";
  }
  return "text-[var(--text-secondary)]";
}

type NikkeTab = "overview" | "roster";
const NIKKE_TAB_ORDER: readonly NikkeTab[] = ["overview", "roster"];
const ROSTER_PAGE_SIZE = 30;

function CompactMetricFlow({
  value,
  animated,
  className,
}: {
  value: number;
  animated: boolean;
  className?: string;
}) {
  if (value >= 1_000_000_000) {
    return (
      <NumberFlow
        value={Number((value / 1_000_000_000).toFixed(2))}
        suffix="B"
        format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }}
        animated={animated}
        spinTiming={FAST_NUMBER_SPIN_TIMING}
        className={className}
      />
    );
  }
  if (value >= 1_000_000) {
    return (
      <NumberFlow
        value={Number((value / 1_000_000).toFixed(2))}
        suffix="M"
        format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }}
        animated={animated}
        spinTiming={FAST_NUMBER_SPIN_TIMING}
        className={className}
      />
    );
  }
  if (value >= 100_000) {
    return (
      <NumberFlow
        value={Number((value / 1_000).toFixed(1))}
        suffix="K"
        format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
        animated={animated}
        spinTiming={FAST_NUMBER_SPIN_TIMING}
        className={className}
      />
    );
  }
  return (
    <NumberFlow
      value={value}
      animated={animated}
      spinTiming={FAST_NUMBER_SPIN_TIMING}
      className={className}
    />
  );
}

function mergeDetailPatch(
  unit: NikkeUnit,
  patch: NikkeUnitDetailPatch | undefined
): NikkeUnit {
  if (!patch) return unit;
  return {
    ...unit,
    bond_level: patch.bond_level ?? unit.bond_level,
    skill1_lv: patch.skill1_lv ?? unit.skill1_lv,
    skill2_lv: patch.skill2_lv ?? unit.skill2_lv,
    burst_lv: patch.burst_lv ?? unit.burst_lv,
    cube_name: patch.cube_name ?? unit.cube_name,
    cube_level: patch.cube_level ?? unit.cube_level,
    arena_combat: patch.arena_combat ?? unit.arena_combat,
    arena_cube_name: patch.arena_cube_name ?? unit.arena_cube_name,
    arena_cube_level: patch.arena_cube_level ?? unit.arena_cube_level,
    favorite_item_name: patch.favorite_item_name ?? unit.favorite_item_name,
    favorite_item_rarity:
      patch.favorite_item_rarity ?? unit.favorite_item_rarity,
    favorite_item_phase: patch.favorite_item_phase ?? unit.favorite_item_phase,
    favorite_item_level: patch.favorite_item_level ?? unit.favorite_item_level,
    equipments:
      patch.equipments.length > 0 ? patch.equipments : unit.equipments,
    detail_loaded: true,
  };
}

function hasUnitBuildDetails(
  unit: NikkeUnit,
  cache: Record<number, NikkeUnitDetailPatch>
): boolean {
  return Boolean(
    unit.detail_loaded ||
      cache[unit.name_code] ||
      unit.skill1_lv !== null ||
      unit.equipments.length > 0
  );
}

export function NikkeProfileView({ profile }: { profile: NikkeProfile }) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const [activeTab, setActiveTab] = useState<NikkeTab>("overview");
  const hasPinnedSquad = (profile.pinned_squad?.length ?? 0) > 0;
  const [squadView, setSquadView] = useState<"pinned" | "top">(
    hasPinnedSquad ? "pinned" : "top"
  );

  // Live Squad Spotlight state
  const [spotlightCode, setSpotlightCode] = useState<number | null>(null);
  const [spotlightDir, setSpotlightDir] = useState<1 | -1>(1);
  const [spotlightCopied, setSpotlightCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  // Full-Bleed NIKKE Build Studio state
  const [studioCode, setStudioCode] = useState<number | null>(null);
  const [studioDir, setStudioDir] = useState<1 | -1>(1);
  const [returnTab, setReturnTab] = useState<NikkeTab>("overview");

  // Roster filters & pagination
  const [selectedBursts, setSelectedBursts] = useState<string[]>([]);
  const [selectedManufs, setSelectedManufs] = useState<string[]>([]);
  const [selectedElements, setSelectedElements] = useState<string[]>([]);
  const [selectedWeapons, setSelectedWeapons] = useState<string[]>([]);
  const [selectedOlStatuses, setSelectedOlStatuses] = useState<string[]>([]);
  const [rosterSort, setRosterSort] = useState<NikkeRosterSort>("combat");
  const [rosterSearch, setRosterSearch] = useState("");
  const deferredRosterSearch = useDeferredValue(rosterSearch);
  const [rosterPage, setRosterPage] = useState(0);

  // Header right-side portrait backdrop fallback state
  const [failedBannerUrl, setFailedBannerUrl] = useState<string | null>(null);

  // Lazy BlaBlaLink detail hydration cache
  const [detailCache, setDetailCache] = useState<
    Record<number, NikkeUnitDetailPatch>
  >({});
  const detailCacheRef = useRef(detailCache);
  detailCacheRef.current = detailCache;
  const [loadingDetailCode, setLoadingDetailCode] = useState<number | null>(
    null
  );
  const [detailErrors, setDetailErrors] = useState<Record<number, string>>({});
  const attemptedAutoHydrateRef = useRef<Set<number>>(new Set());

  const tabDir = useTabDirection(activeTab, NIKKE_TAB_ORDER);

  useEffect(() => {
    setFailedBannerUrl(null);
  }, [profile.game_uid]);

  const headerBannerUrl = (
    profile.top_squad[0]?.portrait_url ||
    profile.pinned_squad?.[0]?.portrait_url ||
    ""
  ).trim();
  const showHeaderBanner =
    Boolean(headerBannerUrl) && failedBannerUrl !== headerBannerUrl;

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const loadUnitDetail = useCallback(async (code: number) => {
    setLoadingDetailCode(code);
    setDetailErrors((prev) => {
      if (!(code in prev)) return prev;
      const next = { ...prev };
      delete next[code];
      return next;
    });
    try {
      const res = await fetchNikkeCharacterDetail(code);
      if (res.detail) {
        setDetailCache((prev) => ({ ...prev, [code]: res.detail! }));
      } else {
        setDetailErrors((prev) => ({
          ...prev,
          [code]:
            res.error ||
            "Could not load Nikke build details from BlaBlaLink.",
        }));
      }
    } catch (e) {
      setDetailErrors((prev) => ({
        ...prev,
        [code]:
          e instanceof Error ? e.message : "Failed to fetch Nikke details.",
      }));
    } finally {
      setLoadingDetailCode((cur) => (cur === code ? null : cur));
    }
  }, []);

  const ensureUnitDetailLoaded = useCallback(
    (unit: NikkeUnit) => {
      if (!hasUnitBuildDetails(unit, detailCacheRef.current)) {
        void loadUnitDetail(unit.name_code);
      }
    },
    [loadUnitDetail]
  );

  // Squad list & active Spotlight unit
  const displayedSquad = useMemo(() => {
    const rawList =
      squadView === "pinned" && hasPinnedSquad
        ? profile.pinned_squad ?? []
        : profile.top_squad;
    return rawList.map((u) => mergeDetailPatch(u, detailCache[u.name_code]));
  }, [
    squadView,
    hasPinnedSquad,
    profile.pinned_squad,
    profile.top_squad,
    detailCache,
  ]);

  const displayedSquadCp =
    squadView === "pinned" && hasPinnedSquad
      ? profile.pinned_combat ?? 0
      : profile.top_combat;

  const spotlightUnit = useMemo<NikkeUnit | null>(() => {
    if (displayedSquad.length === 0) return null;
    if (spotlightCode !== null) {
      const found = displayedSquad.find((u) => u.name_code === spotlightCode);
      if (found) return found;
    }
    return displayedSquad[0] ?? null;
  }, [displayedSquad, spotlightCode]);

  const spotlightIndex = useMemo(() => {
    if (!spotlightUnit) return -1;
    return displayedSquad.findIndex(
      (u) => u.name_code === spotlightUnit.name_code
    );
  }, [displayedSquad, spotlightUnit]);

  // Auto-hydrate the live spotlighted NIKKE once so skills, Overload & Cube populate automatically
  useEffect(() => {
    if (!spotlightUnit || studioCode !== null || activeTab !== "overview") {
      return;
    }
    const code = spotlightUnit.name_code;
    if (
      hasUnitBuildDetails(spotlightUnit, detailCache) ||
      loadingDetailCode === code ||
      detailErrors[code] ||
      attemptedAutoHydrateRef.current.has(code)
    ) {
      return;
    }
    attemptedAutoHydrateRef.current.add(code);
    void loadUnitDetail(code);
  }, [
    spotlightUnit,
    studioCode,
    activeTab,
    detailCache,
    loadingDetailCode,
    detailErrors,
    loadUnitDetail,
  ]);

  const selectSpotlight = useCallback(
    (nextCode: number) => {
      if (spotlightUnit?.name_code === nextCode) return;
      const curIdx = displayedSquad.findIndex(
        (u) => u.name_code === (spotlightUnit?.name_code ?? -1)
      );
      const nextIdx = displayedSquad.findIndex((u) => u.name_code === nextCode);
      setSpotlightDir(nextIdx >= curIdx ? 1 : -1);
      setSpotlightCode(nextCode);
      setSpotlightCopied(false);
    },
    [displayedSquad, spotlightUnit]
  );

  // Merged roster (single pass memoized for instant filtering across 160+ units)
  const mergedRoster = useMemo(
    () =>
      profile.roster.map((u) => mergeDetailPatch(u, detailCache[u.name_code])),
    [profile.roster, detailCache]
  );

  const toggleBurst = useCallback((id: string) => {
    setSelectedBursts((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
    setRosterPage(0);
  }, []);

  const toggleManuf = useCallback((id: string) => {
    setSelectedManufs((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
    setRosterPage(0);
  }, []);

  const toggleElement = useCallback((id: string) => {
    setSelectedElements((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
    setRosterPage(0);
  }, []);

  const toggleWeapon = useCallback((id: string) => {
    setSelectedWeapons((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
    setRosterPage(0);
  }, []);

  const toggleOlStatus = useCallback((id: string) => {
    setSelectedOlStatuses((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
    setRosterPage(0);
  }, []);

  const clearRosterFilters = useCallback(() => {
    setSelectedBursts([]);
    setSelectedManufs([]);
    setSelectedElements([]);
    setSelectedWeapons([]);
    setSelectedOlStatuses([]);
    setRosterSearch("");
    setRosterPage(0);
  }, []);

  const availableElements = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of profile.roster) {
      const el = (u.element || "").trim();
      if (el && !map.has(el.toLowerCase())) {
        map.set(el.toLowerCase(), el);
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const ai = NIKKE_ELEMENT_ORDER.findIndex(
        (k) => k.toLowerCase() === a.toLowerCase()
      );
      const bi = NIKKE_ELEMENT_ORDER.findIndex(
        (k) => k.toLowerCase() === b.toLowerCase()
      );
      if (ai >= 0 && bi >= 0) return ai - bi;
      if (ai >= 0) return -1;
      if (bi >= 0) return 1;
      return a.localeCompare(b);
    });
  }, [profile.roster]);

  const availableWeapons = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of profile.roster) {
      const raw = (u.weapon_type || "").trim();
      if (!raw) continue;
      const code = getNikkeWeaponCode(raw);
      if (!map.has(code)) {
        map.set(code, code);
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const ai = NIKKE_WEAPON_ORDER.indexOf(a);
      const bi = NIKKE_WEAPON_ORDER.indexOf(b);
      if (ai >= 0 && bi >= 0) return ai - bi;
      if (ai >= 0) return -1;
      if (bi >= 0) return 1;
      return a.localeCompare(b);
    });
  }, [profile.roster]);

  const anyRosterHasEquipData = useMemo(
    () =>
      mergedRoster.some((u) => u.detail_loaded || u.equipments.length > 0),
    [mergedRoster]
  );

  const rosterFilterGroups = useMemo<RosterFilterGroup[]>(() => {
    const groups: RosterFilterGroup[] = [
      {
        id: "burst",
        label: "Burst",
        options: NIKKE_BURST_OPTIONS,
        selected: selectedBursts,
        onToggle: toggleBurst,
        onClear: () => {
          setSelectedBursts([]);
          setRosterPage(0);
        },
      },
      {
        id: "manufacturer",
        label: "Manufacturer",
        options: NIKKE_MANUF_OPTIONS,
        selected: selectedManufs,
        onToggle: toggleManuf,
        onClear: () => {
          setSelectedManufs([]);
          setRosterPage(0);
        },
      },
    ];
    if (availableElements.length > 0) {
      groups.push({
        id: "element",
        label: "Element",
        options: availableElements.map((el) => ({
          id: el,
          label: el,
          accent: getNikkeElementAccent(el),
        })),
        selected: selectedElements,
        onToggle: toggleElement,
        onClear: () => {
          setSelectedElements([]);
          setRosterPage(0);
        },
      });
    }
    if (availableWeapons.length > 0) {
      groups.push({
        id: "weapon",
        label: "Weapon",
        options: availableWeapons.map((w) => ({
          id: w,
          label: w,
        })),
        selected: selectedWeapons,
        onToggle: toggleWeapon,
        onClear: () => {
          setSelectedWeapons([]);
          setRosterPage(0);
        },
      });
    }
    if (anyRosterHasEquipData) {
      groups.push({
        id: "overload",
        label: "Overload",
        options: NIKKE_OL_FILTER_OPTIONS,
        selected: selectedOlStatuses,
        onToggle: toggleOlStatus,
        onClear: () => {
          setSelectedOlStatuses([]);
          setRosterPage(0);
        },
      });
    }
    return groups;
  }, [
    selectedBursts,
    selectedManufs,
    selectedElements,
    selectedWeapons,
    selectedOlStatuses,
    availableElements,
    availableWeapons,
    anyRosterHasEquipData,
    toggleBurst,
    toggleManuf,
    toggleElement,
    toggleWeapon,
    toggleOlStatus,
  ]);

  const filteredRoster = useMemo(() => {
    const q = deferredRosterSearch.trim().toLowerCase();
    const manufSet =
      selectedManufs.length > 0
        ? new Set(selectedManufs.map((m) => m.toLowerCase()))
        : null;
    const burstSet =
      selectedBursts.length > 0 ? new Set(selectedBursts) : null;
    const elSet =
      selectedElements.length > 0
        ? new Set(selectedElements.map((e) => e.toLowerCase()))
        : null;
    const weaponSet =
      selectedWeapons.length > 0 ? new Set(selectedWeapons) : null;
    const olSet =
      selectedOlStatuses.length > 0 ? new Set(selectedOlStatuses) : null;

    const list = mergedRoster.filter((u) => {
      if (manufSet && !manufSet.has(u.manufacturer.toLowerCase())) {
        return false;
      }
      if (burstSet && !burstSet.has(u.burst) && u.burst !== "All") {
        return false;
      }
      if (elSet && !elSet.has((u.element || "").trim().toLowerCase())) {
        return false;
      }
      if (weaponSet && !weaponSet.has(getNikkeWeaponCode(u.weapon_type || ""))) {
        return false;
      }
      if (olSet) {
        const olCount = countOverloadPieces(u);
        const matchesOl =
          (olSet.has("full") && olCount >= 4) ||
          (olSet.has("partial") && olCount > 0) ||
          (olSet.has("none") && olCount === 0);
        if (!matchesOl) return false;
      }
      if (
        q &&
        !u.name.toLowerCase().includes(q) &&
        !u.manufacturer.toLowerCase().includes(q) &&
        !(u.weapon_type || "").toLowerCase().includes(q) &&
        !getNikkeWeaponCode(u.weapon_type || "").toLowerCase().includes(q) &&
        !(u.element || "").toLowerCase().includes(q) &&
        !(u.class_name || "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (rosterSort === "name") return a.name.localeCompare(b.name);
      if (rosterSort === "limit_break") {
        const aLb = a.limit_break + a.core_level;
        const bLb = b.limit_break + b.core_level;
        return (
          bLb - aLb ||
          b.core_level - a.core_level ||
          b.limit_break - a.limit_break ||
          b.combat - a.combat ||
          a.name.localeCompare(b.name)
        );
      }
      if (rosterSort === "rarity") {
        return (
          getNikkeRarityRank(b.rarity) - getNikkeRarityRank(a.rarity) ||
          b.combat - a.combat ||
          a.name.localeCompare(b.name)
        );
      }
      return (
        b.combat - a.combat ||
        b.level - a.level ||
        a.name.localeCompare(b.name)
      );
    });
    return sorted;
  }, [
    mergedRoster,
    selectedManufs,
    selectedBursts,
    selectedElements,
    selectedWeapons,
    selectedOlStatuses,
    deferredRosterSearch,
    rosterSort,
  ]);

  const rosterPageCount = Math.max(
    1,
    Math.ceil(filteredRoster.length / ROSTER_PAGE_SIZE)
  );
  const safeRosterPage = Math.min(rosterPage, rosterPageCount - 1);
  const pagedRoster = useMemo(
    () =>
      filteredRoster.slice(
        safeRosterPage * ROSTER_PAGE_SIZE,
        (safeRosterPage + 1) * ROSTER_PAGE_SIZE
      ),
    [filteredRoster, safeRosterPage]
  );

  /* ===========================
     NIKKE BUILD STUDIO STATE
  =========================== */

  const openStudio = useCallback(
    (unit: NikkeUnit, fromTab: NikkeTab) => {
      setReturnTab(fromTab);
      setStudioDir(1);
      setStudioCode(unit.name_code);
      ensureUnitDetailLoaded(unit);
    },
    [ensureUnitDetailLoaded]
  );

  const closeStudio = useCallback(() => {
    setStudioCode(null);
    setActiveTab(returnTab);
  }, [returnTab]);

  useEffect(() => {
    if (studioCode === null) return;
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
  }, [studioCode, closeStudio]);

  const studioUnit: NikkeUnit | null = useMemo(() => {
    if (studioCode === null) return null;
    const raw =
      profile.roster.find((u) => u.name_code === studioCode) ??
      profile.pinned_squad?.find((u) => u.name_code === studioCode) ??
      profile.top_squad.find((u) => u.name_code === studioCode) ??
      null;
    return raw ? mergeDetailPatch(raw, detailCache[raw.name_code]) : null;
  }, [
    studioCode,
    profile.roster,
    profile.pinned_squad,
    profile.top_squad,
    detailCache,
  ]);

  const studioNavList = useMemo<NikkeUnit[]>(() => {
    if (studioCode === null) return [];
    const primary =
      returnTab === "roster" ? filteredRoster : displayedSquad;
    if (primary.some((u) => u.name_code === studioCode)) {
      return primary;
    }
    return mergedRoster.length > 0 ? mergedRoster : displayedSquad;
  }, [studioCode, returnTab, filteredRoster, displayedSquad, mergedRoster]);

  const studioNavIndex = useMemo(
    () =>
      studioCode !== null
        ? studioNavList.findIndex((u) => u.name_code === studioCode)
        : -1,
    [studioNavList, studioCode]
  );

  const navigateStudio = useCallback(
    (delta: -1 | 1) => {
      if (studioNavList.length <= 1 || studioNavIndex < 0) return;
      const nextIdx =
        (studioNavIndex + delta + studioNavList.length) % studioNavList.length;
      const nextUnit = studioNavList[nextIdx];
      if (!nextUnit) return;
      setStudioDir(delta);
      setStudioCode(nextUnit.name_code);
      ensureUnitDetailLoaded(nextUnit);
      if (returnTab === "roster" && studioNavList === filteredRoster) {
        setRosterPage(Math.floor(nextIdx / ROSTER_PAGE_SIZE));
      } else if (
        returnTab === "overview" &&
        displayedSquad.some((u) => u.name_code === nextUnit.name_code)
      ) {
        setSpotlightDir(delta);
        setSpotlightCode(nextUnit.name_code);
      }
    },
    [
      studioNavList,
      studioNavIndex,
      ensureUnitDetailLoaded,
      returnTab,
      filteredRoster,
      displayedSquad,
    ]
  );

  const handlePrevStudioUnit = useCallback(
    () => navigateStudio(-1),
    [navigateStudio]
  );
  const handleNextStudioUnit = useCallback(
    () => navigateStudio(1),
    [navigateStudio]
  );

  /* ===========================
     HEADER & TELEMETRY DATA
  =========================== */

  const headerMetrics = useMemo(() => {
    const items: { label: string; value: string | number; accent?: string }[] =
      [];
    if (profile.synchro_level > 0) {
      items.push({
        label: "Synchro",
        value: `Lv. ${profile.synchro_level}`,
        accent: "var(--nikke-missilis)",
      });
    }
    if (profile.top_combat > 0) {
      items.push({
        label: "Top 5 CP",
        value: profile.top_combat,
      });
    }
    if (profile.outpost_level > 0) {
      items.push({
        label: "Outpost",
        value: `Lv. ${profile.outpost_level}`,
      });
    }
    items.push({
      label: "Nikkes",
      value: profile.nikke_count,
    });
    return items;
  }, [
    profile.synchro_level,
    profile.top_combat,
    profile.outpost_level,
    profile.nikke_count,
  ]);

  // Campaign & Commander Progression Hairline Strip (below the fold on Summary)
  const campaignProgressionCells = useMemo(() => {
    const unitPoolMap = new Map<number, NikkeUnit>();
    for (const u of profile.roster) unitPoolMap.set(u.name_code, u);
    for (const u of profile.top_squad) {
      if (!unitPoolMap.has(u.name_code)) unitPoolMap.set(u.name_code, u);
    }
    for (const u of profile.pinned_squad ?? []) {
      if (!unitPoolMap.has(u.name_code)) unitPoolMap.set(u.name_code, u);
    }
    const allUnits = Array.from(unitPoolMap.values()).map((u) =>
      mergeDetailPatch(u, detailCache[u.name_code])
    );

    const ssrCount =
      profile.roster.length > 0
        ? profile.roster.filter((u) => u.rarity.trim().toUpperCase() === "SSR")
            .length
        : profile.nikke_count;
    const corePlusCount = profile.roster.filter((u) => u.core_level > 0).length;
    const mlbCount = profile.roster.filter(
      (u) => u.limit_break >= 3 || u.core_level > 0
    ).length;

    let loadedEquipUnits = 0;
    let fullOlUnits = 0;
    for (const u of allUnits) {
      if (u.detail_loaded || u.equipments.length > 0) {
        loadedEquipUnits += 1;
        if (countOverloadPieces(u) >= 4) fullOlUnits += 1;
      }
    }

    const cells: {
      label: string;
      value: string | number;
      sub?: string;
      accent?: string;
      title?: string;
    }[] = [];

    if (profile.normal_campaign) {
      cells.push({
        label: "Normal campaign",
        value: profile.normal_campaign,
        title: `Normal Campaign stage ${profile.normal_campaign}`,
      });
    }
    if (profile.hard_campaign) {
      cells.push({
        label: "Hard campaign",
        value: profile.hard_campaign,
        title: `Hard Campaign stage ${profile.hard_campaign}`,
      });
    }
    if (profile.towers?.tribe) {
      cells.push({
        label: "Tribe Tower",
        value: `Floor ${profile.towers.tribe}`,
        title: `Tribe Tower Floor ${profile.towers.tribe}`,
      });
    }
    if (profile.costume_count) {
      cells.push({
        label: "Outfits",
        value: profile.costume_count,
        title: `${profile.costume_count} unlocked NIKKE outfits`,
      });
    }
    cells.push({
      label: "SSR · MLB",
      value: ssrCount,
      sub:
        mlbCount > 0
          ? `${mlbCount} MLB${corePlusCount > 0 ? ` (${corePlusCount} Core+)` : ""}`
          : undefined,
      accent: "var(--nikke-accent)",
      title: `${ssrCount} SSR out of ${profile.nikke_count} owned · ${mlbCount} Max Limit Break${
        corePlusCount > 0 ? ` (${corePlusCount} Core+)` : ""
      }`,
    });
    if (loadedEquipUnits > 0) {
      cells.push({
        label: "Full OL",
        value: fullOlUnits,
        sub: `${loadedEquipUnits} inspected`,
        accent: "#efd28d",
        title: `${fullOlUnits} units with 4/4 Overload gear (${loadedEquipUnits} inspected)`,
      });
    } else if (corePlusCount > 0) {
      cells.push({
        label: "Core+ units",
        value: corePlusCount,
        accent: "var(--nikke-pilgrim)",
        title: `${corePlusCount} NIKKEs past Max Limit Break`,
      });
    }

    return cells;
  }, [
    profile.roster,
    profile.top_squad,
    profile.pinned_squad,
    profile.normal_campaign,
    profile.hard_campaign,
    profile.towers?.tribe,
    profile.costume_count,
    profile.nikke_count,
    detailCache,
  ]);

  const currencyCells = useMemo(() => {
    const c = profile.currencies;
    if (!c) return [];
    const totalGems = c.free_gems + c.paid_gems;
    return [
      {
        label: "Gems",
        raw: totalGems,
        compact: true,
        title: `Total: ${totalGems.toLocaleString()} (Free ${c.free_gems.toLocaleString()} · Paid ${c.paid_gems.toLocaleString()})`,
        accent: "var(--nikke-accent)",
      },
      {
        label: "Adv. Vouchers",
        raw: c.adv_recruit_vouchers,
        compact: false,
        title: `Advanced Recruit Vouchers: ${c.adv_recruit_vouchers.toLocaleString()}`,
        accent: "var(--nikke-missilis)",
      },
      {
        label: "Recruit",
        raw: c.recruit_vouchers,
        compact: false,
        title: `Recruit Vouchers: ${c.recruit_vouchers.toLocaleString()}`,
      },
      {
        label: "Gold Mileage",
        raw: c.gold_mileage,
        compact: false,
        title: `Gold Mileage Tickets: ${c.gold_mileage.toLocaleString()}`,
        accent: "var(--tone-warning)",
      },
      {
        label: "Silver Mileage",
        raw: c.silver_mileage,
        compact: false,
        title: `Silver Mileage Tickets: ${c.silver_mileage.toLocaleString()}`,
      },
      {
        label: "Core Dust",
        raw: c.core_dust,
        compact: true,
        title: `Core Dust: ${c.core_dust.toLocaleString()}`,
      },
      {
        label: "Battle Data",
        raw: c.battle_data,
        compact: true,
        title: `Battle Data Sets: ${c.battle_data.toLocaleString()}`,
      },
      {
        label: "Credits",
        raw: c.credits,
        compact: true,
        title: `Credits: ${c.credits.toLocaleString()}`,
      },
    ];
  }, [profile.currencies]);

  const towerCells = useMemo(() => {
    if (!profile.towers) return [];
    return [
      { label: "Tribe", val: profile.towers.tribe, color: "var(--text-primary)" },
      {
        label: "Elysion",
        val: profile.towers.elysion,
        color: "var(--nikke-elysion)",
      },
      {
        label: "Missilis",
        val: profile.towers.missilis,
        color: "var(--nikke-missilis)",
      },
      { label: "Tetra", val: profile.towers.tetra, color: "var(--nikke-tetra)" },
      {
        label: "Pilgrim",
        val: profile.towers.pilgrim,
        color: "var(--nikke-pilgrim)",
      },
    ].filter((t): t is { label: string; val: number; color: string } => t.val !== null);
  }, [profile.towers]);

  const recycleManufacturers = useMemo(() => {
    const r = profile.recycle_room;
    if (!r) return [];
    const list = [
      { label: "Elysion", val: r.elysion ?? 0, color: "var(--nikke-elysion)" },
      { label: "Missilis", val: r.missilis ?? 0, color: "var(--nikke-missilis)" },
      { label: "Tetra", val: r.tetra ?? 0, color: "var(--nikke-tetra)" },
      { label: "Pilgrim", val: r.pilgrim ?? 0, color: "var(--nikke-pilgrim)" },
      { label: "Abnormal", val: r.abnormal ?? 0, color: "var(--nikke-abnormal)" },
    ];
    return list.some((m) => m.val > 0) ? list : [];
  }, [profile.recycle_room]);

  const hasOverclockScores = Boolean(
    profile.sim_overclock &&
      (profile.sim_overclock.current_sub_season > 0 ||
        profile.sim_overclock.latest_season > 0 ||
        profile.sim_overclock.all_time_best > 0)
  );

  const hasProgressionSection = Boolean(
    towerCells.length > 0 ||
      profile.recycle_room ||
      profile.sim_overclock ||
      profile.outpost_details
  );

  const tabOptions = useMemo<ProfileTabOption<NikkeTab>[]>(
    () => [
      { id: "overview", label: "Summary" },
      { id: "roster", label: "Roster", count: profile.roster.length },
    ],
    [profile.roster.length]
  );

  // Computed Spotlight details
  const spotlightPal = spotlightUnit
    ? getNikkeManufacturerPalette(spotlightUnit.manufacturer)
    : getNikkeManufacturerPalette("Tetra");
  const spotlightOl = useMemo(
    () => computeUnitOverloadSummary(spotlightUnit, 4),
    [spotlightUnit]
  );
  const spotlightBuildSummary = useMemo(
    () => buildNikkeDiscordSummary(spotlightUnit, spotlightOl),
    [spotlightUnit, spotlightOl]
  );
  const isSpotlightLoading =
    spotlightUnit !== null && loadingDetailCode === spotlightUnit.name_code;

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
      copyTimerRef.current = window.setTimeout(
        () => setSpotlightCopied(false),
        1600
      );
    } catch {
      halcyonToast.error("Could not copy build", {
        category: "Profiles",
        description: "Clipboard access was blocked by the system.",
      });
    }
  }, [spotlightBuildSummary]);

  /* ===========================
     FULL-BLEED NIKKE BUILD STUDIO
  =========================== */

  const renderUnitBuildStudio = () => {
    if (!studioUnit) return null;

    const studioPal = getNikkeManufacturerPalette(studioUnit.manufacturer);
    const studioOl = computeUnitOverloadSummary(studioUnit, 5);
    const studioBuildSummary = buildNikkeDiscordSummary(studioUnit, studioOl);
    const isLoading = loadingDetailCode === studioUnit.name_code;
    const errorMsg = detailErrors[studioUnit.name_code];

    const hasCollectionItem = Boolean(
      studioUnit.favorite_item_name ||
        studioUnit.favorite_item_phase ||
        studioUnit.favorite_item_level !== null
    );

    const showArenaCubeDiff = Boolean(
      studioUnit.arena_cube_name &&
        (studioUnit.arena_cube_name !== studioUnit.cube_name ||
          (studioUnit.arena_cube_level ?? null) !==
            (studioUnit.cube_level ?? null))
    );

    const hasSecondaryMeta = Boolean(
      studioUnit.equipped_costume || showArenaCubeDiff
    );

    const equipCount = studioUnit.equipments.length;
    const equipLastRowStart =
      equipCount > 0 ? equipCount - (equipCount % 2 === 0 ? 2 : 1) : 0;

    return (
      <section aria-label={`${studioUnit.name} build studio`} className="pt-0.5">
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
                {returnTab === "roster" ? "Back to Roster" : "Back to Summary"}
              </span>
            </button>

            <span
              aria-hidden="true"
              className="h-4 w-px shrink-0 bg-white/[0.09]"
            />

            <h2 className="font-display text-[20px] font-semibold tracking-[-0.02em] leading-none text-[var(--text-primary)] truncate">
              {studioUnit.name}
            </h2>

            <div className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-[var(--text-muted)]">
              <span
                className="font-medium"
                style={{ color: studioPal.cssVar }}
              >
                {studioUnit.manufacturer}
              </span>
              {studioUnit.burst && (
                <>
                  <span
                    aria-hidden="true"
                    className="text-[var(--text-subtle)]/65"
                  >
                    ·
                  </span>
                  <span className="font-semibold text-[var(--nikke-accent)]">
                    Burst {studioUnit.burst}
                  </span>
                </>
              )}
              {studioUnit.element && (
                <>
                  <span
                    aria-hidden="true"
                    className="text-[var(--text-subtle)]/65"
                  >
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 rounded-full shrink-0"
                      style={{
                        backgroundColor: getNikkeElementAccent(
                          studioUnit.element
                        ),
                      }}
                    />
                    <span>{studioUnit.element}</span>
                  </span>
                </>
              )}
              {studioUnit.weapon_type && (
                <>
                  <span
                    aria-hidden="true"
                    className="text-[var(--text-subtle)]/65"
                  >
                    ·
                  </span>
                  <span>{studioUnit.weapon_type}</span>
                </>
              )}
              {studioUnit.class_name && (
                <>
                  <span
                    aria-hidden="true"
                    className="hidden xl:inline text-[var(--text-subtle)]/65"
                  >
                    ·
                  </span>
                  <span className="hidden xl:inline">
                    {studioUnit.class_name}
                  </span>
                </>
              )}
              <span
                aria-hidden="true"
                className="text-[var(--text-subtle)]/65"
              >
                ·
              </span>
              <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                Lv. {studioUnit.level}
              </span>
              {studioUnit.rarity && (
                <>
                  <span
                    aria-hidden="true"
                    className="text-[var(--text-subtle)]/65"
                  >
                    ·
                  </span>
                  <span>{studioUnit.rarity}</span>
                </>
              )}
            </div>
          </div>

          <InspectorPagerControls
            index={studioNavIndex >= 0 ? studioNavIndex : 0}
            total={studioNavIndex >= 0 ? studioNavList.length : 1}
            onPrev={handlePrevStudioUnit}
            onNext={handleNextStudioUnit}
            buildSummaryText={studioBuildSummary}
          />
        </div>

        {/* Full-Bleed NIKKE Editorial Build Canvas — Full-Height Portrait Stage (4) | Unified Combat, Skills & 2×2 Overload Sheet (8) */}
        <div className="mt-3.5 surface-card-lifted rounded-2xl border border-white/[0.07] overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          {/* Left Portrait Stage — Full-Height Vertical Standing Art with Overlapped Directional Slide */}
          <div
            className="relative min-h-[280px] lg:min-h-[488px] lg:col-span-4 overflow-hidden bg-[var(--bg-notes-card)] transition-[background] duration-300"
            style={{
              background: `radial-gradient(circle at 46% 24%, color-mix(in srgb, ${studioPal.bright} 20%, transparent), var(--bg-notes-card) 78%)`,
            }}
          >
            <AnimatePresence initial={false} custom={studioDir}>
              <motion.div
                key={studioUnit.name_code}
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
                  src={studioUnit.portrait_url || studioUnit.avatar_url}
                  fallbackSrc={studioUnit.avatar_url}
                  alt={studioUnit.name}
                  variant="bust"
                  focalPosition={
                    studioUnit.portrait_url ? "50% 12%" : "50% 50%"
                  }
                  scrim={false}
                  accentColor={studioPal.bright}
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
                  "linear-gradient(to right, transparent 62%, color-mix(in srgb, var(--bg-notes-card) 58%, transparent) 86%, var(--bg-notes-card) 100%)",
              }}
            />
            {/* Soft bottom vignette */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-24"
              style={{
                background:
                  "linear-gradient(to top, var(--bg-notes-card) 0%, color-mix(in srgb, var(--bg-notes-card) 72%, transparent) 48%, transparent 100%)",
              }}
            />
            {/* Quiet translucent bottom-left manufacturer / outfit watermark */}
            <div className="pointer-events-none absolute bottom-3 left-4 right-4 z-30 flex flex-col gap-0.5 select-none">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]/90">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: studioPal.bright }}
                />
                <span className="truncate">
                  {studioUnit.manufacturer}
                  {studioUnit.class_name ? ` · ${studioUnit.class_name}` : ""}
                </span>
              </div>
              {studioUnit.equipped_costume && (
                <div className="text-[10.5px] leading-snug text-[var(--text-muted)]/85 truncate">
                  {studioUnit.equipped_costume}
                </div>
              )}
            </div>
          </div>

          {/* Right Telemetry & Overload Sheet — Clean Hairline Divisions, Zero Dead Space */}
          <motion.div
            key={`nikke-studio-sheet-${studioUnit.name_code}`}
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
                className="right-0 top-0 h-24 w-48 max-w-[42%] opacity-[0.20]"
                style={{
                  maskImage: CORNER_DITHER_TR_MASK,
                  WebkitMaskImage: CORNER_DITHER_TR_MASK,
                  backgroundPosition: hashProfileDitherOffset(
                    `nikke-studio:${studioUnit.name_code}`
                  ),
                }}
              />

              {isLoading && (
                <div className="relative z-10 flex items-center gap-2 bg-black/20 px-5 py-2 text-[11.5px] text-[var(--text-muted)]">
                  <PixelLoader variant="verifying" size={13} />
                  <span>
                    Loading skills, Overload lines &amp; Arena setup from
                    BlaBlaLink…
                  </span>
                </div>
              )}

              {errorMsg && !isLoading && (
                <div className="relative z-10 flex items-center justify-between gap-3 bg-black/20 px-5 py-2 text-[11.5px] text-[var(--text-muted)]">
                  <span className="truncate">{errorMsg}</span>
                  <motion.button
                    type="button"
                    whileTap={enableAnimations ? { scale: 0.97 } : undefined}
                    transition={snappySpring}
                    onClick={() => void loadUnitDetail(studioUnit.name_code)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-white/[0.06] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-white/[0.12] hover:bg-[var(--bg-hover)]"
                  >
                    <RefreshCw aria-hidden="true" className="h-3 w-3" />
                    <span>Retry</span>
                  </motion.button>
                </div>
              )}

              {/* Row 1: Combat Profile Header + 4 Hairline-Divided KPIs */}
              <div className="relative z-10 px-5 py-3.5 space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-[11px] font-medium text-[var(--text-subtle)]">
                    Combat profile
                  </span>
                  {studioUnit.equipments.length > 0 && (
                    <div className="tabular-nums-ui inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px]">
                      <span className="text-[var(--text-subtle)]">Overload</span>
                      <span
                        className={cn(
                          "font-semibold",
                          studioOl.olPieceCount >= 4
                            ? "text-[#efd28d]"
                            : "text-[var(--nikke-accent)]"
                        )}
                      >
                        {studioOl.olPieceCount}/4
                      </span>
                      {studioOl.maxRollCount > 0 && (
                        <span className="font-semibold text-[#efd28d]">
                          · {studioOl.maxRollCount} T15
                        </span>
                      )}
                      {studioOl.blueRollCount > 0 && (
                        <span className="font-semibold text-[#7eb5e6]">
                          · {studioOl.blueRollCount} Blue
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* 4 Hairline-Divided Primary KPIs */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-3 sm:divide-x sm:divide-white/[0.06]">
                  {/* Combat Power */}
                  <div className="min-w-0 sm:pr-3">
                    <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                      Combat Power
                    </div>
                    <div className="mt-1 flex items-baseline gap-1.5">
                      <span className="font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
                        <DossierMetricValue value={studioUnit.combat} />
                      </span>
                      <span className="text-[10.5px] font-medium text-[var(--text-subtle)]">
                        CP
                      </span>
                    </div>
                  </div>

                  {/* Arena CP */}
                  <div className="min-w-0 sm:pl-4 sm:pr-3">
                    <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                      Arena CP
                    </div>
                    <div className="mt-1 flex items-baseline gap-1.5">
                      {isLoading && studioUnit.arena_combat == null ? (
                        <div className="skeleton-box h-5 w-16 rounded" />
                      ) : studioUnit.arena_combat != null &&
                        studioUnit.arena_combat > 0 ? (
                        <>
                          <span className="font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
                            <DossierMetricValue value={studioUnit.arena_combat} />
                          </span>
                          <span className="text-[10.5px] font-medium text-[var(--text-subtle)]">
                            CP
                          </span>
                        </>
                      ) : (
                        <span className="font-display text-[18px] font-semibold leading-none text-[var(--text-subtle)]">
                          —
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Limit Break / Core */}
                  <div className="min-w-0 sm:pl-4 sm:pr-3">
                    <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                      Limit Break
                    </div>
                    <div className="mt-1 flex items-baseline gap-1.5">
                      <span
                        className="font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em]"
                        style={{ color: studioPal.cssVar }}
                      >
                        {formatLimitBreakLabel(studioUnit)}
                      </span>
                      {studioUnit.core_level > 0 && (
                        <span className="tabular-nums-ui text-[10.5px] font-medium text-[var(--text-subtle)]">
                          ★{studioUnit.limit_break}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Attraction Rank */}
                  <div className="min-w-0 sm:pl-4">
                    <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                      Attraction
                    </div>
                    <div className="mt-1 flex items-baseline gap-1.5">
                      {isLoading && studioUnit.bond_level === null ? (
                        <div className="skeleton-box h-5 w-14 rounded" />
                      ) : studioUnit.bond_level !== null ? (
                        <>
                          <span className="font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
                            <DossierMetricValue value={studioUnit.bond_level} />
                          </span>
                          <span className="text-[10.5px] font-medium text-[var(--text-subtle)]">
                            Rank
                          </span>
                        </>
                      ) : (
                        <span className="font-display text-[18px] font-semibold leading-none text-[var(--text-subtle)]">
                          —
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Optional Secondary Inline Rail (Arena Cube diff / Outfit) */}
                {hasSecondaryMeta && (
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-white/[0.05] pt-2 text-[11.5px]">
                    {studioUnit.equipped_costume && (
                      <span className="inline-flex items-baseline gap-1.5 min-w-0">
                        <span className="text-[var(--text-subtle)] shrink-0">
                          Outfit
                        </span>
                        <span className="font-medium text-[var(--text-primary)] truncate">
                          {studioUnit.equipped_costume}
                        </span>
                      </span>
                    )}
                    {showArenaCubeDiff && (
                      <span className="tabular-nums-ui inline-flex items-baseline gap-1.5 min-w-0">
                        <span className="text-[var(--text-subtle)] shrink-0">
                          Arena Cube
                        </span>
                        <span className="font-medium text-[var(--text-secondary)] truncate">
                          {studioUnit.arena_cube_name}
                          {studioUnit.arena_cube_level
                            ? ` Lv. ${studioUnit.arena_cube_level}`
                            : ""}
                        </span>
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Row 2: 3-Column Hairline Split — Skills (S1/S2/Burst) | Harmony Cube | Collection Doll / Favorite Item */}
              <div className="relative z-10 grid grid-cols-1 sm:grid-cols-12 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06]">
                {/* Skills S1 / S2 / Burst */}
                <div className="sm:col-span-4 px-4 py-3 flex flex-col justify-center gap-1.5">
                  <div className="text-[10.5px] font-medium text-[var(--text-subtle)]">
                    Skills
                  </div>
                  {isLoading &&
                  studioUnit.skill1_lv === null &&
                  studioUnit.skill2_lv === null &&
                  studioUnit.burst_lv === null ? (
                    <div className="skeleton-box h-5 w-36 rounded" />
                  ) : (
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      {[
                        {
                          label: "Skill 1",
                          short: "S1",
                          lv: studioUnit.skill1_lv,
                        },
                        {
                          label: "Skill 2",
                          short: "S2",
                          lv: studioUnit.skill2_lv,
                        },
                        {
                          label: "Burst",
                          short: "Burst",
                          lv: studioUnit.burst_lv,
                        },
                      ].map((sk) => {
                        const isMaxSkill = sk.lv !== null && sk.lv >= 10;
                        return (
                          <div
                            key={sk.label}
                            title={`${sk.label}${
                              sk.lv !== null ? `: Lv. ${sk.lv}/10` : ""
                            }`}
                            className="inline-flex items-baseline gap-1"
                          >
                            <span className="text-[10.5px] text-[var(--text-subtle)]">
                              {sk.short}
                            </span>
                            <span
                              className={cn(
                                "font-display tabular-nums-ui text-[15.5px] font-semibold leading-none",
                                isMaxSkill
                                  ? "text-[#efd28d]"
                                  : "text-[var(--text-primary)]"
                              )}
                            >
                              {sk.lv !== null ? (
                                <DossierMetricValue value={sk.lv} />
                              ) : (
                                "—"
                              )}
                            </span>
                            {isMaxSkill ? (
                              <span className="tabular-nums-ui text-[9px] font-semibold text-[#efd28d]/85">
                                MAX
                              </span>
                            ) : sk.lv !== null ? (
                              <span className="tabular-nums-ui text-[10px] text-[var(--text-subtle)]/75">
                                /10
                              </span>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Harmony Cube */}
                <div className="sm:col-span-3 px-4 py-3 flex flex-col justify-center gap-1 min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[10.5px] font-medium text-[var(--text-subtle)] truncate">
                      Harmony Cube
                    </span>
                    {studioUnit.cube_level != null &&
                      studioUnit.cube_level > 0 && (
                        <span
                          className="tabular-nums-ui shrink-0 text-[10.5px] font-semibold"
                          style={{ color: studioPal.cssVar }}
                        >
                          Lv. {studioUnit.cube_level}
                        </span>
                      )}
                  </div>
                  {isLoading && !studioUnit.cube_name ? (
                    <div className="skeleton-box h-4 w-28 rounded" />
                  ) : studioUnit.cube_name ? (
                    <div
                      title={studioUnit.cube_name}
                      className="text-[13px] font-semibold leading-snug text-[var(--text-primary)] truncate"
                    >
                      {studioUnit.cube_name}
                    </div>
                  ) : (
                    <div className="text-[12px] text-[var(--text-subtle)]">
                      No cube equipped
                    </div>
                  )}
                </div>

                {/* Collection Doll / Favorite Item */}
                <div className="sm:col-span-5 px-4 py-3 flex flex-col justify-center gap-1 min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className={cn(
                        "text-[10.5px] font-medium truncate",
                        hasCollectionItem
                          ? "text-[#d6b46a]"
                          : "text-[var(--text-subtle)]"
                      )}
                    >
                      {studioUnit.favorite_item_phase
                        ? "Favorite Item"
                        : "Collection Doll"}
                    </span>
                    {hasCollectionItem && (
                      <div className="tabular-nums-ui flex items-center gap-1.5 shrink-0 text-[10.5px] font-semibold text-[#efd28d]">
                        {studioUnit.favorite_item_rarity && (
                          <span>{studioUnit.favorite_item_rarity}</span>
                        )}
                        {studioUnit.favorite_item_rarity &&
                          studioUnit.favorite_item_level !== null && (
                            <span
                              aria-hidden="true"
                              className="text-[#d6b46a]/55 font-normal"
                            >
                              ·
                            </span>
                          )}
                        {studioUnit.favorite_item_level !== null && (
                          <span>Lv. {studioUnit.favorite_item_level}</span>
                        )}
                      </div>
                    )}
                  </div>

                  {isLoading && !hasCollectionItem ? (
                    <div className="skeleton-box h-4 w-32 rounded" />
                  ) : hasCollectionItem ? (
                    <div className="flex items-baseline justify-between gap-2 min-w-0">
                      <span
                        title={
                          studioUnit.favorite_item_name ||
                          (studioUnit.favorite_item_phase
                            ? "Favorite Item"
                            : "Collection Doll")
                        }
                        className="text-[13px] font-semibold leading-snug text-[var(--text-primary)] truncate"
                      >
                        {studioUnit.favorite_item_name ||
                          (studioUnit.favorite_item_phase
                            ? "Favorite Item"
                            : "Collection Doll")}
                      </span>
                      {studioUnit.favorite_item_phase != null &&
                        studioUnit.favorite_item_phase > 0 && (
                          <span className="tabular-nums-ui shrink-0 text-[10.5px] font-semibold text-[#efd28d]">
                            Phase {studioUnit.favorite_item_phase}
                          </span>
                        )}
                    </div>
                  ) : (
                    <div className="text-[12px] text-[var(--text-subtle)]">
                      No doll equipped
                    </div>
                  )}
                </div>
              </div>

              {/* Row 3: Compact 2×2 Hairline Overload Gear Matrix (Head, Torso, Arm, Leg) */}
              <div className="relative z-10 flex flex-1 flex-col bg-black/15">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 py-2.5 border-b border-white/[0.06]">
              <div className="flex items-baseline gap-2">
                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                  Overload Equipment
                </span>
                {studioOl.olPieceCount > 0 && (
                  <span
                    className={cn(
                      "tabular-nums-ui text-[11px] font-semibold",
                      studioOl.olPieceCount >= 4
                        ? "text-[#efd28d]"
                        : "text-[var(--nikke-accent)]"
                    )}
                  >
                    {studioOl.olPieceCount}/4 OL
                  </span>
                )}
              </div>

              {isLoading ? (
                <div className="skeleton-box h-4 w-44 rounded" />
              ) : (
                studioOl.totals.length > 0 && (
                  <div className="tabular-nums-ui flex flex-wrap items-center gap-y-0.5 text-[11.5px]">
                    {studioOl.totals.map((stat, idx) => (
                      <span
                        key={stat.key}
                        title={`${stat.label}: +${stat.total.toFixed(
                          2
                        )}% across ${stat.count} ${
                          stat.count === 1 ? "line" : "lines"
                        }`}
                        className="inline-flex items-baseline"
                      >
                        {idx > 0 && (
                          <span
                            aria-hidden="true"
                            className="mx-2 text-[var(--text-subtle)]/70 select-none"
                          >
                            ·
                          </span>
                        )}
                        <span
                          className={cn(
                            "inline-flex items-baseline gap-1",
                            getOlAggregateColorClass(stat)
                          )}
                        >
                          <span className="text-[var(--text-muted)]">
                            {stat.label}
                          </span>
                          <span className="font-semibold">
                            +{stat.total.toFixed(1)}%
                          </span>
                        </span>
                      </span>
                    ))}
                  </div>
                )
              )}
            </div>

            {isLoading ? (
              <div className="grid grid-cols-1 md:grid-cols-2">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className={cn(
                      "px-5 py-3 space-y-2 border-b border-white/[0.05] md:border-r md:[&:nth-child(2n)]:border-r-0",
                      i >= 2 && "md:border-b-0",
                      i === 3 && "border-b-0"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="skeleton-box h-3.5 w-14 rounded" />
                      <div className="skeleton-box h-3 w-10 rounded" />
                    </div>
                    <div className="space-y-1.5">
                      <div className="skeleton-box h-4 w-full rounded" />
                      <div className="skeleton-box h-4 w-5/6 rounded" />
                      <div className="skeleton-box h-4 w-4/5 rounded" />
                    </div>
                  </div>
                ))}
              </div>
            ) : errorMsg && equipCount === 0 ? (
              <div className="px-5 py-4 text-[12px] text-[var(--text-muted)]">
                Overload equipment details could not be loaded right now.
              </div>
            ) : equipCount > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2">
                {studioUnit.equipments.map((eq, eqIdx) => (
                  <div
                    key={eq.slot}
                    className={cn(
                      "px-5 py-2.5 space-y-1.5 border-b border-white/[0.05] md:border-r md:[&:nth-child(2n)]:border-r-0",
                      eqIdx >= equipLastRowStart && "md:border-b-0",
                      eqIdx === equipCount - 1 && "border-b-0"
                    )}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[12px] font-semibold text-[var(--text-primary)]">
                        {eq.slot}
                      </span>
                      <span
                        className={cn(
                          "tabular-nums-ui text-[11px] font-semibold",
                          eq.is_overload
                            ? "text-[var(--nikke-accent)]"
                            : "text-[var(--text-subtle)]"
                        )}
                      >
                        {eq.is_overload
                          ? `OL +${eq.level}`
                          : `T${eq.tier} +${eq.level}`}
                      </span>
                    </div>

                    {eq.effects.length > 0 ? (
                      <div className="space-y-1">
                        {eq.effects.map((ef, i) => {
                          const lv = eq.effect_levels?.[i] ?? 0;
                          const isMax = lv >= 15;
                          const isBlue = lv >= 11 && lv < 15;
                          const priority = classifyOlStatPriority(ef);
                          const parts = ef.match(
                            /^(.*?)\s+([+-]?\d+(?:\.\d+)?%?)$/
                          );
                          return (
                            <div
                              key={i}
                              title={
                                isMax
                                  ? "Max black-line roll (Tier 15)"
                                  : isBlue
                                  ? `High-tier blue roll (Tier ${lv})`
                                  : priority === "core"
                                  ? "High-priority meta stat (Elemental / ATK / Max Ammo)"
                                  : priority === "meta"
                                  ? "Valuable build stat (Crit / Charge Speed / Hit Rate)"
                                  : undefined
                              }
                              className={cn(
                                "flex items-baseline justify-between gap-2 border-l-2 pl-2 pr-1.5 py-0.5 text-[12px] tabular-nums-ui",
                                isMax
                                  ? "border-[#efd28d] bg-[#0b0a0d]/90 font-medium text-[#efd28d]"
                                  : isBlue
                                  ? "border-[#7eb5e6]/80 bg-[#7eb5e6]/[0.06] font-medium text-[#7eb5e6]"
                                  : priority === "core"
                                  ? "border-[#dfc07b]/45 text-[#dfc07b]"
                                  : priority === "meta"
                                  ? "border-[#9ec4aa]/35 text-[#9ec4aa]"
                                  : "border-transparent text-[var(--text-muted)]"
                              )}
                            >
                              {parts ? (
                                <>
                                  <span className="truncate">{parts[1]}</span>
                                  <span className="flex items-baseline gap-1.5 shrink-0">
                                    <span
                                      className={cn(
                                        "font-semibold",
                                        !isMax &&
                                          !isBlue &&
                                          priority === "normal" &&
                                          "text-[var(--text-secondary)]"
                                      )}
                                    >
                                      {parts[2]}
                                    </span>
                                    {lv > 0 && (
                                      <span
                                        className={cn(
                                          "tabular-nums-ui text-[10px] leading-none",
                                          isMax
                                            ? "font-semibold text-[#efd28d]"
                                            : isBlue
                                            ? "font-semibold text-[#7eb5e6]"
                                            : "text-[var(--text-subtle)]"
                                        )}
                                      >
                                        {isMax ? "MAX" : `T${lv}`}
                                      </span>
                                    )}
                                  </span>
                                </>
                              ) : (
                                <>
                                  <span className="truncate">{ef}</span>
                                  {lv > 0 && (
                                    <span
                                      className={cn(
                                        "tabular-nums-ui shrink-0 text-[10px] leading-none",
                                        isMax
                                          ? "font-semibold text-[#efd28d]"
                                          : isBlue
                                          ? "font-semibold text-[#7eb5e6]"
                                          : "text-[var(--text-subtle)]"
                                      )}
                                    >
                                      {isMax ? "MAX" : `T${lv}`}
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="py-0.5 text-[11.5px] text-[var(--text-subtle)]">
                        {eq.is_overload
                          ? "No Overload lines rolled"
                          : "Standard equipment · no Overload lines"}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="px-5 py-4 text-[12px] text-[var(--text-muted)]">
                No equipment equipped on this Nikke.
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
      {/* 1. Compact Single-Row Framed Ark Commander Namecard Header */}
      <header className="surface-card-lifted relative overflow-hidden rounded-2xl border border-white/[0.07] px-5 py-3.5">
        {/* Soft left atmospheric tint + whisper dither grain */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(380px 140px at 14% 50%, color-mix(in srgb, var(--nikke-accent) 12%, transparent), transparent 74%)",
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
              `nikke-hdr:${profile.game_uid || profile.nickname}`
            ),
          }}
        />
        {/* Right-side faded squad lead portrait backdrop (-inset-y-px -right-px eliminates 1px DPI slivers) */}
        {showHeaderBanner ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-y-px -right-px w-[52%] overflow-hidden"
            style={{
              maskImage:
                "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.14) 18%, rgba(0,0,0,0.62) 48%, rgba(0,0,0,0.9) 78%, black 100%)",
              WebkitMaskImage:
                "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.14) 18%, rgba(0,0,0,0.62) 48%, rgba(0,0,0,0.9) 78%, black 100%)",
            }}
          >
            <img
              src={headerBannerUrl}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setFailedBannerUrl(headerBannerUrl)}
              className="h-full w-full object-cover object-[50%_18%] opacity-[0.38]"
            />
            <div
              className="absolute inset-0"
              style={{
                background:
                  "linear-gradient(to left, rgba(16,15,20,0.88) 0%, rgba(16,15,20,0.68) 48%, rgba(16,15,20,0.28) 78%, transparent 100%)",
              }}
            />
          </div>
        ) : (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-y-px -right-px w-[58%] overflow-hidden"
            style={{
              background:
                "radial-gradient(420px 160px at 92% 42%, color-mix(in srgb, var(--nikke-pilgrim) 11%, transparent), transparent 74%), linear-gradient(to left, color-mix(in srgb, var(--nikke-accent) 7%, transparent) 0%, transparent 64%)",
            }}
          >
            <ProfileDitherOverlay
              className="right-0 top-0 h-full w-56 opacity-[0.22]"
              style={{
                maskImage: CORNER_DITHER_TR_MASK,
                WebkitMaskImage: CORNER_DITHER_TR_MASK,
                backgroundPosition: hashProfileDitherOffset(
                  `nikke-hdr-r:${profile.game_uid || profile.nickname}`
                ),
              }}
            />
          </div>
        )}

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          {/* Left Commander Identity */}
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <PortraitFrame
              src={profile.avatar_url || profile.top_squad[0]?.avatar_url}
              fallbackSrc={profile.top_squad[0]?.avatar_url}
              alt={profile.nickname}
              fallbackText={profile.nickname || "NK"}
              variant="avatar"
              shape="rounded"
              isCroppedFace
              focalPosition="50% 20%"
              accentColor="var(--nikke-accent)"
              className="h-[52px] w-[52px] shrink-0 rounded-xl border border-white/[0.12] bg-[#161519]"
            />

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <h1 className="font-display text-[24px] font-semibold tracking-[-0.02em] leading-tight text-[var(--text-primary)] truncate">
                  {profile.nickname}
                </h1>
              </div>

              {/* Clean inline dot-separated metadata rail */}
              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-[var(--text-muted)] [text-shadow:0_1px_6px_rgba(12,11,14,0.85)]">
                <span className="tabular-nums-ui font-medium text-[var(--nikke-accent)] whitespace-nowrap">
                  Commander Lv. {profile.commander_level}
                </span>
                {profile.union_name && (
                  <span className="whitespace-nowrap inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="text-[var(--text-subtle)]/65"
                    >
                      ·
                    </span>
                    <span className="tabular-nums-ui text-[var(--text-secondary)]">
                      {profile.union_name}
                      {profile.union_level ? ` Lv. ${profile.union_level}` : ""}
                    </span>
                  </span>
                )}
                {profile.server_name && (
                  <span className="whitespace-nowrap inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="text-[var(--text-subtle)]/65"
                    >
                      ·
                    </span>
                    <span>{profile.server_name}</span>
                  </span>
                )}
                {profile.game_uid && (
                  <span className="whitespace-nowrap inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="text-[var(--text-subtle)]/65"
                    >
                      ·
                    </span>
                    <MaskedUid
                      uid={profile.game_uid}
                      prefix="UID"
                      copyLabel="NIKKE UID"
                    />
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right Borderless Inline 4-Metric Readout */}
          {headerMetrics.length > 0 && (
            <div className="flex items-center divide-x divide-white/[0.1] shrink-0 [text-shadow:0_1px_8px_rgba(12,11,14,0.9)]">
              {headerMetrics.map((m) => (
                <div
                  key={m.label}
                  className="px-3 first:pl-0 last:pr-0 text-left"
                >
                  <div className="text-[10.5px] font-medium leading-none text-[var(--text-secondary)]/85 whitespace-nowrap">
                    {m.label}
                  </div>
                  <div
                    className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)] whitespace-nowrap"
                    style={m.accent ? { color: m.accent } : undefined}
                  >
                    <DossierMetricValue value={m.value} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </header>

      {/* Full-Bleed NIKKE Build Studio OR Tabbed Profile Body */}
      <AnimatePresence mode="wait" initial={false}>
        {studioUnit ? (
          <motion.div
            key="nikke-build-studio"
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
            {renderUnitBuildStudio()}
          </motion.div>
        ) : (
          <motion.div
            key="nikke-tabbed-body"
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
            {/* Gliding Underline Sub-Navigation */}
            {profile.roster.length > 0 && (
              <ProfileTabs
                accentColor="var(--nikke-accent)"
                value={activeTab}
                options={tabOptions}
                onChange={(next) => setActiveTab(next)}
              />
            )}

            <ProfileTabPanel
              tabKey={activeTab}
              direction={tabDir}
              className="space-y-5"
            >
              {/* SUMMARY TAB */}
              {activeTab === "overview" && (
                <div className="space-y-5">
                  {/* BAND 1 — Full-Width Live NIKKE Squad Spotlight + 5-Across Squad Selector */}
                  {displayedSquad.length > 0 && spotlightUnit ? (
                    <section
                      aria-label="Live NIKKE squad spotlight"
                      className="space-y-2.5"
                    >
                      {/* Squad Controls Bar */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-baseline gap-2.5">
                          <h2 className="text-[13px] font-semibold text-[var(--text-primary)]">
                            {squadView === "pinned" && hasPinnedSquad
                              ? "Pinned squad"
                              : "Top 5 combat power squad"}
                          </h2>
                          {displayedSquadCp > 0 && (
                            <span className="tabular-nums-ui text-[11.5px] font-medium text-[var(--text-muted)]">
                              <NumberFlow
                                value={displayedSquadCp}
                                suffix=" CP"
                                animated={enableAnimations}
                                spinTiming={FAST_NUMBER_SPIN_TIMING}
                              />
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-3">
                          {hasPinnedSquad && (
                            <SegmentedControl
                              size="sm"
                              value={squadView}
                              options={[
                                { id: "pinned", label: "Pinned squad" },
                                { id: "top", label: "Top 5 CP" },
                              ]}
                              onChange={(next) => {
                                setSquadView(next);
                                setSpotlightDir(next === "top" ? 1 : -1);
                                setSpotlightCode(null);
                                setSpotlightCopied(false);
                              }}
                            />
                          )}
                          {profile.roster.length > 5 && (
                            <button
                              type="button"
                              onClick={() => setActiveTab("roster")}
                              className="btn-press text-[11.5px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
                            >
                              View all {profile.roster.length}
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Full-Width Live NIKKE Spotlight Stage */}
                      <div
                        className="surface-card relative rounded-2xl border border-white/[0.06] overflow-hidden transition-[background-image] duration-300"
                        style={{
                          backgroundImage: `radial-gradient(520px 340px at 16% 28%, color-mix(in srgb, ${spotlightPal.bright} 16%, transparent), transparent 74%)`,
                        }}
                      >
                        <div className="flex flex-col md:flex-row min-h-[286px]">
                          {/* Left Portrait Stage — Portrait-Proportioned, Overlapped Simultaneous Directional Slide */}
                          <div className="relative min-h-[244px] md:min-h-[294px] md:w-[228px] lg:w-[244px] shrink-0 overflow-hidden bg-[#131215]">
                            <AnimatePresence
                              initial={false}
                              custom={spotlightDir}
                            >
                              <motion.div
                                key={spotlightUnit.name_code}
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
                                    spotlightUnit.portrait_url ||
                                    spotlightUnit.avatar_url
                                  }
                                  fallbackSrc={spotlightUnit.avatar_url}
                                  alt={spotlightUnit.name}
                                  variant="bust"
                                  focalPosition={
                                    spotlightUnit.portrait_url
                                      ? "50% 14%"
                                      : "50% 50%"
                                  }
                                  scrim={false}
                                  accentColor={spotlightPal.bright}
                                  className="!absolute inset-0 h-full w-full !bg-transparent"
                                />
                              </motion.div>
                            </AnimatePresence>

                            {/* Smooth right-edge gradient dissolve into --bg-surface */}
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 z-20 hidden md:block"
                              style={{
                                background:
                                  "linear-gradient(to right, transparent 58%, color-mix(in srgb, var(--bg-surface) 54%, transparent) 84%, var(--bg-surface) 99%)",
                              }}
                            />
                            {/* Soft bottom fade */}
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-16"
                              style={{
                                background:
                                  "linear-gradient(to top, var(--bg-surface) 0%, color-mix(in srgb, var(--bg-surface) 58%, transparent) 46%, transparent 100%)",
                              }}
                            />
                          </div>

                          {/* Right Spotlight Build Sheet */}
                          <motion.div
                            key={`nikke-spotlight-sheet-${spotlightUnit.name_code}`}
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
                              "flex-1 min-w-0 relative z-20 px-6 py-4.5 flex flex-col justify-between gap-3.5 overflow-hidden",
                              showDitherTextures && "surface-dot-grid"
                            )}
                          >
                            {/* Subtle Halcyon dither bloom + whisper ASCII halftone strictly in open negative space */}
                            <ProfileDitherOverlay
                              className="right-0 top-0 h-28 w-52 max-w-[46%] opacity-[0.22]"
                              style={{
                                maskImage: CORNER_DITHER_TR_MASK,
                                WebkitMaskImage: CORNER_DITHER_TR_MASK,
                                backgroundPosition: hashProfileDitherOffset(
                                  `nikke-spot:${spotlightUnit.name_code}`
                                ),
                              }}
                            />
                            <AsciiHalftoneAccent
                              variant="corner"
                              className="absolute right-6 bottom-[54px] hidden sm:block text-right opacity-85"
                            />

                            {/* Identity Header */}
                            <div className="relative z-10 space-y-1">
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <h3 className="font-display text-[22px] font-semibold tracking-[-0.02em] leading-tight text-[var(--text-primary)] truncate">
                                  {spotlightUnit.name}
                                </h3>
                                <span className="tabular-nums-ui shrink-0 text-[11px] font-medium text-[var(--text-subtle)]">
                                  {spotlightIndex >= 0
                                    ? `Slot ${String(
                                        spotlightIndex + 1
                                      ).padStart(2, "0")}`
                                    : ""}
                                  {spotlightUnit.rarity
                                    ? `${spotlightIndex >= 0 ? " · " : ""}${
                                        spotlightUnit.rarity
                                      }`
                                    : ""}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[var(--text-muted)]">
                                <span
                                  className="font-medium"
                                  style={{ color: spotlightPal.cssVar }}
                                >
                                  {spotlightUnit.manufacturer}
                                </span>
                                {spotlightUnit.burst && (
                                  <>
                                    <span
                                      aria-hidden="true"
                                      className="text-[var(--text-subtle)]/65"
                                    >
                                      ·
                                    </span>
                                    <span className="font-semibold text-[var(--nikke-accent)]">
                                      Burst {spotlightUnit.burst}
                                    </span>
                                  </>
                                )}
                                {spotlightUnit.element && (
                                  <>
                                    <span
                                      aria-hidden="true"
                                      className="text-[var(--text-subtle)]/65"
                                    >
                                      ·
                                    </span>
                                    <span className="inline-flex items-center gap-1.5">
                                      <span
                                        aria-hidden="true"
                                        className="h-1.5 w-1.5 rounded-full shrink-0"
                                        style={{
                                          backgroundColor: getNikkeElementAccent(
                                            spotlightUnit.element
                                          ),
                                        }}
                                      />
                                      <span>{spotlightUnit.element}</span>
                                    </span>
                                  </>
                                )}
                                {spotlightUnit.weapon_type && (
                                  <>
                                    <span
                                      aria-hidden="true"
                                      className="text-[var(--text-subtle)]/65"
                                    >
                                      ·
                                    </span>
                                    <span>{spotlightUnit.weapon_type}</span>
                                  </>
                                )}
                                {spotlightUnit.class_name && (
                                  <>
                                    <span
                                      aria-hidden="true"
                                      className="text-[var(--text-subtle)]/65"
                                    >
                                      ·
                                    </span>
                                    <span>{spotlightUnit.class_name}</span>
                                  </>
                                )}
                                <span
                                  aria-hidden="true"
                                  className="text-[var(--text-subtle)]/65"
                                >
                                  ·
                                </span>
                                <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                                  Lv. {spotlightUnit.level}
                                </span>
                              </div>
                            </div>

                            {/* 4 Clean Hairline KPIs */}
                            <div className="relative z-10 grid grid-cols-2 sm:grid-cols-4 gap-y-3 sm:divide-x sm:divide-white/[0.06] pt-0.5">
                              {/* Combat Power */}
                              <div className="min-w-0 sm:pr-3">
                                <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                                  Combat Power
                                </div>
                                <div className="mt-1 flex items-baseline gap-1.5">
                                  <span className="font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)] whitespace-nowrap">
                                    <DossierMetricValue
                                      value={spotlightUnit.combat}
                                    />
                                  </span>
                                  <span className="text-[10.5px] font-medium text-[var(--text-subtle)]">
                                    CP
                                  </span>
                                </div>
                              </div>

                              {/* Limit Break */}
                              <div className="min-w-0 sm:pl-4 sm:pr-3">
                                <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                                  Limit Break
                                </div>
                                <div className="mt-1 flex items-baseline gap-1.5">
                                  <span
                                    className="font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em] whitespace-nowrap"
                                    style={{ color: spotlightPal.cssVar }}
                                  >
                                    {formatLimitBreakLabel(spotlightUnit)}
                                  </span>
                                  {spotlightUnit.core_level > 0 && (
                                    <span className="tabular-nums-ui text-[10.5px] font-medium text-[var(--text-subtle)]">
                                      ★{spotlightUnit.limit_break}
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* Skills (S1 / S2 / Burst) */}
                              <div className="min-w-0 sm:pl-4 sm:pr-3">
                                <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                                  Skills
                                </div>
                                <div className="mt-1">
                                  {isSpotlightLoading &&
                                  spotlightUnit.skill1_lv === null &&
                                  spotlightUnit.skill2_lv === null &&
                                  spotlightUnit.burst_lv === null ? (
                                    <div className="skeleton-box h-5 w-24 rounded" />
                                  ) : spotlightUnit.skill1_lv !== null ||
                                    spotlightUnit.skill2_lv !== null ||
                                    spotlightUnit.burst_lv !== null ? (
                                    <span className="font-display tabular-nums-ui inline-flex items-baseline gap-1 text-[20px] font-semibold leading-none tracking-[-0.02em]">
                                      {[
                                        spotlightUnit.skill1_lv,
                                        spotlightUnit.skill2_lv,
                                        spotlightUnit.burst_lv,
                                      ].map((lv, idx) => (
                                        <span
                                          key={idx}
                                          className="inline-flex items-baseline gap-1"
                                        >
                                          {idx > 0 && (
                                            <span
                                              aria-hidden="true"
                                              className="text-[14px] font-normal text-[var(--text-subtle)]/55"
                                            >
                                              /
                                            </span>
                                          )}
                                          <span
                                            className={
                                              lv !== null && lv >= 10
                                                ? "text-[#efd28d]"
                                                : "text-[var(--text-primary)]"
                                            }
                                          >
                                            {lv ?? "—"}
                                          </span>
                                        </span>
                                      ))}
                                    </span>
                                  ) : (
                                    <span className="font-display text-[18px] font-semibold leading-none text-[var(--text-subtle)]">
                                      —
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* Overload */}
                              <div className="min-w-0 sm:pl-4">
                                <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                                  Overload
                                </div>
                                <div className="mt-1">
                                  {isSpotlightLoading &&
                                  spotlightUnit.equipments.length === 0 ? (
                                    <div className="skeleton-box h-5 w-24 rounded" />
                                  ) : spotlightUnit.detail_loaded ||
                                    spotlightUnit.equipments.length > 0 ? (
                                    <div className="flex flex-col gap-0.5">
                                      <span
                                        className={cn(
                                          "font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em] whitespace-nowrap",
                                          spotlightOl.olPieceCount >= 4
                                            ? "text-[#efd28d]"
                                            : spotlightOl.olPieceCount > 0
                                            ? "text-[var(--nikke-accent)]"
                                            : "text-[var(--text-muted)]"
                                        )}
                                      >
                                        {spotlightOl.olPieceCount}/4 OL
                                      </span>
                                      {(spotlightOl.maxRollCount > 0 ||
                                        spotlightOl.blueRollCount > 0) && (
                                        <span className="tabular-nums-ui flex items-center gap-1.5 text-[10.5px] font-semibold leading-tight">
                                          {spotlightOl.maxRollCount > 0 && (
                                            <span className="text-[#efd28d]">
                                              {spotlightOl.maxRollCount} T15
                                            </span>
                                          )}
                                          {spotlightOl.maxRollCount > 0 &&
                                            spotlightOl.blueRollCount > 0 && (
                                              <span
                                                aria-hidden="true"
                                                className="text-[var(--text-subtle)]/60 font-normal"
                                              >
                                                ·
                                              </span>
                                            )}
                                          {spotlightOl.blueRollCount > 0 && (
                                            <span className="text-[#7eb5e6]">
                                              {spotlightOl.blueRollCount} Blue
                                            </span>
                                          )}
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="font-display text-[18px] font-semibold leading-none text-[var(--text-subtle)]">
                                      —
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* Harmony Cube & Collection Doll / Favorite Item One-Liner (+ Top OL Totals) */}
                            <div className="relative z-10 border-t border-white/[0.06] pt-2.5 space-y-1.5">
                              {isSpotlightLoading &&
                              !spotlightUnit.cube_name &&
                              !spotlightUnit.favorite_item_name &&
                              spotlightUnit.favorite_item_level === null ? (
                                <div className="flex items-center gap-2 text-[11.5px] text-[var(--text-muted)]">
                                  <PixelLoader variant="verifying" size={12} />
                                  <span>
                                    Syncing Cube, Doll &amp; Overload rolls…
                                  </span>
                                </div>
                              ) : (
                                <>
                                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[12px]">
                                    <span className="inline-flex items-baseline gap-1.5 min-w-0">
                                      <span className="text-[var(--text-subtle)]">
                                        Cube
                                      </span>
                                      {spotlightUnit.cube_name ? (
                                        <>
                                          <span className="font-medium text-[var(--text-primary)] truncate">
                                            {spotlightUnit.cube_name}
                                          </span>
                                          {spotlightUnit.cube_level != null &&
                                            spotlightUnit.cube_level > 0 && (
                                              <span
                                                className="tabular-nums-ui text-[11px] font-semibold shrink-0"
                                                style={{
                                                  color: spotlightPal.cssVar,
                                                }}
                                              >
                                                Lv. {spotlightUnit.cube_level}
                                              </span>
                                            )}
                                        </>
                                      ) : (
                                        <span className="text-[var(--text-muted)]">
                                          None
                                        </span>
                                      )}
                                    </span>

                                    <span
                                      aria-hidden="true"
                                      className="text-[var(--text-subtle)]/60"
                                    >
                                      ·
                                    </span>

                                    <span className="inline-flex items-baseline gap-1.5 min-w-0">
                                      <span
                                        className={
                                          spotlightUnit.favorite_item_name ||
                                          spotlightUnit.favorite_item_phase ||
                                          spotlightUnit.favorite_item_level !==
                                            null
                                            ? "text-[#d6b46a]"
                                            : "text-[var(--text-subtle)]"
                                        }
                                      >
                                        {spotlightUnit.favorite_item_phase
                                          ? "Favorite Item"
                                          : "Collection Doll"}
                                      </span>
                                      {spotlightUnit.favorite_item_name ||
                                      spotlightUnit.favorite_item_phase ||
                                      spotlightUnit.favorite_item_level !==
                                        null ? (
                                        <>
                                          <span className="font-medium text-[var(--text-primary)] truncate">
                                            {spotlightUnit.favorite_item_name ||
                                              (spotlightUnit.favorite_item_phase
                                                ? "Favorite Item"
                                                : "Collection Doll")}
                                          </span>
                                          <span className="tabular-nums-ui text-[11px] font-semibold text-[#efd28d] shrink-0">
                                            {[
                                              spotlightUnit.favorite_item_rarity,
                                              spotlightUnit.favorite_item_level !==
                                              null
                                                ? `Lv. ${spotlightUnit.favorite_item_level}`
                                                : "",
                                              spotlightUnit.favorite_item_phase
                                                ? `Phase ${spotlightUnit.favorite_item_phase}`
                                                : "",
                                            ]
                                              .filter(Boolean)
                                              .join(" · ")}
                                          </span>
                                        </>
                                      ) : (
                                        <span className="text-[var(--text-muted)]">
                                          None
                                        </span>
                                      )}
                                    </span>
                                  </div>

                                  {spotlightOl.totals.length > 0 && (
                                    <div className="tabular-nums-ui flex flex-wrap items-baseline gap-y-0.5 text-[11px]">
                                      {spotlightOl.totals
                                        .slice(0, 3)
                                        .map((stat, idx) => (
                                          <span
                                            key={stat.key}
                                            className="inline-flex items-baseline"
                                          >
                                            {idx > 0 && (
                                              <span
                                                aria-hidden="true"
                                                className="mx-1.5 text-[var(--text-subtle)]/65"
                                              >
                                                ·
                                              </span>
                                            )}
                                            <span
                                              className={cn(
                                                "inline-flex items-baseline gap-1",
                                                getOlAggregateColorClass(stat)
                                              )}
                                            >
                                              <span className="text-[var(--text-subtle)]">
                                                {stat.label}
                                              </span>
                                              <span className="font-semibold">
                                                +{stat.total.toFixed(1)}%
                                              </span>
                                            </span>
                                          </span>
                                        ))}
                                    </div>
                                  )}
                                </>
                              )}
                            </div>

                            {/* Action Footer */}
                            <div className="relative z-10 border-t border-white/[0.06] pt-2.5 flex flex-wrap items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  openStudio(spotlightUnit, "overview")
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
                      </div>

                      {/* 5-Across Squad Selector (01–05) with Hollow Glowing layoutId Focus Ring */}
                      {displayedSquad.length > 1 && (
                        <div
                          role="listbox"
                          aria-label="Squad members"
                          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5"
                        >
                          {displayedSquad.map((u, slotIdx) => {
                            const pal = getNikkeManufacturerPalette(
                              u.manufacturer
                            );
                            const isActive =
                              u.name_code === spotlightUnit.name_code;
                            const slotNum = String(slotIdx + 1).padStart(
                              2,
                              "0"
                            );
                            const olCount = countOverloadPieces(u);
                            const hasEquipData =
                              u.detail_loaded || u.equipments.length > 0;

                            return (
                              <motion.button
                                key={u.name_code}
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
                                title={`${u.name} · ${u.manufacturer} · Burst ${
                                  u.burst
                                } · ${u.combat.toLocaleString()} CP${
                                  hasEquipData ? ` · OL ${olCount}/4` : ""
                                }`}
                                onClick={() => selectSpotlight(u.name_code)}
                                style={
                                  isActive
                                    ? {
                                        backgroundColor: `color-mix(in srgb, ${pal.cssVar} 11%, var(--bg-elevated))`,
                                      }
                                    : undefined
                                }
                                className={cn(
                                  "group relative flex items-center gap-2 rounded-xl border px-2 py-2 text-left transition-[background-color,border-color,color] duration-200",
                                  isActive
                                    ? "z-20 border-transparent text-[var(--text-primary)]"
                                    : "z-0 border-white/[0.06] bg-[var(--bg-surface)]/80 text-[var(--text-secondary)] hover:border-white/[0.14] hover:bg-[var(--bg-elevated)]"
                                )}
                              >
                                {isActive && (
                                  <motion.span
                                    layoutId="nikke-spotlight-active-frame"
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

                                <div className="relative z-10 h-9 w-9 shrink-0 overflow-hidden rounded-lg">
                                  <PortraitFrame
                                    src={u.avatar_url || u.portrait_url}
                                    fallbackSrc={u.portrait_url}
                                    alt={u.name}
                                    variant="avatar"
                                    isCroppedFace
                                    focalPosition="50% 22%"
                                    accentColor={pal.cssVar}
                                    className="h-full w-full rounded-lg border-0 transition-transform duration-200 group-hover:scale-[1.05]"
                                  />
                                </div>

                                <div className="relative z-10 min-w-0 flex-1">
                                  <div className="truncate text-[12px] font-medium leading-tight text-[var(--text-primary)]">
                                    {u.name}
                                  </div>
                                  <div className="mt-1 flex items-baseline gap-1 tabular-nums-ui whitespace-nowrap text-[10.5px] leading-none">
                                    <span className="font-medium text-[var(--text-subtle)]">
                                      {slotNum}
                                    </span>
                                    <span
                                      aria-hidden="true"
                                      className="text-[var(--text-subtle)]/50"
                                    >
                                      ·
                                    </span>
                                    {u.burst && (
                                      <>
                                        <span
                                          className="font-semibold"
                                          style={{ color: pal.cssVar }}
                                        >
                                          B{u.burst}
                                        </span>
                                        <span
                                          aria-hidden="true"
                                          className="text-[var(--text-subtle)]/50"
                                        >
                                          ·
                                        </span>
                                      </>
                                    )}
                                    <span className="text-[var(--text-muted)]">
                                      {u.combat.toLocaleString()}
                                    </span>
                                  </div>
                                </div>
                              </motion.button>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  ) : (
                    <div className="surface-card rounded-2xl p-6 text-[12.5px] text-[var(--text-muted)]">
                      No squad members available for this account.
                    </div>
                  )}

                  {/* BAND 2 — De-Boxed Campaign & Commander Progression Hairline Strip */}
                  {campaignProgressionCells.length > 0 && (
                    <section
                      aria-label="Campaign and progression summary"
                      className="surface-card relative rounded-2xl border border-white/[0.06] overflow-hidden"
                    >
                      <ProfileDitherOverlay
                        className="right-0 bottom-0 h-16 w-40 opacity-[0.18]"
                        style={{
                          maskImage: CORNER_DITHER_BR_MASK,
                          WebkitMaskImage: CORNER_DITHER_BR_MASK,
                          backgroundPosition: hashProfileDitherOffset(
                            `nikke-prog:${profile.game_uid || profile.nickname}`
                          ),
                        }}
                      />
                      <div
                        className={cn(
                          "relative z-10 grid grid-cols-2 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06]",
                          campaignProgressionCells.length >= 6
                            ? "lg:grid-cols-6"
                            : campaignProgressionCells.length === 5
                            ? "lg:grid-cols-5"
                            : "lg:grid-cols-4"
                        )}
                      >
                        {campaignProgressionCells.map((cell) => (
                          <div
                            key={cell.label}
                            title={cell.title}
                            className="px-4 py-3 min-w-0"
                          >
                            <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                              {cell.label}
                            </div>
                            <div
                              className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold leading-tight tracking-[-0.015em] text-[var(--text-primary)] truncate"
                              style={
                                cell.accent
                                  ? { color: cell.accent }
                                  : undefined
                              }
                            >
                              <DossierMetricValue value={cell.value} />
                            </div>
                            {cell.sub && (
                              <div className="mt-0.5 tabular-nums-ui text-[10.5px] leading-snug text-[var(--text-muted)] truncate">
                                {cell.sub}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* BAND 3 — Ark Progression: Towers, Simulation Room Overclock, Outpost & Recycling Room */}
                  {hasProgressionSection && (
                    <section
                      aria-label="Ark towers, overclock, outpost and recycling room"
                      className={cn(
                        "surface-card relative rounded-2xl border border-white/[0.06] overflow-hidden grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.06]",
                        showDitherTextures && "surface-dot-grid"
                      )}
                    >
                      {/* Left (7): Manufacturer Towers + Sim Overclock + Outpost Facilities */}
                      <div
                        className={cn(
                          "relative z-10 divide-y divide-white/[0.06]",
                          profile.recycle_room ? "lg:col-span-7" : "lg:col-span-12"
                        )}
                      >
                        {towerCells.length > 0 && (
                          <div className="p-4 sm:px-5 space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text-primary)]">
                                <Building
                                  aria-hidden="true"
                                  className="h-3.5 w-3.5 text-[var(--nikke-accent)]"
                                />
                                <span>Tribe &amp; Manufacturer Towers</span>
                              </div>
                              <AsciiHalftoneAccent
                                variant="rail"
                                className="hidden sm:block opacity-75"
                              />
                            </div>
                            <div
                              className={cn(
                                "grid gap-y-2.5 sm:divide-x sm:divide-white/[0.06]",
                                towerCells.length >= 5
                                  ? "grid-cols-2 sm:grid-cols-5"
                                  : towerCells.length === 4
                                  ? "grid-cols-2 sm:grid-cols-4"
                                  : "grid-cols-2 sm:grid-cols-3"
                              )}
                            >
                              {towerCells.map((t, idx) => (
                                <div
                                  key={t.label}
                                  className={cn(
                                    "min-w-0",
                                    idx > 0 && "sm:pl-3.5",
                                    idx < towerCells.length - 1 && "sm:pr-2.5"
                                  )}
                                >
                                  <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                                    {t.label}
                                  </div>
                                  <div
                                    className="font-display tabular-nums-ui mt-0.5 text-[17px] font-semibold leading-tight"
                                    style={{ color: t.color }}
                                  >
                                    <DossierMetricValue value={`F${t.val}`} />
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {profile.sim_overclock && (
                          <div className="p-4 sm:px-5 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text-primary)]">
                                <Shield
                                  aria-hidden="true"
                                  className="h-3.5 w-3.5 text-[var(--nikke-elysion)]"
                                />
                                <span>Simulation Room Overclock</span>
                              </span>
                              {!hasOverclockScores && (
                                <span className="text-[11.5px] text-[var(--text-muted)]">
                                  No Overclock clears recorded yet
                                </span>
                              )}
                            </div>
                            {hasOverclockScores && (
                              <div className="grid grid-cols-3 divide-x divide-white/[0.06]">
                                {[
                                  {
                                    label: "Current cycle",
                                    val: profile.sim_overclock
                                      .current_sub_season,
                                    accent: "var(--nikke-elysion)",
                                  },
                                  {
                                    label: "Latest season",
                                    val: profile.sim_overclock.latest_season,
                                  },
                                  {
                                    label: "All-time best",
                                    val: profile.sim_overclock.all_time_best,
                                    accent: "var(--nikke-missilis)",
                                  },
                                ].map((row, idx) => (
                                  <div
                                    key={row.label}
                                    className={cn(
                                      "min-w-0",
                                      idx > 0 && "pl-3.5",
                                      idx < 2 && "pr-3"
                                    )}
                                  >
                                    <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                                      {row.label}
                                    </div>
                                    <div
                                      className="font-display tabular-nums-ui mt-0.5 text-[15px] font-semibold leading-tight"
                                      style={{
                                        color:
                                          row.val > 0
                                            ? row.accent ??
                                              "var(--text-primary)"
                                            : "var(--text-muted)",
                                      }}
                                    >
                                      {row.val > 0 ? (
                                        <NumberFlow
                                          value={row.val}
                                          prefix="Ratio "
                                          animated={enableAnimations}
                                          spinTiming={FAST_NUMBER_SPIN_TIMING}
                                        />
                                      ) : (
                                        "Not cleared"
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {profile.outpost_details && (
                          <div className="p-4 sm:px-5 space-y-2">
                            <div className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                              Outpost facilities
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-5 gap-y-1 text-[11.5px]">
                              {[
                                ...(profile.outpost_level > 0
                                  ? [
                                      {
                                        label: "Defense",
                                        val: `Lv. ${profile.outpost_level}`,
                                      },
                                    ]
                                  : []),
                                {
                                  label: "Infra Core",
                                  val: `Stage ${profile.outpost_details.infra_core_level}`,
                                },
                                {
                                  label: "Synchro slots",
                                  val: `${profile.outpost_details.synchro_slots_used} filled`,
                                },
                                {
                                  label: "Tactics Academy",
                                  val: (() => {
                                    const rawC =
                                      profile.outpost_details
                                        .tactic_academy_class;
                                    const rawL =
                                      profile.outpost_details
                                        .tactic_academy_lesson;
                                    const cls =
                                      rawC >= 1000
                                        ? Math.floor(rawC / 1000)
                                        : rawC;
                                    const les =
                                      rawL >= 1000 ? rawL % 1000 : rawL;
                                    return `${cls}-${les}`;
                                  })(),
                                },
                                {
                                  label: "Jukebox tracks",
                                  val: profile.outpost_details.jukebox_count.toLocaleString(),
                                },
                                {
                                  label: "Lost Relics",
                                  val: profile.outpost_details.lost_relics_total.toLocaleString(),
                                },
                              ].map((item) => (
                                <div
                                  key={item.label}
                                  className="flex items-baseline justify-between gap-2 border-b border-white/[0.05] py-1.5"
                                >
                                  <span className="text-[var(--text-muted)] truncate">
                                    {item.label}
                                  </span>
                                  <span className="tabular-nums-ui shrink-0 font-medium text-[var(--text-primary)]">
                                    {item.val}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Right (5): Recycling Room */}
                      {profile.recycle_room && (
                        <div
                          className={cn(
                            "relative z-10 p-4 sm:px-5 space-y-3.5 overflow-hidden",
                            towerCells.length > 0 ||
                              profile.sim_overclock ||
                              profile.outpost_details
                              ? "lg:col-span-5"
                              : "lg:col-span-12"
                          )}
                        >
                          <ProfileDitherOverlay
                            className="right-0 bottom-0 h-24 w-44 max-w-[65%] opacity-[0.22]"
                            style={{
                              maskImage: CORNER_DITHER_BR_MASK,
                              WebkitMaskImage: CORNER_DITHER_BR_MASK,
                              backgroundPosition: hashProfileDitherOffset(
                                `nikke-recycle:${profile.game_uid || "ark"}`
                              ),
                            }}
                          />
                          <div className="relative z-10 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text-primary)]">
                              <Layers
                                aria-hidden="true"
                                className="h-3.5 w-3.5 text-[var(--nikke-missilis)]"
                              />
                              <span>Recycling Room</span>
                            </div>
                            <AsciiHalftoneAccent
                              variant="rail"
                              className="opacity-75"
                            />
                          </div>

                          <div className="relative z-10 grid grid-cols-2 gap-x-5 gap-y-1 text-[11.5px]">
                            {[
                              {
                                label: "General",
                                val: profile.recycle_room.general,
                              },
                              {
                                label: "Attacker",
                                val: profile.recycle_room.attacker,
                              },
                              {
                                label: "Defender",
                                val: profile.recycle_room.defender,
                              },
                              {
                                label: "Supporter",
                                val: profile.recycle_room.supporter,
                              },
                            ].map((r) => (
                              <div
                                key={r.label}
                                className="flex items-baseline justify-between gap-2 border-b border-white/[0.05] py-1.5"
                              >
                                <span className="text-[var(--text-muted)]">
                                  {r.label}
                                </span>
                                <span className="tabular-nums-ui font-semibold text-[var(--text-primary)]">
                                  <DossierMetricValue value={`Lv. ${r.val}`} />
                                </span>
                              </div>
                            ))}
                          </div>

                          {recycleManufacturers.length > 0 && (
                            <div className="relative z-10 space-y-1.5 pt-1">
                              <div className="text-[11px] font-medium text-[var(--text-subtle)]">
                                Manufacturer research
                              </div>
                              <div className="divide-y divide-white/[0.05] text-[11.5px]">
                                {recycleManufacturers.map((m) => (
                                  <div
                                    key={m.label}
                                    className="flex items-center justify-between gap-2 py-1.5 first:pt-0.5 last:pb-0"
                                  >
                                    <span className="flex items-center gap-2 text-[var(--text-secondary)]">
                                      <span
                                        aria-hidden="true"
                                        className="h-1.5 w-1.5 rounded-full"
                                        style={{ backgroundColor: m.color }}
                                      />
                                      <span>{m.label}</span>
                                    </span>
                                    <span className="tabular-nums-ui font-semibold text-[var(--text-primary)]">
                                      <DossierMetricValue
                                        value={`Lv. ${m.val}`}
                                      />
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </section>
                  )}

                  {/* BAND 4 — Account Currencies Hairline Ledger */}
                  {currencyCells.length > 0 && (
                    <section
                      aria-label="Commander currencies and resources"
                      className="surface-card relative rounded-2xl border border-white/[0.06] overflow-hidden"
                    >
                      <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-2.5 border-b border-white/[0.06]">
                        <h3 className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                          Currencies &amp; resources
                        </h3>
                        <AsciiHalftoneAccent
                          variant="rail"
                          className="hidden sm:block opacity-75"
                        />
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8">
                        {currencyCells.map((cell, idx) => (
                          <div
                            key={cell.label}
                            title={cell.title}
                            className={cn(
                              "px-4 py-3 min-w-0 border-b border-white/[0.05] xl:border-b-0 odd:border-r sm:odd:border-r-0 sm:[&:not(:nth-child(4n))]:border-r xl:[&:not(:nth-child(4n))]:border-r-0 xl:[&:not(:last-child)]:border-r",
                              idx >= 4 && "sm:border-b-0",
                              idx >= 6 && "border-b-0"
                            )}
                          >
                            <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                              {cell.label}
                            </div>
                            <div
                              className="font-display tabular-nums-ui mt-1 text-[15.5px] font-semibold leading-tight truncate"
                              style={{
                                color: cell.accent ?? "var(--text-primary)",
                              }}
                            >
                              {cell.compact ? (
                                <CompactMetricFlow
                                  value={cell.raw}
                                  animated={enableAnimations}
                                />
                              ) : (
                                <DossierMetricValue value={cell.raw} />
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              )}

              {/* ROSTER TAB (160 NIKKEs) */}
              {activeTab === "roster" && (
                <section className="space-y-3.5">
                  <RosterToolbar
                    search={rosterSearch}
                    onSearchChange={(val) => {
                      setRosterSearch(val);
                      setRosterPage(0);
                    }}
                    searchPlaceholder="Search NIKKEs by name, weapon, element…"
                    sortValue={rosterSort}
                    sortOptions={NIKKE_SORT_OPTIONS}
                    onSortChange={(next) => {
                      setRosterSort(next as NikkeRosterSort);
                      setRosterPage(0);
                    }}
                    filterGroups={rosterFilterGroups}
                    totalCount={profile.roster.length}
                    filteredCount={filteredRoster.length}
                    itemLabel="NIKKEs"
                    onClearAll={clearRosterFilters}
                  />

                  {pagedRoster.length > 0 ? (
                    <>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
                        {pagedRoster.map((u) => {
                          const pal = getNikkeManufacturerPalette(
                            u.manufacturer
                          );
                          const olCount = countOverloadPieces(u);
                          const coreBadge =
                            u.core_level > 0
                              ? `+${u.core_level}`
                              : u.limit_break >= 3
                              ? "MLB"
                              : u.limit_break > 0
                              ? `★${u.limit_break}`
                              : u.rarity || null;
                          const hasProgression =
                            u.core_level > 0 || u.limit_break > 0;
                          return (
                            <button
                              key={u.name_code}
                              type="button"
                              title={`${u.name} · ${u.manufacturer} · CP ${u.combat.toLocaleString()}${
                                olCount > 0 ? ` · OL ${olCount}/4` : ""
                              }`}
                              onClick={() => openStudio(u, "roster")}
                              style={getInteractiveCardStyle(pal.cssVar, false)}
                              className="surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl border-white/[0.06] text-left"
                            >
                              <div
                                className="relative aspect-[3/3.5] w-full overflow-hidden bg-[#131215]"
                                style={{
                                  background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${pal.bright} 20%, transparent), #131215 76%)`,
                                }}
                              >
                                <PortraitFrame
                                  src={u.portrait_url || u.avatar_url}
                                  fallbackSrc={u.avatar_url}
                                  alt={u.name}
                                  variant="bust"
                                  focalPosition={
                                    u.portrait_url ? "50% 6%" : "50% 50%"
                                  }
                                  scrim={false}
                                  accentColor={pal.bright}
                                  hoverScale
                                  className="relative z-10 h-full w-full !bg-transparent"
                                />
                                <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex items-center justify-between gap-1">
                                  {u.burst ? (
                                    <span className="tabular-nums-ui rounded-[5px] bg-[#131215]/88 px-1.5 py-0.5 text-[10px] font-semibold leading-none tracking-wide text-[#ece7df] ring-1 ring-white/12">
                                      B{u.burst}
                                    </span>
                                  ) : (
                                    <span />
                                  )}
                                  <span className="tabular-nums-ui rounded-[5px] bg-[#131215]/88 px-1.5 py-0.5 text-[10px] font-medium leading-none text-[#ece7df] ring-1 ring-white/10">
                                    Lv. {u.level}
                                  </span>
                                </div>
                              </div>

                              <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-2.5 py-2 space-y-1">
                                <div className="flex items-center justify-between gap-1.5 min-w-0">
                                  <span
                                    title={u.name}
                                    className="text-[12px] font-semibold text-[var(--text-primary)] truncate"
                                  >
                                    {u.name}
                                  </span>
                                  {(coreBadge || olCount > 0) && (
                                    <span className="tabular-nums-ui shrink-0 inline-flex items-center gap-1 text-[10.5px] font-bold leading-none">
                                      {olCount > 0 && (
                                        <span
                                          className={
                                            olCount >= 4
                                              ? "text-[#efd28d]"
                                              : "text-[var(--nikke-accent)]"
                                          }
                                        >
                                          OL{olCount}
                                        </span>
                                      )}
                                      {olCount > 0 && coreBadge && (
                                        <span
                                          aria-hidden="true"
                                          className="text-[var(--text-subtle)]/70 font-normal"
                                        >
                                          ·
                                        </span>
                                      )}
                                      {coreBadge && (
                                        <span
                                          className={cn(
                                            !hasProgression &&
                                              "text-[var(--text-muted)]"
                                          )}
                                          style={
                                            hasProgression
                                              ? { color: pal.cssVar }
                                              : undefined
                                          }
                                        >
                                          {coreBadge}
                                        </span>
                                      )}
                                    </span>
                                  )}
                                </div>
                                <div className="tabular-nums-ui flex items-center justify-between gap-1.5 text-[10.5px] min-w-0">
                                  <span
                                    style={{ color: pal.cssVar }}
                                    className="truncate"
                                  >
                                    {u.manufacturer}
                                  </span>
                                  <span className="shrink-0 text-[var(--text-secondary)]">
                                    {u.combat.toLocaleString()}
                                  </span>
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {rosterPageCount > 1 && (
                        <div className="flex items-center justify-between pt-1 text-[11.5px] text-[var(--text-muted)]">
                          <span className="tabular-nums-ui">
                            Showing {safeRosterPage * ROSTER_PAGE_SIZE + 1}–
                            {Math.min(
                              (safeRosterPage + 1) * ROSTER_PAGE_SIZE,
                              filteredRoster.length
                            )}{" "}
                            of {filteredRoster.length}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <motion.button
                              type="button"
                              whileTap={
                                enableAnimations ? { scale: 0.97 } : undefined
                              }
                              transition={snappySpring}
                              disabled={safeRosterPage === 0}
                              onClick={() =>
                                setRosterPage((p) => Math.max(0, p - 1))
                              }
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.06] bg-[var(--bg-surface)] px-2 text-[11px] transition-colors disabled:opacity-40 hover:border-white/[0.12] hover:text-[var(--text-primary)]"
                            >
                              <ChevronLeft
                                aria-hidden="true"
                                className="h-3.5 w-3.5"
                              />
                              <span>Prev</span>
                            </motion.button>
                            <span className="tabular-nums-ui px-1.5 text-[11px]">
                              {safeRosterPage + 1} / {rosterPageCount}
                            </span>
                            <motion.button
                              type="button"
                              whileTap={
                                enableAnimations ? { scale: 0.97 } : undefined
                              }
                              transition={snappySpring}
                              disabled={safeRosterPage >= rosterPageCount - 1}
                              onClick={() =>
                                setRosterPage((p) =>
                                  Math.min(rosterPageCount - 1, p + 1)
                                )
                              }
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.06] bg-[var(--bg-surface)] px-2 text-[11px] transition-colors disabled:opacity-40 hover:border-white/[0.12] hover:text-[var(--text-primary)]"
                            >
                              <span>Next</span>
                              <ChevronRight
                                aria-hidden="true"
                                className="h-3.5 w-3.5"
                              />
                            </motion.button>
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="surface-strip flex items-center justify-between rounded-xl px-4 py-5 text-[12px] text-[var(--text-muted)]">
                      <span>No NIKKEs match the active filters.</span>
                      <button
                        type="button"
                        onClick={clearRosterFilters}
                        className="btn-press text-[var(--text-primary)] hover:underline"
                      >
                        Clear filters
                      </button>
                    </div>
                  )}
                </section>
              )}
            </ProfileTabPanel>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
