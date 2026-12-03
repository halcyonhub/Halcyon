import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  Compass,
  Copy,
  Cpu,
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
import { MaskedUid } from "../AccountConnectPrimitives";
import { DotMatrixBar } from "../DotMatrixBar";
import type { SelectOption } from "../HalcyonSelect";
import type {
  EndfieldDomain,
  EndfieldOperator,
  EndfieldProfile,
  EndfieldRoomCrew,
  EndfieldZoneProgress,
} from "../../lib/tauri";
import {
  AsciiHalftoneAccent,
  CORNER_DITHER_BR_MASK,
  CORNER_DITHER_TR_MASK,
  DossierMetricValue,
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
  useTabDirection,
  type ProfileTabOption,
  type RosterFilterGroup,
} from "./ProfilePrimitives";

const CANONICAL_GEAR_SLOTS = [
  "Body",
  "Arm",
  "Accessory I",
  "Accessory II",
  "Tactical",
] as const;

const GENERIC_GEAR_WORDS = new Set([
  "type",
  "mark",
  "mk",
  "model",
  "heavy",
  "light",
  "standard",
  "protocol",
  "tactical",
  "field",
  "custom",
  "mk.",
]);

function formatMetricRatio(count: number, total?: number): string {
  if (total && total > 0) return `${count}/${total}`;
  return String(count);
}

function computeDomainCompletion(dom: EndfieldDomain): number | null {
  const num =
    dom.chests +
    (dom.equip_chests ?? 0) +
    dom.puzzles +
    dom.pieces +
    dom.blackboxes +
    (dom.trstars ?? 0);
  const den =
    (dom.chests_total ?? 0) +
    (dom.equip_chests_total ?? 0) +
    (dom.puzzles_total ?? 0) +
    (dom.pieces_total ?? 0) +
    (dom.blackboxes_total ?? 0) +
    (dom.trstars_total ?? 0);
  if (den <= 0) return null;
  return Math.min(100, Math.round((num / den) * 100));
}

function computeZoneCompletion(zone: EndfieldZoneProgress): number | null {
  const num =
    zone.chests.count +
    zone.equip_chests.count +
    zone.puzzles.count +
    zone.pieces.count +
    zone.blackboxes.count +
    zone.trstars.count;
  const den =
    zone.chests.total +
    zone.equip_chests.total +
    zone.puzzles.total +
    zone.pieces.total +
    zone.blackboxes.total +
    zone.trstars.total;
  if (den <= 0) return null;
  return Math.min(100, Math.round((num / den) * 100));
}

function normalizeStaminaPct(raw: number): number {
  const pct = raw > 100 ? raw / 100 : raw;
  return Math.min(100, Math.max(0, Math.round(pct)));
}

function splitDijiangShifts(crew: EndfieldRoomCrew[]): {
  active: EndfieldRoomCrew[];
  standby: EndfieldRoomCrew[];
} {
  if (crew.length <= 3) {
    return { active: crew, standby: [] };
  }
  const sorted = [...crew].sort(
    (a, b) =>
      normalizeStaminaPct(a.physical_strength) -
      normalizeStaminaPct(b.physical_strength)
  );
  const low = normalizeStaminaPct(sorted[0].physical_strength);
  const high = normalizeStaminaPct(sorted[sorted.length - 1].physical_strength);
  if (high - low >= 2) {
    const mid = (low + high) / 2;
    const lowerGroup = crew.filter(
      (c) => normalizeStaminaPct(c.physical_strength) <= mid
    );
    const upperGroup = crew.filter(
      (c) => normalizeStaminaPct(c.physical_strength) > mid
    );
    if (
      lowerGroup.length > 0 &&
      upperGroup.length > 0 &&
      lowerGroup.length <= 3 &&
      upperGroup.length <= 3
    ) {
      return { active: lowerGroup, standby: upperGroup };
    }
    return { active: sorted.slice(0, 3), standby: sorted.slice(3) };
  }
  return { active: crew.slice(0, 3), standby: crew.slice(3) };
}

function formatCompactMoney(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(0)}K`;
  return n.toLocaleString();
}

function getEndfieldRarityPalette(rarity: number): {
  cssVar: string;
  bright: string;
  label: string;
} {
  if (rarity >= 6) return { cssVar: "var(--ef-ember)", bright: "#e29870", label: "6★" };
  if (rarity === 5) return { cssVar: "var(--ef-ochre)", bright: "#dcd67a", label: "5★" };
  return { cssVar: "var(--ef-slate)", bright: "#a5bac6", label: `${rarity}★` };
}

function getEndfieldElementPalette(prop: string): {
  cssVar: string;
  bright: string;
  label: string;
} {
  const raw = (prop || "").trim();
  const k = raw.toLowerCase();
  if (k.includes("heat") || k.includes("pyro") || k.includes("fire") || k.includes("ember")) {
    return { cssVar: "var(--ef-ember)", bright: "#e29870", label: raw || "Heat" };
  }
  if (k.includes("cryo") || k.includes("ice") || k.includes("frost")) {
    return { cssVar: "#7eb5e6", bright: "#93c5f0", label: raw || "Cryo" };
  }
  if (k.includes("electric") || k.includes("pulse") || k.includes("volt") || k.includes("shock")) {
    return { cssVar: "var(--ef-ochre)", bright: "#dcd67a", label: raw || "Electric" };
  }
  if (k.includes("nature") || k.includes("bio") || k.includes("dendro") || k.includes("wind")) {
    return { cssVar: "#7ab896", bright: "#90cca9", label: raw || "Nature" };
  }
  return { cssVar: "var(--ef-slate)", bright: "#a5bac6", label: raw || "Physical" };
}

function shortenSkillKind(kind: string, fallbackIndex: number): string {
  const raw = (kind || "").trim();
  const k = raw.toLowerCase();
  if (k.includes("basic") || k.includes("normal")) return "Basic Attack";
  if (k.includes("battle")) return "Battle Skill";
  if (k.includes("combo")) return "Combo Skill";
  if (k.includes("ult")) return "Ultimate";
  if (raw) return raw;
  return ["Basic Attack", "Battle Skill", "Combo Skill", "Ultimate"][fallbackIndex] ?? `Skill ${fallbackIndex + 1}`;
}

function shortSkillLabel(kind: string, fallbackIndex: number): string {
  const full = shortenSkillKind(kind, fallbackIndex);
  if (full === "Basic Attack") return "Basic";
  if (full === "Battle Skill") return "Battle";
  if (full === "Combo Skill") return "Combo";
  if (full === "Ultimate") return "Ultimate";
  return full;
}

interface ProtocolGearSummary {
  equippedCount: number;
  setBadges: { count: number; name: string }[];
  tacticalName: string | null;
}

function summarizeProtocolGear(equips: EndfieldOperator["equips"]): ProtocolGearSummary {
  const tactical = equips.find((e) => e.slot.toLowerCase().includes("tactical")) ?? null;
  const armorPieces = equips.filter((e) => !e.slot.toLowerCase().includes("tactical"));

  const twoWordCounts = new Map<string, number>();
  const oneWordCounts = new Map<string, number>();

  for (const piece of armorPieces) {
    const words = piece.name
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (words.length >= 3) {
      const prefix2 = `${words[0]} ${words[1]}`;
      twoWordCounts.set(prefix2, (twoWordCounts.get(prefix2) ?? 0) + 1);
    }
    if (words.length >= 2 && !GENERIC_GEAR_WORDS.has(words[0].toLowerCase())) {
      const prefix1 = words[0];
      oneWordCounts.set(prefix1, (oneWordCounts.get(prefix1) ?? 0) + 1);
    }
  }

  const matched: { count: number; name: string }[] = [];
  const usedPieces = new Set<string>();

  for (const [prefix, count] of Array.from(twoWordCounts.entries()).sort((a, b) => b[1] - a[1])) {
    if (count >= 2) {
      matched.push({ count, name: prefix });
      for (const p of armorPieces) {
        if (p.name.startsWith(`${prefix} `)) usedPieces.add(p.slot);
      }
    }
  }

  if (matched.length === 0) {
    for (const [prefix, count] of Array.from(oneWordCounts.entries()).sort((a, b) => b[1] - a[1])) {
      if (count >= 2) {
        matched.push({ count, name: prefix });
      }
    }
  }

  return {
    equippedCount: equips.length,
    setBadges: matched.slice(0, 2),
    tacticalName: tactical?.name ?? null,
  };
}

function buildEndfieldSummary(op: EndfieldOperator): string {
  const roleMeta = [op.profession, op.property].filter(Boolean).join(" · ");
  const parts: string[] = [
    roleMeta ? `${op.name} (${op.rarity}★ ${roleMeta})` : `${op.name} (${op.rarity}★)`,
    `Lv.${op.level} E${op.evolve_phase}`,
    `P${op.potential_level}`,
  ];
  if (op.weapon) {
    parts.push(
      `Weapon: ${op.weapon.name} Lv.${op.weapon.level} Refine ${op.weapon.breakthrough_level}`
    );
  }
  if (op.skills.length > 0) {
    parts.push(`Skills ${op.skills.map((s) => s.level).join("/")}`);
  }
  if (op.equips.length > 0) {
    parts.push(`Protocol Gear ${op.equips.length}/5`);
  }
  return parts.join(" · ");
}

type EfTab = "overview" | "operators" | "dijiang";
type EndfieldRosterSort = "level" | "rarity" | "potential" | "name";
const EF_TAB_ORDER: readonly EfTab[] = ["overview", "operators", "dijiang"];

const ENDFIELD_SORT_OPTIONS: SelectOption[] = [
  { value: "level", label: "Level" },
  { value: "rarity", label: "Rarity" },
  { value: "potential", label: "Potential" },
  { value: "name", label: "A–Z" },
];

export function EndfieldProfileView({
  profile,
}: {
  profile: EndfieldProfile;
}) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const [activeTab, setActiveTab] = useState<EfTab>("overview");
  const [failedBannerUrl, setFailedBannerUrl] = useState<string | null>(null);

  // Live Spotlight State (Summary Band 1)
  const [spotlightId, setSpotlightId] = useState<string | null>(null);
  const [spotlightDir, setSpotlightDir] = useState<1 | -1>(1);
  const [spotlightCopied, setSpotlightCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  // Full-Bleed Operator Build Studio State
  const [studioOpId, setStudioOpId] = useState<string | null>(null);
  const [studioDir, setStudioDir] = useState<1 | -1>(1);
  const [returnTab, setReturnTab] = useState<EfTab>("overview");

  // Roster Filters & Domains UI State
  const [rosterSearch, setRosterSearch] = useState("");
  const [selectedRarities, setSelectedRarities] = useState<string[]>([]);
  const [selectedElements, setSelectedElements] = useState<string[]>([]);
  const [selectedClasses, setSelectedClasses] = useState<string[]>([]);
  const [rosterSort, setRosterSort] = useState<EndfieldRosterSort>("level");
  const [expandedDomainIds, setExpandedDomainIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    setStudioOpId(null);
    setSpotlightId(null);
    setFailedBannerUrl(null);
  }, [profile.role_id]);

  const toggleRarity = useCallback((id: string) => {
    setSelectedRarities((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }, []);

  const toggleElement = useCallback((id: string) => {
    setSelectedElements((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }, []);

  const toggleClass = useCallback((id: string) => {
    setSelectedClasses((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }, []);

  const clearRosterFilters = useCallback(() => {
    setSelectedRarities([]);
    setSelectedElements([]);
    setSelectedClasses([]);
    setRosterSearch("");
  }, []);

  const featuredOps = useMemo(() => {
    const feat = profile.operators.filter((o) => o.is_featured);
    return (feat.length > 0 ? feat : profile.operators).slice(0, 4);
  }, [profile.operators]);

  const spotlightOp = useMemo<EndfieldOperator | null>(() => {
    if (featuredOps.length === 0) return null;
    if (spotlightId) {
      const found = featuredOps.find((o) => o.id === spotlightId);
      if (found) return found;
    }
    return featuredOps[0];
  }, [featuredOps, spotlightId]);

  const selectSpotlight = useCallback(
    (nextId: string) => {
      const currentId = spotlightId ?? featuredOps[0]?.id;
      if (nextId === currentId) return;
      const curIdx = featuredOps.findIndex((o) => o.id === currentId);
      const nextIdx = featuredOps.findIndex((o) => o.id === nextId);
      setSpotlightDir(nextIdx >= curIdx ? 1 : -1);
      setSpotlightId(nextId);
      setSpotlightCopied(false);
    },
    [featuredOps, spotlightId]
  );

  const availableRarities = useMemo(() => {
    const set = new Set<number>();
    for (const o of profile.operators) {
      if (o.rarity > 0) set.add(o.rarity);
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [profile.operators]);

  const availableElements = useMemo(() => {
    const map = new Map<string, string>();
    for (const o of profile.operators) {
      const prop = (o.property || "").trim();
      if (prop && !map.has(prop.toLowerCase())) {
        map.set(prop.toLowerCase(), prop);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [profile.operators]);

  const availableClasses = useMemo(() => {
    const map = new Map<string, string>();
    for (const o of profile.operators) {
      const prof = (o.profession || "").trim();
      if (prof && !map.has(prof.toLowerCase())) {
        map.set(prof.toLowerCase(), prof);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [profile.operators]);

  const rosterFilterGroups = useMemo<RosterFilterGroup[]>(() => {
    const groups: RosterFilterGroup[] = [];
    if (availableRarities.length > 1) {
      groups.push({
        id: "rarity",
        label: "Rarity",
        options: availableRarities.map((r) => ({
          id: String(r),
          label: `${r}★`,
          accent: getEndfieldRarityPalette(r).cssVar,
        })),
        selected: selectedRarities,
        onToggle: toggleRarity,
        onClear: () => setSelectedRarities([]),
      });
    }
    if (availableElements.length > 1) {
      groups.push({
        id: "element",
        label: "Element",
        options: availableElements.map((el) => ({
          id: el,
          label: el,
          accent: getEndfieldElementPalette(el).cssVar,
        })),
        selected: selectedElements,
        onToggle: toggleElement,
        onClear: () => setSelectedElements([]),
      });
    }
    if (availableClasses.length > 1) {
      groups.push({
        id: "class",
        label: "Class",
        options: availableClasses.map((cls) => ({
          id: cls,
          label: cls,
        })),
        selected: selectedClasses,
        onToggle: toggleClass,
        onClear: () => setSelectedClasses([]),
      });
    }
    return groups;
  }, [
    availableRarities,
    availableElements,
    availableClasses,
    selectedRarities,
    selectedElements,
    selectedClasses,
    toggleRarity,
    toggleElement,
    toggleClass,
  ]);

  const hasActiveRosterFilters =
    rosterSearch.trim().length > 0 ||
    selectedRarities.length > 0 ||
    selectedElements.length > 0 ||
    selectedClasses.length > 0;

  const filteredOperators = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    const raritySet = new Set(selectedRarities);
    const elSet = new Set(selectedElements.map((e) => e.toLowerCase()));
    const clsSet = new Set(selectedClasses.map((c) => c.toLowerCase()));

    const list = profile.operators.filter((o) => {
      if (raritySet.size > 0 && !raritySet.has(String(o.rarity))) {
        return false;
      }
      if (elSet.size > 0 && !elSet.has((o.property || "").trim().toLowerCase())) {
        return false;
      }
      if (clsSet.size > 0 && !clsSet.has((o.profession || "").trim().toLowerCase())) {
        return false;
      }
      if (
        q &&
        !o.name.toLowerCase().includes(q) &&
        !o.profession.toLowerCase().includes(q) &&
        !o.property.toLowerCase().includes(q) &&
        !o.weapon_type.toLowerCase().includes(q) &&
        !(o.weapon?.name || "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (rosterSort === "name") return a.name.localeCompare(b.name);
      if (rosterSort === "rarity") {
        return (
          b.rarity - a.rarity ||
          b.level - a.level ||
          b.evolve_phase - a.evolve_phase ||
          b.potential_level - a.potential_level ||
          a.name.localeCompare(b.name)
        );
      }
      if (rosterSort === "potential") {
        return (
          b.potential_level - a.potential_level ||
          b.rarity - a.rarity ||
          b.level - a.level ||
          b.evolve_phase - a.evolve_phase ||
          a.name.localeCompare(b.name)
        );
      }
      return (
        b.level - a.level ||
        b.evolve_phase - a.evolve_phase ||
        b.rarity - a.rarity ||
        b.potential_level - a.potential_level ||
        a.name.localeCompare(b.name)
      );
    });
    return sorted;
  }, [
    profile.operators,
    selectedRarities,
    selectedElements,
    selectedClasses,
    rosterSearch,
    rosterSort,
  ]);

  /* ===========================
     HEADER METRICS & ACCOUNT SUMMARY
  =========================== */

  const headerBannerUrl = useMemo(() => {
    return featuredOps[0]?.illustration_url || featuredOps[0]?.avatar_rt_url || "";
  }, [featuredOps]);

  const showHeaderBanner = Boolean(headerBannerUrl && failedBannerUrl !== headerBannerUrl);

  const headerMetrics = useMemo(() => {
    const metrics: { label: string; value: string | number; accent?: string }[] = [
      { label: "Operators", value: profile.char_count || profile.operators.length },
      { label: "Weapons", value: profile.weapon_count },
      {
        label: "Protocol Pass",
        value: `Lv. ${profile.bp_level}/${profile.bp_max_level}`,
        accent: "var(--ef-ochre)",
      },
      { label: "Dijiang", value: profile.spaceship_rooms.length },
    ];
    return metrics;
  }, [
    profile.char_count,
    profile.operators.length,
    profile.weapon_count,
    profile.bp_level,
    profile.bp_max_level,
    profile.spaceship_rooms.length,
  ]);

  const hasDomains = profile.domains.length > 0;
  const totalZones = profile.domains.reduce((sum, d) => sum + (d.zones?.length ?? 0), 0);
  const hasRooms = profile.spaceship_rooms.length > 0;
  const totalStationed = profile.spaceship_rooms.reduce((sum, r) => sum + r.crew_count, 0);

  const accountSummaryCells = useMemo(() => {
    const sixStarCount = profile.operators.filter((o) => o.rarity >= 6).length;
    let totalNum = 0;
    let totalDen = 0;
    for (const dom of profile.domains) {
      totalNum +=
        dom.chests +
        (dom.equip_chests ?? 0) +
        dom.puzzles +
        dom.pieces +
        dom.blackboxes +
        (dom.trstars ?? 0);
      totalDen +=
        (dom.chests_total ?? 0) +
        (dom.equip_chests_total ?? 0) +
        (dom.puzzles_total ?? 0) +
        (dom.pieces_total ?? 0) +
        (dom.blackboxes_total ?? 0) +
        (dom.trstars_total ?? 0);
    }
    const overallPct =
      totalDen > 0 ? Math.min(100, Math.round((totalNum / totalDen) * 100)) : null;

    const cells: {
      label: string;
      value: string | number;
      accent: string;
      title?: string;
      action: (() => void) | null;
    }[] = [
      {
        label: "Operators",
        value: profile.char_count || profile.operators.length,
        accent: "var(--text-primary)",
        title: `${profile.operators.length} synced operators`,
        action:
          profile.operators.length > 0
            ? () => {
                setActiveTab("operators");
                setStudioOpId(null);
                clearRosterFilters();
              }
            : null,
      },
      {
        label: "Max-Tier / 6★",
        value: sixStarCount,
        accent: "var(--ef-ember)",
        title: `${sixStarCount} 6★ operators`,
        action:
          profile.operators.length > 0 && sixStarCount > 0
            ? () => {
                setActiveTab("operators");
                setStudioOpId(null);
                setRosterSearch("");
                setSelectedElements([]);
                setSelectedClasses([]);
                setSelectedRarities(["6"]);
              }
            : null,
      },
      {
        label: "Domains Explored",
        value: overallPct !== null ? `${overallPct}%` : profile.domains.length,
        accent:
          overallPct !== null && overallPct >= 100
            ? "var(--tone-success)"
            : "var(--ef-ochre)",
        title:
          profile.domains.length > 0
            ? `${profile.domains.length} ${
                profile.domains.length === 1 ? "region" : "regions"
              }${totalZones > 0 ? ` · ${totalZones} zones` : ""}`
            : undefined,
        action: null,
      },
      {
        label: "Dijiang Rooms",
        value: profile.spaceship_rooms.length,
        accent: "var(--ef-slate)",
        title:
          totalStationed > 0
            ? `${profile.spaceship_rooms.length} modules · ${totalStationed} stationed`
            : undefined,
        action: hasRooms
          ? () => {
              setActiveTab("dijiang");
              setStudioOpId(null);
            }
          : null,
      },
    ];

    if (profile.achievement_count > 0) {
      cells.push({
        label: "Achievements",
        value: profile.achievement_count,
        accent: "var(--text-primary)",
        title: `${profile.achievement_count} achievements unlocked`,
        action: null,
      });
    }

    if (profile.doc_count > 0) {
      cells.push({
        label: "Archives",
        value: profile.doc_count,
        accent: "var(--text-secondary)",
        title: `${profile.doc_count} Talos-II archives collected`,
        action: null,
      });
    }

    return cells;
  }, [
    profile.char_count,
    profile.operators,
    profile.domains,
    profile.spaceship_rooms.length,
    profile.achievement_count,
    profile.doc_count,
    totalZones,
    totalStationed,
    hasRooms,
    clearRosterFilters,
  ]);

  /* ===========================
     TABS & STUDIO NAVIGATION
  =========================== */

  const tabOptions = useMemo<ProfileTabOption<EfTab>[]>(() => {
    const opts: ProfileTabOption<EfTab>[] = [
      { id: "overview", label: "Summary" },
    ];
    if (profile.operators.length > 0) {
      opts.push({
        id: "operators",
        label: "Operators",
        count: profile.operators.length,
      });
    }
    if (hasRooms) {
      opts.push({
        id: "dijiang",
        label: "Dijiang",
        count: profile.spaceship_rooms.length,
      });
    }
    return opts;
  }, [profile.operators.length, hasRooms, profile.spaceship_rooms.length]);

  const effectiveTab: EfTab = tabOptions.some((t) => t.id === activeTab)
    ? activeTab
    : "overview";
  const tabDir = useTabDirection(effectiveTab, EF_TAB_ORDER);

  const openStudio = useCallback((opId: string, fromTab: EfTab) => {
    setReturnTab(fromTab);
    setStudioOpId(opId);
  }, []);

  const closeStudio = useCallback(() => {
    setStudioOpId(null);
    setActiveTab(returnTab);
  }, [returnTab]);

  useEffect(() => {
    if (studioOpId === null) return;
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
  }, [studioOpId, closeStudio]);

  const studioOp: EndfieldOperator | null = useMemo(() => {
    if (studioOpId === null) return null;
    return profile.operators.find((o) => o.id === studioOpId) ?? null;
  }, [studioOpId, profile.operators]);

  const studioNavList = useMemo<EndfieldOperator[]>(() => {
    if (studioOpId === null) return [];
    const primary =
      returnTab === "operators"
        ? filteredOperators
        : returnTab === "overview"
        ? featuredOps
        : profile.operators;
    if (primary.some((o) => o.id === studioOpId)) {
      return primary;
    }
    return profile.operators;
  }, [studioOpId, returnTab, filteredOperators, featuredOps, profile.operators]);

  const studioNavIndex = useMemo(
    () =>
      studioOpId !== null
        ? studioNavList.findIndex((o) => o.id === studioOpId)
        : -1,
    [studioNavList, studioOpId]
  );

  const navigateStudio = useCallback(
    (delta: -1 | 1) => {
      if (studioNavList.length <= 1 || studioNavIndex < 0) return;
      const nextIdx =
        (studioNavIndex + delta + studioNavList.length) % studioNavList.length;
      const nextOp = studioNavList[nextIdx];
      if (!nextOp) return;
      setStudioDir(delta);
      setStudioOpId(nextOp.id);
      if (
        returnTab === "overview" &&
        featuredOps.some((o) => o.id === nextOp.id)
      ) {
        setSpotlightDir(delta);
        setSpotlightId(nextOp.id);
      }
    },
    [studioNavList, studioNavIndex, returnTab, featuredOps]
  );

  const handlePrevStudioOp = useCallback(
    () => navigateStudio(-1),
    [navigateStudio]
  );
  const handleNextStudioOp = useCallback(
    () => navigateStudio(1),
    [navigateStudio]
  );

  const spotlightElPal = useMemo(
    () => getEndfieldElementPalette(spotlightOp?.property ?? ""),
    [spotlightOp?.property]
  );
  const spotlightRarityPal = useMemo(
    () => getEndfieldRarityPalette(spotlightOp?.rarity ?? 6),
    [spotlightOp?.rarity]
  );
  const spotlightGearSummary = useMemo(
    () => (spotlightOp ? summarizeProtocolGear(spotlightOp.equips) : null),
    [spotlightOp]
  );
  const spotlightBuildSummary = useMemo(
    () => (spotlightOp ? buildEndfieldSummary(spotlightOp) : null),
    [spotlightOp]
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

  const toggleDomain = (key: string) => {
    setExpandedDomainIds((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const resolveCrewTargetId = (crew: EndfieldRoomCrew): string | null => {
    return (
      crew.operator_id ??
      profile.operators.find(
        (o) => o.id === crew.char_id || o.name.toLowerCase() === crew.name.toLowerCase()
      )?.id ??
      null
    );
  };

  /* ===========================
     FULL-BLEED ENDFIELD OPERATOR BUILD STUDIO
  =========================== */

  const renderOperatorBuildStudio = () => {
    if (!studioOp) return null;

    const studioElPal = getEndfieldElementPalette(studioOp.property);
    const studioRarityPal = getEndfieldRarityPalette(studioOp.rarity);
    const studioGearSummary = summarizeProtocolGear(studioOp.equips);
    const studioBuildSummary = buildEndfieldSummary(studioOp);
    const studioSkillsSlash = studioOp.skills.map((s) => s.level).join(" / ");

    const equipBySlot = new Map<string, EndfieldOperator["equips"][number]>();
    for (const eq of studioOp.equips) {
      equipBySlot.set(eq.slot.toLowerCase(), eq);
    }
    const orderedGearSlots = CANONICAL_GEAR_SLOTS.map((slotLabel) => ({
      slot: slotLabel,
      item: equipBySlot.get(slotLabel.toLowerCase()) ?? null,
    }));
    const canonicalLower = new Set<string>(
      CANONICAL_GEAR_SLOTS.map((s) => s.toLowerCase())
    );
    for (const eq of studioOp.equips) {
      if (!canonicalLower.has(eq.slot.toLowerCase())) {
        orderedGearSlots.push({ slot: eq.slot as (typeof CANONICAL_GEAR_SLOTS)[number], item: eq });
      }
    }

    return (
      <section aria-label={`${studioOp.name} build studio`} className="pt-1">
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
                {returnTab === "operators"
                  ? "Back to Operators"
                  : returnTab === "dijiang"
                  ? "Back to Dijiang"
                  : "Back to Summary"}
              </span>
            </button>

            <span
              aria-hidden="true"
              className="h-4 w-px shrink-0 bg-white/[0.09]"
            />

            <h2 className="font-display text-[20px] font-semibold tracking-[-0.02em] leading-none text-[var(--text-primary)] truncate">
              {studioOp.name}
            </h2>

            <div className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--text-muted)]">
              {studioOp.profession && (
                <span className="text-[var(--text-secondary)]">
                  {studioOp.profession}
                </span>
              )}
              {studioOp.profession && studioOp.property && (
                <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                  ·
                </span>
              )}
              {studioOp.property && (
                <span className="font-medium" style={{ color: studioElPal.cssVar }}>
                  {studioOp.property}
                </span>
              )}
              <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                ·
              </span>
              <span
                className="tabular-nums-ui font-semibold"
                style={{ color: studioRarityPal.bright }}
              >
                {studioOp.rarity}★
              </span>
              <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                ·
              </span>
              <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                Lv. {studioOp.level} · E{studioOp.evolve_phase}
              </span>
              <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                ·
              </span>
              <ProgressionPips
                count={studioOp.potential_level}
                max={5}
                shape="bar"
                color={studioElPal.cssVar}
                label={`P${studioOp.potential_level}`}
                compact
              />
            </div>
          </div>

          <InspectorPagerControls
            index={studioNavIndex >= 0 ? studioNavIndex : 0}
            total={studioNavIndex >= 0 ? studioNavList.length : 1}
            onPrev={handlePrevStudioOp}
            onNext={handleNextStudioOp}
            buildSummaryText={studioBuildSummary}
          />
        </div>

        {/* Full-Stage Editorial Poster Canvas (Fits cleanly inside 1180 × 760 viewport) */}
        <div className="mt-4 surface-card-lifted rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[476px]">
          {/* Left Stage — Full-Bleed Operator Art Plate (Simultaneous Overlapped Slide) */}
          <div
            className="relative min-h-[320px] lg:min-h-[476px] lg:col-span-4 overflow-hidden bg-[var(--bg-notes-card)] transition-[background] duration-300"
            style={{
              background: `radial-gradient(circle at 46% 24%, color-mix(in srgb, ${studioElPal.bright} 22%, transparent), var(--bg-notes-card) 76%)`,
            }}
          >
            <AnimatePresence initial={false} custom={studioDir}>
              <motion.div
                key={studioOp.id}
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
                  src={
                    studioOp.illustration_url ||
                    studioOp.avatar_rt_url ||
                    studioOp.avatar_sq_url
                  }
                  fallbackSrc={studioOp.avatar_rt_url || studioOp.avatar_sq_url}
                  alt={studioOp.name}
                  variant="bust"
                  focalPosition={
                    studioOp.illustration_url ? "50% 18%" : "50% 25%"
                  }
                  scrim={false}
                  accentColor={studioElPal.bright}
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
                  "linear-gradient(to right, transparent 60%, color-mix(in srgb, var(--bg-notes-card) 68%, transparent) 84%, var(--bg-notes-card) 100%)",
              }}
            />
            {/* Strong bottom portrait readability scrim */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-36"
              style={{
                background:
                  "linear-gradient(to top, rgba(16,15,20,0.96) 0%, rgba(16,15,20,0.78) 46%, rgba(16,15,20,0.28) 76%, transparent 100%)",
              }}
            />

            {/* Bottom-left metadata whisper (zero pills) */}
            <div className="pointer-events-none absolute bottom-4 left-4 z-30 flex flex-col gap-0.5 select-none [text-shadow:0_1px_6px_rgba(12,11,14,0.95)]">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]/90">
                <span>{studioOp.profession || "Operator"}</span>
                {studioOp.property && (
                  <>
                    <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                      ·
                    </span>
                    <span style={{ color: studioElPal.bright }}>
                      {studioOp.property}
                    </span>
                  </>
                )}
              </div>
              {studioOp.rarity > 0 && (
                <div
                  aria-label={`${studioOp.rarity} star`}
                  className="text-[11px] leading-none tracking-[0.12em]"
                  style={{ color: studioRarityPal.bright }}
                >
                  {"★".repeat(Math.min(6, studioOp.rarity))}
                </div>
              )}
              <div className="tabular-nums-ui mt-0.5 text-[10.5px] text-[var(--text-muted)]">
                Lv. {studioOp.level} · E{studioOp.evolve_phase} · P{studioOp.potential_level}
                {studioOp.weapon_type ? ` · ${studioOp.weapon_type}` : ""}
              </div>
            </div>
          </div>

          {/* Right Column — Seamless Hairline Loadout Sheet */}
          <motion.div
            key={`ef-studio-sheet-${studioOp.id}`}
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
                backgroundPosition: hashProfileDitherOffset(`ef-studio:${studioOp.id}`),
              }}
            />

            {/* Band A — Equipped Weapon (Clean Hairline Block) */}
            <div className="relative z-10 px-5 py-4 space-y-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-[11px] font-medium text-[var(--text-subtle)]">
                  Equipped weapon
                </span>
                {(studioOp.weapon?.weapon_type || studioOp.weapon_type) && (
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {studioOp.weapon?.weapon_type || studioOp.weapon_type}
                  </span>
                )}
              </div>

              {studioOp.weapon ? (
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    <div className="flex h-13 w-13 shrink-0 items-center justify-center rounded-lg bg-white/[0.03] p-1">
                      <SafeIcon
                        src={studioOp.weapon.icon_url}
                        alt={studioOp.weapon.name}
                        fit="contain"
                        className="h-full w-full"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div
                        title={studioOp.weapon.name}
                        className="font-display text-[17px] font-semibold leading-snug tracking-[-0.015em] text-[var(--text-primary)] truncate"
                      >
                        {studioOp.weapon.name}
                      </div>
                      <div className="tabular-nums-ui mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[var(--text-muted)]">
                        <span className="font-semibold text-[var(--ef-ochre)]">
                          Lv. {studioOp.weapon.level}
                        </span>
                        <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                          ·
                        </span>
                        <span className="font-medium text-[var(--text-secondary)]">
                          Refine {studioOp.weapon.breakthrough_level}
                        </span>
                        {studioOp.weapon.rarity > 0 && (
                          <>
                            <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                              ·
                            </span>
                            <span
                              className="font-medium"
                              style={{
                                color: getEndfieldRarityPalette(studioOp.weapon.rarity).bright,
                              }}
                            >
                              {studioOp.weapon.rarity}★
                            </span>
                          </>
                        )}
                        {(studioOp.weapon.weapon_type || studioOp.weapon_type) && (
                          <>
                            <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                              ·
                            </span>
                            <span className="text-[var(--ef-slate)]">
                              {studioOp.weapon.weapon_type || studioOp.weapon_type}
                            </span>
                          </>
                        )}
                        {studioOp.weapon.refine_level > 0 && (
                          <>
                            <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                              ·
                            </span>
                            <span className="text-[var(--text-muted)]">
                              Tuning {studioOp.weapon.refine_level}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {studioOp.weapon.gem_icon_url && (
                    <div
                      title="Weapon essence equipped"
                      className="flex shrink-0 items-center gap-2 border-l border-white/[0.06] pl-3.5"
                    >
                      <div className="flex h-9 w-9 items-center justify-center rounded-md bg-white/[0.03] p-1">
                        <SafeIcon
                          src={studioOp.weapon.gem_icon_url}
                          alt="Weapon essence"
                          fit="contain"
                          className="h-full w-full"
                        />
                      </div>
                      <span className="hidden sm:inline text-[11px] text-[var(--text-subtle)]">
                        Essence
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-[12.5px] text-[var(--text-muted)]">
                  Standard issue weapon — no custom weapon equipped.
                </div>
              )}
            </div>

            {/* Band B — Combat Skills (4-Column Hairline Strip) */}
            <div className="relative z-10 flex flex-col">
              <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-3.5 pb-2.5">
                <span className="text-[11px] font-medium text-[var(--text-subtle)]">
                  Combat skills
                </span>
                {studioSkillsSlash && (
                  <span className="tabular-nums-ui text-[11.5px] font-medium text-[var(--text-secondary)]">
                    {studioSkillsSlash}
                  </span>
                )}
              </div>

              {studioOp.skills.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06] border-t border-white/[0.05]">
                  {studioOp.skills.map((sk, idx) => {
                    const cap = sk.max_level > 0 ? sk.max_level : 12;
                    const skillPct = Math.min(100, Math.round((sk.level / cap) * 100));
                    const isMaxed = sk.level >= cap;
                    const kindLabel = shortenSkillKind(sk.skill_type, idx);
                    return (
                      <div
                        key={sk.id}
                        className="flex flex-col justify-between gap-2.5 px-4 py-3 min-w-0"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <SafeIcon
                            src={sk.icon_url}
                            alt={sk.name}
                            fallbackText={kindLabel}
                            surface="dark-glyph"
                            className="h-8 w-8 shrink-0 rounded-md bg-white/[0.04] p-1"
                          />
                          <span
                            className={cn(
                              "font-display tabular-nums-ui shrink-0 text-[16px] font-semibold leading-none",
                              isMaxed
                                ? "text-[var(--ef-ochre)]"
                                : "text-[var(--text-primary)]"
                            )}
                          >
                            Lv. {sk.level}
                          </span>
                        </div>

                        <div className="min-w-0">
                          <div
                            title={sk.name}
                            className="text-[12px] font-medium leading-snug text-[var(--text-primary)] truncate"
                          >
                            {sk.name}
                          </div>
                          <div className="mt-0.5 text-[10.5px] text-[var(--text-subtle)] truncate">
                            {kindLabel}
                          </div>
                        </div>

                        <DotMatrixBar
                          percent={skillPct}
                          color={isMaxed ? "var(--ef-ochre)" : studioElPal.cssVar}
                          size="xs"
                          simpleHeightClass="h-[2.5px]"
                          ariaLabel={`${sk.name} level ${sk.level}`}
                        />
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="px-5 pb-4 text-[12px] text-[var(--text-muted)]">
                  Skill details unavailable.
                </div>
              )}
            </div>

            {/* Band C — Protocol Gear (5-Column Hairline Row, Zero Clunky Nested Card Borders) */}
            <div className="relative z-10 flex-1 flex flex-col">
              <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-3.5 pb-2.5">
                <span className="text-[11px] font-medium text-[var(--text-subtle)]">
                  Protocol gear
                </span>
                <div className="tabular-nums-ui flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                  {studioGearSummary.setBadges.map((sb) => (
                    <span
                      key={sb.name}
                      className="inline-flex items-baseline gap-1"
                    >
                      <span
                        className="font-semibold"
                        style={{ color: studioElPal.cssVar }}
                      >
                        {sb.count}pc
                      </span>
                      <span className="text-[var(--text-secondary)]">
                        {sb.name}
                      </span>
                    </span>
                  ))}
                  {studioGearSummary.setBadges.length > 0 && (
                    <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                      ·
                    </span>
                  )}
                  <span className="text-[var(--text-muted)]">
                    {studioOp.equips.length}/5 equipped
                  </span>
                </div>
              </div>

              <div className="flex-1 grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06] border-t border-white/[0.05]">
                {orderedGearSlots.map(({ slot, item }, idx) => {
                  const isTactical = slot.toLowerCase().includes("tactical");
                  const eqPal = item ? getEndfieldRarityPalette(item.rarity) : null;
                  const spanOddMobile =
                    orderedGearSlots.length % 2 === 1 &&
                    idx === orderedGearSlots.length - 1;
                  return (
                    <div
                      key={`${slot}-${idx}`}
                      className={cn(
                        "flex flex-col justify-between gap-2.5 px-3.5 py-3 min-w-0",
                        spanOddMobile && "col-span-2 sm:col-span-1"
                      )}
                      style={
                        isTactical && item
                          ? {
                              backgroundImage:
                                "linear-gradient(to bottom, color-mix(in srgb, var(--ef-slate) 8%, transparent), transparent 68%)",
                            }
                          : undefined
                      }
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        {item ? (
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-white/[0.03] p-1">
                            <SafeIcon
                              src={item.icon_url}
                              alt={item.name}
                              fit="contain"
                              className="h-full w-full"
                            />
                          </div>
                        ) : (
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-white/[0.02] text-[10px] text-[var(--text-subtle)]/50">
                            —
                          </div>
                        )}
                        {item && item.level > 0 && (
                          <span className="tabular-nums-ui shrink-0 text-[10.5px] font-medium text-[var(--text-muted)]">
                            Lv. {item.level}
                          </span>
                        )}
                      </div>

                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-baseline justify-between gap-1">
                          <span
                            className={cn(
                              "text-[10.5px] font-medium truncate",
                              isTactical
                                ? "text-[var(--ef-slate)]"
                                : "text-[var(--text-subtle)]"
                            )}
                          >
                            {slot}
                          </span>
                          {item && eqPal && item.rarity > 0 && (
                            <span
                              className="tabular-nums-ui shrink-0 text-[10px] font-medium"
                              style={{ color: eqPal.bright }}
                            >
                              {item.rarity}★
                            </span>
                          )}
                        </div>
                        {item ? (
                          <div
                            title={item.name}
                            className="text-[11.5px] font-medium leading-snug text-[var(--text-primary)] line-clamp-2"
                          >
                            {item.name}
                          </div>
                        ) : (
                          <div className="text-[11px] text-[var(--text-subtle)]/55">
                            Empty slot
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Band D — Quiet Hairline Potential Rail */}
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-x-3.5 gap-y-1 px-5 py-2.5 text-[11px]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                <span className="text-[var(--text-subtle)] font-medium shrink-0">
                  Potential
                </span>
                {[1, 2, 3, 4, 5].map((pos) => {
                  const unlocked = pos <= studioOp.potential_level;
                  return (
                    <span
                      key={pos}
                      className={cn(
                        "tabular-nums-ui font-semibold",
                        !unlocked && "text-[var(--text-subtle)]/40"
                      )}
                      style={
                        unlocked
                          ? { color: studioElPal.cssVar }
                          : undefined
                      }
                    >
                      P{pos}
                    </span>
                  );
                })}
              </div>
              <span
                className="tabular-nums-ui font-semibold shrink-0"
                style={{
                  color:
                    studioOp.potential_level > 0
                      ? studioElPal.cssVar
                      : "var(--text-subtle)",
                }}
              >
                P{studioOp.potential_level}/5
              </span>
            </div>
          </motion.div>
        </div>
      </section>
    );
  };

  return (
    <div className="mt-2 space-y-4">
      {/* 1. Compact Single-Row Framed Endministrator Namecard Header */}
      <header className="surface-card-lifted relative overflow-hidden rounded-2xl border border-white/[0.07] px-5 py-3.5">
        {/* Soft left atmospheric ochre tint + whisper dither grain */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(380px 140px at 14% 50%, color-mix(in srgb, var(--ef-ochre) 11%, transparent), transparent 74%)",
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
              `ef-hdr:${profile.role_id || profile.nickname}`
            ),
          }}
        />

        {/* Right-side faded operator art flush to right/top/bottom inside border (zero 1px sliver at 125% DPI) */}
        {showHeaderBanner && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-y-px -right-px w-[54%] overflow-hidden"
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
              className="h-full w-full object-cover object-[50%_20%] opacity-[0.40]"
            />
            <div
              className="absolute inset-0"
              style={{
                background:
                  "linear-gradient(to left, rgba(16,15,20,0.88) 0%, rgba(16,15,20,0.68) 48%, rgba(16,15,20,0.28) 78%, transparent 100%)",
              }}
            />
          </div>
        )}

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          {/* Left Endministrator Identity */}
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <PortraitFrame
              src={profile.avatar_url}
              fallbackSrc={featuredOps[0]?.avatar_sq_url}
              alt={profile.nickname}
              fallbackText={profile.nickname || "EF"}
              variant="avatar"
              shape="rounded"
              isCroppedFace
              accentColor="var(--ef-ochre)"
              className="h-[52px] w-[52px] shrink-0 rounded-xl border border-white/[0.12] bg-[#161519]"
            />

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <h1 className="font-display text-[24px] font-semibold tracking-[-0.02em] leading-tight text-[var(--text-primary)] truncate">
                  {profile.nickname}
                </h1>
              </div>

              {/* Clean dot-separated metadata rail */}
              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-[var(--text-muted)] [text-shadow:0_1px_6px_rgba(12,11,14,0.85)]">
                <span className="tabular-nums-ui font-medium text-[var(--ef-ochre)] whitespace-nowrap">
                  Auth Lv. {profile.level}
                </span>
                {profile.world_level > 0 && (
                  <span className="whitespace-nowrap inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                      ·
                    </span>
                    <span className="tabular-nums-ui text-[var(--text-secondary)]">
                      World Lv. {profile.world_level}
                    </span>
                  </span>
                )}
                {profile.server_name && (
                  <span className="whitespace-nowrap inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                      ·
                    </span>
                    <span>{profile.server_name}</span>
                  </span>
                )}
                {profile.days_active > 0 && (
                  <span className="whitespace-nowrap inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                      ·
                    </span>
                    <span className="tabular-nums-ui">
                      {profile.days_active}d
                    </span>
                  </span>
                )}
                <span className="whitespace-nowrap inline-flex items-center gap-1.5">
                  <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                    ·
                  </span>
                  <span
                    className={cn(
                      "tabular-nums-ui",
                      profile.attendance_done && "text-[var(--tone-success)]"
                    )}
                  >
                    Check-in {profile.attendance_days}d{profile.attendance_done ? " ✓" : ""}
                  </span>
                </span>
                {profile.role_id && (
                  <span className="whitespace-nowrap inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                      ·
                    </span>
                    <MaskedUid
                      uid={profile.role_id}
                      prefix="UID"
                      copyLabel="Endfield UID"
                    />
                  </span>
                )}
              </div>

              {profile.main_mission?.trim() && (
                <p className="mt-1 max-w-2xl truncate text-[12px] italic text-[var(--text-muted)]/90">
                  “{profile.main_mission.trim()}”
                </p>
              )}
            </div>
          </div>

          {/* Right Compact Inline 4-Metric Readout */}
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
        </div>
      </header>

      {/* Full-Bleed Operator Build Studio OR Tabbed Profile Body */}
      <AnimatePresence mode="wait" initial={false}>
        {studioOp ? (
          <motion.div
            key="ef-build-studio"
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
            {renderOperatorBuildStudio()}
          </motion.div>
        ) : (
          <motion.div
            key="ef-tabbed-body"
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
                accentColor="var(--ef-ochre)"
                value={effectiveTab}
                options={tabOptions}
                onChange={(next) => {
                  setActiveTab(next);
                  setStudioOpId(null);
                }}
              />
            )}

            <ProfileTabPanel
              tabKey={effectiveTab}
              direction={tabDir}
              className="space-y-5"
            >
              {/* SUMMARY TAB */}
              {effectiveTab === "overview" && (
                <div className="space-y-5">
                  {/* BAND 1 — Full-Width Live Endfield Field Squad Spotlight + 4-Across Selector */}
                  {spotlightOp ? (
                    <div>
                      <section
                        aria-label="Live field squad operator spotlight"
                        className="surface-card relative rounded-2xl overflow-hidden transition-[background-image] duration-300"
                        style={{
                          backgroundImage: `radial-gradient(560px 360px at 18% 30%, color-mix(in srgb, ${spotlightElPal.bright} 16%, transparent), transparent 74%)`,
                        }}
                      >
                        <div className="grid grid-cols-1 md:grid-cols-12 min-h-[300px]">
                          {/* Left Art Plate — Overlapped Simultaneous Directional Slide (Zero Blank Flash) */}
                          <div className="relative min-h-[250px] md:min-h-[314px] md:col-span-4 overflow-hidden">
                            <AnimatePresence initial={false} custom={spotlightDir}>
                              <motion.div
                                key={spotlightOp.id}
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
                                    spotlightOp.illustration_url ||
                                    spotlightOp.avatar_rt_url ||
                                    spotlightOp.avatar_sq_url
                                  }
                                  fallbackSrc={
                                    spotlightOp.avatar_rt_url ||
                                    spotlightOp.avatar_sq_url
                                  }
                                  alt={spotlightOp.name}
                                  variant="bust"
                                  focalPosition={
                                    spotlightOp.illustration_url
                                      ? "50% 18%"
                                      : "50% 25%"
                                  }
                                  scrim={false}
                                  accentColor={spotlightElPal.bright}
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
                                  "linear-gradient(to right, transparent 36%, color-mix(in srgb, var(--bg-surface) 52%, transparent) 70%, var(--bg-surface) 98%)",
                              }}
                            />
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

                          {/* Right Spotlight Loadout Sheet */}
                          <motion.div
                            key={`ef-spotlight-sheet-${spotlightOp.id}`}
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
                            {/* Subtle Halcyon dither bloom + whisper ASCII halftone strictly in open right negative space */}
                            <ProfileDitherOverlay
                              className="right-0 top-0 h-32 w-56 max-w-[52%] opacity-[0.24]"
                              style={{
                                maskImage: CORNER_DITHER_TR_MASK,
                                WebkitMaskImage: CORNER_DITHER_TR_MASK,
                                backgroundPosition: hashProfileDitherOffset(
                                  `ef-spot:${spotlightOp.id}`
                                ),
                              }}
                            />
                            <AsciiHalftoneAccent
                              variant="corner"
                              className="absolute right-6 bottom-[60px] hidden sm:block text-right opacity-90"
                            />

                            {/* Identity Header */}
                            <div className="relative z-10 space-y-1.5">
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em] leading-tight text-[var(--text-primary)] truncate">
                                  {spotlightOp.name}
                                </h2>
                                {spotlightOp.weapon_type && (
                                  <span className="shrink-0 text-[11px] font-medium text-[var(--text-subtle)]">
                                    {spotlightOp.weapon_type}
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--text-muted)]">
                                {spotlightOp.profession && (
                                  <span className="text-[var(--text-secondary)]">
                                    {spotlightOp.profession}
                                  </span>
                                )}
                                {spotlightOp.profession && spotlightOp.property && (
                                  <span
                                    aria-hidden="true"
                                    className="text-[var(--text-subtle)]/65"
                                  >
                                    ·
                                  </span>
                                )}
                                {spotlightOp.property && (
                                  <span
                                    className="font-medium"
                                    style={{ color: spotlightElPal.cssVar }}
                                  >
                                    {spotlightOp.property}
                                  </span>
                                )}
                                <span
                                  aria-hidden="true"
                                  className="text-[var(--text-subtle)]/65"
                                >
                                  ·
                                </span>
                                <span
                                  className="tabular-nums-ui font-semibold"
                                  style={{ color: spotlightRarityPal.bright }}
                                >
                                  {spotlightOp.rarity}★
                                </span>
                                <span
                                  aria-hidden="true"
                                  className="text-[var(--text-subtle)]/65"
                                >
                                  ·
                                </span>
                                <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                                  Lv. {spotlightOp.level} · E{spotlightOp.evolve_phase}
                                </span>
                                <span
                                  aria-hidden="true"
                                  className="text-[var(--text-subtle)]/65"
                                >
                                  ·
                                </span>
                                <ProgressionPips
                                  count={spotlightOp.potential_level}
                                  max={5}
                                  shape="bar"
                                  color={spotlightElPal.cssVar}
                                  label={`P${spotlightOp.potential_level}`}
                                  compact
                                />
                              </div>
                            </div>

                            {/* Combat Skills 4-Column Hairline Telemetry + Slash Readout */}
                            {spotlightOp.skills.length > 0 && (
                              <div className="relative z-10 space-y-2">
                                <div className="tabular-nums-ui flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11.5px]">
                                  <span className="text-[var(--text-subtle)]">
                                    Combat skills
                                  </span>
                                  <span className="font-semibold text-[var(--text-secondary)]">
                                    {spotlightOp.skills.map((s) => s.level).join(" / ")}
                                  </span>
                                </div>

                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-2.5 sm:divide-x sm:divide-white/[0.06] pt-0.5">
                                  {spotlightOp.skills.slice(0, 4).map((sk, idx) => {
                                    const cap = sk.max_level > 0 ? sk.max_level : 12;
                                    const isMaxed = sk.level >= cap;
                                    return (
                                      <div
                                        key={sk.id}
                                        title={`${shortenSkillKind(sk.skill_type, idx)} · ${sk.name} (Lv. ${sk.level}/${cap})`}
                                        className={cn(
                                          "min-w-0",
                                          idx > 0 && "sm:pl-4",
                                          idx < Math.min(4, spotlightOp.skills.length) - 1 &&
                                            "sm:pr-3"
                                        )}
                                      >
                                        <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                                          {shortSkillLabel(sk.skill_type, idx)}
                                        </div>
                                        <div className="mt-1 flex items-baseline gap-1.5">
                                          <span
                                            className={cn(
                                              "font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em] whitespace-nowrap",
                                              isMaxed
                                                ? "text-[var(--ef-ochre)]"
                                                : "text-[var(--text-primary)]"
                                            )}
                                          >
                                            <DossierMetricValue value={`Lv. ${sk.level}`} />
                                          </span>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {/* Compact Weapon & Protocol Gear Row */}
                            <div className="relative z-10 border-t border-white/[0.06] pt-3 space-y-2">
                              {spotlightOp.weapon ? (
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <SafeIcon
                                    src={spotlightOp.weapon.icon_url}
                                    alt={spotlightOp.weapon.name}
                                    fit="contain"
                                    className="h-9 w-9 shrink-0 rounded bg-white/[0.03] p-0.5"
                                  />
                                  <div className="min-w-0 flex-1 space-y-0.5">
                                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                      <span
                                        className="text-[12.5px] font-medium text-[var(--text-primary)] truncate"
                                        title={spotlightOp.weapon.name}
                                      >
                                        {spotlightOp.weapon.name}
                                      </span>
                                      <span className="tabular-nums-ui shrink-0 text-[11px] font-medium text-[var(--ef-ochre)]">
                                        Lv. {spotlightOp.weapon.level} · Refine{" "}
                                        {spotlightOp.weapon.breakthrough_level}
                                        {spotlightOp.weapon.rarity > 0
                                          ? ` · ${spotlightOp.weapon.rarity}★`
                                          : ""}
                                      </span>
                                    </div>

                                    {spotlightGearSummary && (
                                      <div className="tabular-nums-ui flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                                        <span className="text-[var(--text-subtle)]">
                                          Protocol gear
                                        </span>
                                        <span className="font-medium text-[var(--text-secondary)]">
                                          {spotlightGearSummary.equippedCount}/5
                                        </span>
                                        {spotlightGearSummary.setBadges.map((sb) => (
                                          <span
                                            key={sb.name}
                                            className="inline-flex items-baseline gap-1 min-w-0"
                                          >
                                            <span
                                              aria-hidden="true"
                                              className="text-[var(--text-subtle)]/60"
                                            >
                                              ·
                                            </span>
                                            <span
                                              className="font-semibold shrink-0"
                                              style={{ color: spotlightElPal.cssVar }}
                                            >
                                              {sb.count}pc
                                            </span>
                                            <span className="truncate">
                                              {sb.name}
                                            </span>
                                          </span>
                                        ))}
                                        {spotlightGearSummary.tacticalName && (
                                          <span className="inline-flex items-baseline gap-1 min-w-0">
                                            <span
                                              aria-hidden="true"
                                              className="text-[var(--text-subtle)]/60"
                                            >
                                              ·
                                            </span>
                                            <span className="truncate text-[var(--ef-slate)]">
                                              {spotlightGearSummary.tacticalName}
                                            </span>
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              ) : (
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-[var(--text-muted)]">
                                  <span>Standard issue weapon</span>
                                  {spotlightGearSummary && (
                                    <>
                                      <span
                                        aria-hidden="true"
                                        className="text-[var(--text-subtle)]/60"
                                      >
                                        ·
                                      </span>
                                      <span className="tabular-nums-ui">
                                        Protocol gear {spotlightGearSummary.equippedCount}/5
                                      </span>
                                    </>
                                  )}
                                </div>
                              )}
                            </div>

                            {/* Action Footer */}
                            <div className="relative z-10 border-t border-white/[0.06] pt-3 flex flex-wrap items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  openStudio(spotlightOp.id, "overview")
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

                      {/* 4-Across Active Field Squad Selector */}
                      {featuredOps.length > 1 && (
                        <div
                          role="listbox"
                          aria-label="Active field squad operators"
                          className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2.5"
                        >
                          {featuredOps.map((op) => {
                            const elPal = getEndfieldElementPalette(op.property);
                            const rarPal = getEndfieldRarityPalette(op.rarity);
                            const isActive = op.id === spotlightOp.id;

                            return (
                              <motion.button
                                key={op.id}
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
                                title={`${op.name} · Lv. ${op.level} · E${op.evolve_phase} · P${op.potential_level}`}
                                onClick={() => selectSpotlight(op.id)}
                                style={
                                  isActive
                                    ? {
                                        backgroundColor: `color-mix(in srgb, ${elPal.cssVar} 11%, var(--bg-elevated))`,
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
                                    layoutId="ef-spotlight-active-frame"
                                    aria-hidden="true"
                                    transition={
                                      enableAnimations
                                        ? pillSpring
                                        : instantTransition
                                    }
                                    style={{
                                      backgroundColor: "transparent",
                                      boxShadow: `inset 0 0 0 1.5px color-mix(in srgb, ${elPal.cssVar} 76%, transparent), 0 0 16px -4px color-mix(in srgb, ${elPal.cssVar} 34%, transparent)`,
                                    }}
                                    className="pointer-events-none absolute inset-0 z-20 rounded-xl"
                                  />
                                )}

                                <div className="relative z-10 h-10 w-10 shrink-0 overflow-hidden rounded-lg">
                                  <PortraitFrame
                                    src={
                                      op.avatar_sq_url ||
                                      op.avatar_rt_url ||
                                      op.illustration_url
                                    }
                                    fallbackSrc={
                                      op.avatar_rt_url || op.illustration_url
                                    }
                                    alt={op.name}
                                    variant="avatar"
                                    isCroppedFace
                                    accentColor={elPal.cssVar}
                                    className="h-full w-full rounded-lg border-0 transition-transform duration-200 group-hover:scale-[1.05]"
                                  />
                                </div>

                                <div className="relative z-10 min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-1.5">
                                    <span className="truncate text-[12.5px] font-medium leading-tight text-[var(--text-primary)]">
                                      {op.name}
                                    </span>
                                    <span
                                      className="tabular-nums-ui shrink-0 text-[10px] font-semibold leading-none"
                                      style={{ color: rarPal.bright }}
                                    >
                                      {op.rarity}★
                                    </span>
                                  </div>
                                  <div className="mt-1 flex items-baseline gap-1.5 tabular-nums-ui whitespace-nowrap text-[11px] leading-none">
                                    <span
                                      className="font-semibold"
                                      style={{ color: elPal.cssVar }}
                                    >
                                      P{op.potential_level}
                                    </span>
                                    <span
                                      aria-hidden="true"
                                      className="text-[var(--text-subtle)]/50"
                                    >
                                      ·
                                    </span>
                                    <span className="text-[var(--text-secondary)]">
                                      Lv. {op.level}
                                    </span>
                                    {op.property && (
                                      <>
                                        <span
                                          aria-hidden="true"
                                          className="text-[var(--text-subtle)]/50"
                                        >
                                          ·
                                        </span>
                                        <span className="truncate text-[var(--text-muted)]">
                                          {op.property}
                                        </span>
                                      </>
                                    )}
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
                      No active field squad operators available for this account.
                    </div>
                  )}

                  {/* BAND 2 — Account & Exploration Summary Strip */}
                  <section
                    aria-label="Account and exploration summary"
                    className={cn(
                      "surface-card relative rounded-2xl overflow-hidden border-white/[0.06] grid divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06]",
                      accountSummaryCells.length >= 6
                        ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-6"
                        : accountSummaryCells.length === 5
                        ? "grid-cols-2 sm:grid-cols-5"
                        : "grid-cols-2 sm:grid-cols-4"
                    )}
                  >
                    <ProfileDitherOverlay
                      className="right-0 bottom-0 h-16 w-40 max-w-[45%] opacity-[0.16]"
                      style={{
                        maskImage: CORNER_DITHER_BR_MASK,
                        WebkitMaskImage: CORNER_DITHER_BR_MASK,
                        backgroundPosition: hashProfileDitherOffset(
                          `ef-summary:${profile.role_id}`
                        ),
                      }}
                    />
                    {accountSummaryCells.map((cell) => {
                      const inner = (
                        <>
                          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[var(--text-subtle)] truncate">
                            <span className="truncate">{cell.label}</span>
                            {cell.action && (
                              <ArrowUpRight
                                aria-hidden="true"
                                className="h-3 w-3 shrink-0 opacity-60 transition-opacity group-hover:opacity-100"
                              />
                            )}
                          </div>
                          <div
                            className="font-display tabular-nums-ui mt-1 text-[17px] font-semibold leading-tight truncate"
                            style={{ color: cell.accent }}
                          >
                            <DossierMetricValue value={cell.value} />
                          </div>
                        </>
                      );
                      return cell.action ? (
                        <button
                          key={cell.label}
                          type="button"
                          title={cell.title}
                          onClick={cell.action}
                          className="group btn-press relative z-10 px-4 py-3 min-w-0 text-left transition-colors hover:bg-white/[0.03]"
                        >
                          {inner}
                        </button>
                      ) : (
                        <div
                          key={cell.label}
                          title={cell.title}
                          className="relative z-10 px-4 py-3 min-w-0"
                        >
                          {inner}
                        </div>
                      );
                    })}
                  </section>

                  {/* BAND 3 — Talos-II Domain Development & Outposts */}
                  {hasDomains && (
                    <section className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text-primary)]">
                          <Compass
                            aria-hidden="true"
                            className="h-3.5 w-3.5 text-[var(--ef-ochre)]"
                          />
                          <span>Domain development &amp; outposts</span>
                        </h3>
                        <span className="tabular-nums-ui text-[11.5px] text-[var(--text-muted)]">
                          {profile.domains.length}{" "}
                          {profile.domains.length === 1 ? "region" : "regions"}
                          {totalZones > 0 &&
                            ` · ${totalZones} ${totalZones === 1 ? "zone" : "zones"}`}
                        </span>
                      </div>

                      <div
                        className={cn(
                          "grid gap-3.5 items-start",
                          profile.domains.length === 1
                            ? "grid-cols-1"
                            : "grid-cols-1 xl:grid-cols-2"
                        )}
                      >
                        {profile.domains.map((dom) => {
                          const key = dom.domain_id || dom.name;
                          const zones = dom.zones ?? [];
                          const expanded = Boolean(expandedDomainIds[key]);
                          const pct = computeDomainCompletion(dom);
                          const isComplete = pct !== null && pct >= 100;

                          const domainMetrics = [
                            { label: "Chests", count: dom.chests, total: dom.chests_total },
                            { label: "Puzzles", count: dom.puzzles, total: dom.puzzles_total },
                            { label: "Aurylene", count: dom.pieces, total: dom.pieces_total },
                            {
                              label: "Gear",
                              count: dom.equip_chests ?? 0,
                              total: dom.equip_chests_total,
                            },
                            {
                              label: "Blackboxes",
                              count: dom.blackboxes,
                              total: dom.blackboxes_total,
                            },
                            {
                              label: "Tr-Stars",
                              count: dom.trstars ?? 0,
                              total: dom.trstars_total,
                            },
                          ].filter((m) => m.count > 0 || (m.total ?? 0) > 0);

                          return (
                            <div
                              key={key}
                              className={cn(
                                "surface-card relative rounded-2xl border-white/[0.06] overflow-hidden flex flex-col",
                                showDitherTextures && "surface-dot-grid"
                              )}
                            >
                              {/* Subtle top-right radial ochre wash + whisper corner dither */}
                              <div
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-0"
                                style={{
                                  background:
                                    "radial-gradient(280px 140px at 94% 0%, color-mix(in srgb, var(--ef-ochre) 10%, transparent), transparent 72%)",
                                }}
                              />
                              <ProfileDitherOverlay
                                className="right-0 top-0 h-24 w-44 max-w-[48%] opacity-[0.18]"
                                style={{
                                  maskImage: CORNER_DITHER_TR_MASK,
                                  WebkitMaskImage: CORNER_DITHER_TR_MASK,
                                  backgroundPosition: hashProfileDitherOffset(
                                    `ef-dom:${key}`
                                  ),
                                }}
                              />

                              {/* Header band */}
                              <div className="relative z-10 p-4 pb-3.5">
                                <div className="flex items-baseline justify-between gap-3">
                                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
                                    <span className="font-display text-[17px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                                      {dom.name}
                                    </span>
                                    <span className="tabular-nums-ui text-[11.5px] font-medium text-[var(--text-muted)]">
                                      Region Lv. {dom.level}
                                    </span>
                                  </div>

                                  {pct !== null && (
                                    <span
                                      className={cn(
                                        "font-display tabular-nums-ui shrink-0 text-[22px] font-semibold leading-none",
                                        isComplete
                                          ? "text-[var(--tone-success)]"
                                          : "text-[var(--ef-ochre)]"
                                      )}
                                    >
                                      <DossierMetricValue value={`${pct}%`} />
                                    </span>
                                  )}
                                </div>

                                {pct !== null && (
                                  <DotMatrixBar
                                    percent={pct}
                                    color={
                                      isComplete
                                        ? "var(--tone-success)"
                                        : "var(--ef-ochre)"
                                    }
                                    size="xs"
                                    className="mt-3"
                                    ariaLabel={`${dom.name} exploration`}
                                  />
                                )}
                              </div>

                              {/* Hairline-divided Typographic Exploration Stat Grid */}
                              {domainMetrics.length > 0 && (
                                <div className="relative z-10 overflow-hidden border-t border-white/[0.06]">
                                  <div
                                    className={cn(
                                      "-mb-px -mr-px grid",
                                      domainMetrics.length === 4
                                        ? "grid-cols-2"
                                        : "grid-cols-2 sm:grid-cols-3"
                                    )}
                                  >
                                    {domainMetrics.map((m) => {
                                      const hasTotal =
                                        m.total != null && m.total > 0;
                                      const isMaxed =
                                        hasTotal && m.count >= m.total!;
                                      return (
                                        <div
                                          key={m.label}
                                          className="flex items-baseline justify-between gap-2 border-b border-r border-white/[0.05] px-4 py-2.5"
                                        >
                                          <span className="text-[11px] text-[var(--text-muted)] truncate">
                                            {m.label}
                                          </span>
                                          <span
                                            className={cn(
                                              "tabular-nums-ui shrink-0 text-[12px] font-semibold",
                                              isMaxed
                                                ? "text-[var(--tone-success)]"
                                                : "text-[var(--text-primary)]"
                                            )}
                                          >
                                            {hasTotal ? (
                                              <>
                                                {m.count}
                                                <span
                                                  className={cn(
                                                    "font-normal",
                                                    isMaxed
                                                      ? "text-[var(--tone-success)]/75"
                                                      : "text-[var(--text-subtle)]"
                                                  )}
                                                >
                                                  {" "}/ {m.total}
                                                </span>
                                              </>
                                            ) : (
                                              m.count
                                            )}
                                          </span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}

                              {/* Settlement Outposts List */}
                              {dom.settlements.length > 0 && (
                                <div className="relative z-10 border-t border-white/[0.06] bg-[var(--bg-recessed)]/40 px-4 py-3">
                                  <div className="mb-1.5 text-[10.5px] font-medium text-[var(--text-subtle)]">
                                    Settlement outposts
                                  </div>
                                  <div className="divide-y divide-white/[0.05]">
                                    {dom.settlements.map((st) => {
                                      const hasMoney =
                                        st.money_max != null && st.money_max > 0;
                                      const remain = st.remain_money ?? 0;
                                      const isMoneyMaxed =
                                        hasMoney && remain >= st.money_max!;
                                      const moneyPct = hasMoney
                                        ? Math.min(
                                            100,
                                            Math.round(
                                              (remain / st.money_max!) * 100
                                            )
                                          )
                                        : 0;
                                      return (
                                        <div
                                          key={st.id || st.name}
                                          className="flex items-center justify-between gap-3 py-2 first:pt-1 last:pb-0.5"
                                        >
                                          <div className="flex items-center gap-2.5 min-w-0">
                                            <div className="h-6 w-6 shrink-0 overflow-hidden rounded-md bg-[#131215]">
                                              <SafeIcon
                                                src={st.officer_avatar_url}
                                                alt={st.officer_name || st.name}
                                                fallbackText={
                                                  st.officer_name || st.name
                                                }
                                                fit="cover"
                                                className="h-full w-full object-cover object-[50%_18%]"
                                              />
                                            </div>
                                            <span
                                              title={st.name}
                                              className="truncate text-[12px] font-medium text-[var(--text-primary)]"
                                            >
                                              {st.name}
                                            </span>
                                          </div>

                                          <div className="tabular-nums-ui flex shrink-0 items-center gap-2 text-[11px]">
                                            {hasMoney && (
                                              <>
                                                {isMoneyMaxed ? (
                                                  <span className="inline-flex items-center gap-1 text-[var(--tone-success)]">
                                                    <Check
                                                      aria-hidden="true"
                                                      className="h-3 w-3 shrink-0"
                                                    />
                                                    <span>
                                                      {formatCompactMoney(remain)}{" "}
                                                      /{" "}
                                                      {formatCompactMoney(
                                                        st.money_max!
                                                      )}
                                                    </span>
                                                  </span>
                                                ) : (
                                                  <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                                                    <span>
                                                      {formatCompactMoney(remain)}{" "}
                                                      /{" "}
                                                      {formatCompactMoney(
                                                        st.money_max!
                                                      )}
                                                    </span>
                                                    <span
                                                      aria-hidden="true"
                                                      className="hidden sm:inline-block h-[2px] w-16 overflow-hidden rounded-full bg-white/[0.08]"
                                                    >
                                                      <span
                                                        className="block h-full rounded-full bg-[var(--ef-ochre)]"
                                                        style={{
                                                          width: `${moneyPct}%`,
                                                        }}
                                                      />
                                                    </span>
                                                  </span>
                                                )}
                                                <span
                                                  aria-hidden="true"
                                                  className="text-[var(--text-subtle)]/70"
                                                >
                                                  ·
                                                </span>
                                              </>
                                            )}
                                            <span className="font-medium text-[var(--text-secondary)]">
                                              Lv. {st.level}
                                            </span>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}

                              {/* Expandable Zone Breakdown Footer */}
                              {zones.length > 0 && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => toggleDomain(key)}
                                    aria-expanded={expanded}
                                    className="btn-press relative z-10 w-full border-t border-white/[0.06] px-4 py-2.5 flex items-center justify-between text-[11.5px] text-[var(--text-secondary)] transition-colors hover:bg-white/[0.03] hover:text-[var(--text-primary)]"
                                  >
                                    <span className="tabular-nums-ui">
                                      {zones.length} zone breakdown
                                    </span>
                                    <ChevronDown
                                      aria-hidden="true"
                                      className={cn(
                                        "h-3.5 w-3.5 text-[var(--text-muted)] transition-transform duration-200",
                                        expanded ? "rotate-180" : ""
                                      )}
                                    />
                                  </button>

                                  <AnimatePresence initial={false}>
                                    {expanded && (
                                      <motion.div
                                        key={`ef-zones-${key}`}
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
                                        <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:gap-px bg-white/[0.05] border-t border-white/[0.06]">
                                          {zones.map((z) => {
                                            const zPct =
                                              computeZoneCompletion(z);
                                            const zComplete =
                                              zPct !== null && zPct >= 100;
                                            const zoneMetrics = [
                                              { label: "Chests", ...z.chests },
                                              {
                                                label: "Puzzles",
                                                ...z.puzzles,
                                              },
                                              {
                                                label: "Aurylene",
                                                ...z.pieces,
                                              },
                                              {
                                                label: "Gear",
                                                ...z.equip_chests,
                                              },
                                              {
                                                label: "Boxes",
                                                ...z.blackboxes,
                                              },
                                              {
                                                label: "Tr-Stars",
                                                ...z.trstars,
                                              },
                                            ].filter(
                                              (m) => m.count > 0 || m.total > 0
                                            );

                                            return (
                                              <div
                                                key={z.level_id || z.name}
                                                className="bg-[var(--bg-recessed)] px-4 py-3 space-y-2"
                                              >
                                                <div className="flex items-center justify-between gap-2">
                                                  <span
                                                    title={z.name}
                                                    className="text-[12px] font-medium text-[var(--text-primary)] truncate"
                                                  >
                                                    {z.name}
                                                  </span>
                                                  {zPct !== null && (
                                                    <span
                                                      className={cn(
                                                        "tabular-nums-ui shrink-0 text-[11px] font-semibold",
                                                        zComplete
                                                          ? "text-[var(--tone-success)]"
                                                          : "text-[var(--text-secondary)]"
                                                      )}
                                                    >
                                                      <DossierMetricValue
                                                        value={`${zPct}%`}
                                                      />
                                                    </span>
                                                  )}
                                                </div>

                                                {zPct !== null && (
                                                  <DotMatrixBar
                                                    percent={zPct}
                                                    color={
                                                      zComplete
                                                        ? "var(--tone-success)"
                                                        : "var(--ef-ochre)"
                                                    }
                                                    size="xs"
                                                    simpleHeightClass="h-[3px]"
                                                    ariaLabel={`${z.name} exploration`}
                                                  />
                                                )}

                                                {zoneMetrics.length > 0 && (
                                                  <div className="tabular-nums-ui flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10.5px]">
                                                    {zoneMetrics.map((m) => {
                                                      const full =
                                                        m.total > 0 &&
                                                        m.count >= m.total;
                                                      return (
                                                        <span
                                                          key={m.label}
                                                          className="inline-flex items-baseline gap-1"
                                                        >
                                                          <span
                                                            className={cn(
                                                              full
                                                                ? "text-[var(--tone-success)]/80"
                                                                : "text-[var(--text-subtle)]"
                                                            )}
                                                          >
                                                            {m.label}
                                                          </span>
                                                          <span
                                                            className={cn(
                                                              "font-semibold",
                                                              full
                                                                ? "text-[var(--tone-success)]"
                                                                : "text-[var(--text-secondary)]"
                                                            )}
                                                          >
                                                            {formatMetricRatio(
                                                              m.count,
                                                              m.total
                                                            )}
                                                          </span>
                                                        </span>
                                                      );
                                                    })}
                                                  </div>
                                                )}
                                              </div>
                                            );
                                          })}
                                        </div>
                                      </motion.div>
                                    )}
                                  </AnimatePresence>
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}
                </div>
              )}

              {/* OPERATORS TAB */}
              {effectiveTab === "operators" && (
                <section className="space-y-3.5">
                  <RosterToolbar
                    search={rosterSearch}
                    onSearchChange={setRosterSearch}
                    searchPlaceholder="Search operators, class, element, or weapon…"
                    sortValue={rosterSort}
                    sortOptions={ENDFIELD_SORT_OPTIONS}
                    onSortChange={(next) =>
                      setRosterSort(next as EndfieldRosterSort)
                    }
                    filterGroups={rosterFilterGroups}
                    totalCount={profile.operators.length}
                    filteredCount={filteredOperators.length}
                    itemLabel="operators"
                    hasActiveFilters={hasActiveRosterFilters}
                    onClearAll={clearRosterFilters}
                  />

                  {filteredOperators.length > 0 ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
                      {filteredOperators.map((op) => {
                        const elPal = getEndfieldElementPalette(op.property);
                        const rarPal = getEndfieldRarityPalette(op.rarity);
                        return (
                          <button
                            key={op.id}
                            type="button"
                            title={
                              op.weapon
                                ? `${op.name} · ${op.weapon.name} Lv. ${op.weapon.level}`
                                : op.name
                            }
                            onClick={() => openStudio(op.id, "operators")}
                            style={getInteractiveCardStyle(elPal.cssVar, false)}
                            className="surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl border-white/[0.06] text-left"
                          >
                            <div
                              className="relative aspect-[3/3.45] w-full overflow-hidden bg-[#131215]"
                              style={{
                                background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${elPal.bright} 18%, transparent), #131215 76%)`,
                              }}
                            >
                              <PortraitFrame
                                src={
                                  op.avatar_rt_url ||
                                  op.illustration_url ||
                                  op.avatar_sq_url
                                }
                                fallbackSrc={
                                  op.avatar_sq_url || op.illustration_url
                                }
                                alt={op.name}
                                variant="bust"
                                focalPosition={
                                  op.avatar_rt_url || op.illustration_url
                                    ? "50% 12%"
                                    : "50% 50%"
                                }
                                scrim={false}
                                accentColor={elPal.bright}
                                hoverScale
                                className="relative z-10 h-full w-full !bg-transparent"
                              />
                              <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex items-center justify-between gap-1">
                                <span
                                  className="tabular-nums-ui rounded-[5px] bg-[#131215]/88 px-1.5 py-0.5 text-[10px] font-semibold leading-none ring-1 ring-white/10"
                                  style={{ color: rarPal.bright }}
                                >
                                  {op.rarity}★
                                </span>
                                <span className="tabular-nums-ui rounded-[5px] bg-[#131215]/88 px-1.5 py-0.5 text-[10px] font-medium leading-none text-[#ece7df] ring-1 ring-white/10">
                                  Lv. {op.level}
                                </span>
                              </div>
                              {op.weapon && (
                                <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-baseline justify-end gap-1.5 bg-gradient-to-t from-[#131215]/90 via-[#131215]/45 to-transparent px-2 pt-5 pb-1.5 text-[10px] font-medium tabular-nums-ui leading-none">
                                  <span className="truncate text-[#d9d4cb]/90">
                                    {op.weapon.name}
                                  </span>
                                </div>
                              )}
                            </div>

                            <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-2.5 py-2 space-y-1">
                              <div className="flex items-center justify-between gap-1.5 min-w-0">
                                <span
                                  title={op.name}
                                  className="text-[12px] font-medium text-[var(--text-primary)] truncate"
                                >
                                  {op.name}
                                </span>
                                <span
                                  className={cn(
                                    "tabular-nums-ui shrink-0 text-[10.5px] font-bold leading-none",
                                    op.potential_level === 0 &&
                                      "text-[var(--text-muted)]"
                                  )}
                                  style={
                                    op.potential_level > 0
                                      ? { color: elPal.cssVar }
                                      : undefined
                                  }
                                >
                                  P{op.potential_level}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-1.5 text-[10.5px] min-w-0">
                                <span className="truncate text-[var(--text-muted)]">
                                  {[op.profession, op.property]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </span>
                                <span className="tabular-nums-ui shrink-0 text-[var(--text-secondary)]">
                                  E{op.evolve_phase}
                                </span>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="surface-strip flex items-center justify-between rounded-xl px-4 py-5 text-[12px] text-[var(--text-muted)]">
                      <span>No operators match the active filters.</span>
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

              {/* DIJIANG TAB */}
              {effectiveTab === "dijiang" && hasRooms && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text-primary)]">
                      <Cpu
                        aria-hidden="true"
                        className="h-3.5 w-3.5 text-[var(--ef-slate)]"
                      />
                      <span>Dijiang deck</span>
                    </h3>
                    <span className="tabular-nums-ui text-[11.5px] text-[var(--text-muted)]">
                      {totalStationed} stationed · {profile.spaceship_rooms.length}{" "}
                      {profile.spaceship_rooms.length === 1 ? "module" : "modules"}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                    {profile.spaceship_rooms.map((rm) => {
                      const crewList = rm.crew ?? [];
                      const isReception =
                        rm.room_type === 3 ||
                        rm.name.toLowerCase().includes("reception");
                      const { active: activeShift, standby: standbyShift } =
                        splitDijiangShifts(crewList);
                      const activeStamina =
                        activeShift.length > 0
                          ? Math.round(
                              activeShift.reduce(
                                (s, c) =>
                                  s + normalizeStaminaPct(c.physical_strength),
                                0
                              ) / activeShift.length
                            )
                          : null;
                      const standbyStamina =
                        standbyShift.length > 0
                          ? Math.round(
                              standbyShift.reduce(
                                (s, c) =>
                                  s + normalizeStaminaPct(c.physical_strength),
                                0
                              ) / standbyShift.length
                            )
                          : null;

                      const renderCrewTile = (
                        member: EndfieldRoomCrew,
                        isStandby: boolean
                      ) => {
                        const staminaPct = normalizeStaminaPct(
                          member.physical_strength
                        );
                        const staminaColor = isStandby
                          ? "var(--ef-slate)"
                          : staminaPct <= 25
                          ? "var(--tone-warning)"
                          : "var(--tone-success)";
                        const targetId = resolveCrewTargetId(member);
                        const crewTitle = `${member.name} · ${
                          isStandby ? "Auto-swap standby" : "On shift"
                        } · Stamina ${staminaPct}% · Trust ${member.favorability}`;

                        const tileInner = (
                          <>
                            <div
                              className={cn(
                                "relative h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-[#131215]",
                                isStandby && "opacity-80"
                              )}
                            >
                              <SafeIcon
                                src={member.avatar_url}
                                alt={member.name}
                                fallbackText={member.name}
                                fit="cover"
                                className="h-full w-full object-cover object-[50%_18%]"
                              />
                              <div
                                aria-hidden="true"
                                className="absolute inset-x-0 bottom-0 h-[2.5px] bg-[#131215]/75"
                              >
                                <div
                                  className="h-full"
                                  style={{
                                    width: `${staminaPct}%`,
                                    backgroundColor: staminaColor,
                                  }}
                                />
                              </div>
                            </div>
                            <span
                              className={cn(
                                "mt-1.5 w-full text-[11px] font-medium leading-[1.2] truncate",
                                isStandby
                                  ? "text-[var(--text-muted)]"
                                  : "text-[var(--text-primary)]"
                              )}
                            >
                              {member.name}
                            </span>
                          </>
                        );

                        return targetId ? (
                          <button
                            key={`${rm.id}-${member.char_id}`}
                            type="button"
                            onClick={() => openStudio(targetId, "dijiang")}
                            style={getInteractiveCardStyle("var(--ef-ochre)", false, {
                              subtle: true,
                            })}
                            title={crewTitle}
                            className={cn(
                              "surface-card btn-press flex flex-col items-center rounded-lg p-1.5 text-center",
                              isStandby && "!bg-[var(--bg-recessed)]/85"
                            )}
                          >
                            {tileInner}
                          </button>
                        ) : (
                          <div
                            key={`${rm.id}-${member.char_id}`}
                            title={crewTitle}
                            className="flex flex-col items-center rounded-lg border border-white/[0.05] bg-[var(--bg-recessed)] p-1.5 text-center"
                          >
                            {tileInner}
                          </div>
                        );
                      };

                      return (
                        <div
                          key={rm.id || rm.name}
                          className={cn(
                            "surface-card relative rounded-2xl border-white/[0.06] overflow-hidden flex flex-col",
                            showDitherTextures && "surface-dot-grid"
                          )}
                        >
                          <ProfileDitherOverlay
                            className="right-0 top-0 h-20 w-32 max-w-[46%] opacity-[0.16]"
                            style={{
                              maskImage: CORNER_DITHER_TR_MASK,
                              WebkitMaskImage: CORNER_DITHER_TR_MASK,
                              backgroundPosition: hashProfileDitherOffset(
                                `ef-room:${rm.id || rm.name}`
                              ),
                            }}
                          />

                          {/* Module Header */}
                          <div className="relative z-10 px-4 py-2.5 border-b border-white/[0.06] flex items-center justify-between gap-2">
                            <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                              {rm.name}
                            </span>
                            <div className="tabular-nums-ui flex items-center gap-1.5 shrink-0 text-[11px]">
                              <span className="font-medium text-[var(--text-secondary)]">
                                Lv. {rm.level}
                              </span>
                              <span
                                aria-hidden="true"
                                className="text-[var(--text-subtle)]/70"
                              >
                                ·
                              </span>
                              <span className="text-[var(--text-muted)]">
                                {standbyShift.length > 0
                                  ? `${activeShift.length} + ${standbyShift.length}`
                                  : crewList.length > 0
                                  ? `${rm.crew_count} crew`
                                  : isReception
                                  ? "Liaison"
                                  : "0 crew"}
                              </span>
                            </div>
                          </div>

                          {/* Module Crew Body */}
                          <div className="relative z-10 p-3 flex-1 flex flex-col gap-2.5">
                            {crewList.length > 0 ? (
                              <>
                                {/* Active Shift */}
                                <div className="space-y-1.5">
                                  <div className="flex items-center justify-between text-[10.5px]">
                                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                                      <span
                                        aria-hidden="true"
                                        className="h-1.5 w-1.5 rounded-full bg-[var(--tone-success)]"
                                      />
                                      <span>On shift</span>
                                    </span>
                                    {activeStamina !== null && (
                                      <span
                                        className={cn(
                                          "tabular-nums-ui font-medium",
                                          activeStamina <= 25
                                            ? "text-[var(--tone-warning)]"
                                            : "text-[var(--tone-success)]"
                                        )}
                                      >
                                        {activeStamina}% stamina
                                      </span>
                                    )}
                                  </div>
                                  <div className="grid grid-cols-3 gap-2">
                                    {activeShift.map((m) =>
                                      renderCrewTile(m, false)
                                    )}
                                  </div>
                                </div>

                                {/* Auto-Swap Standby Shift */}
                                {standbyShift.length > 0 && (
                                  <div className="space-y-1.5 border-t border-dashed border-white/[0.07] pt-2.5">
                                    <div className="flex items-center justify-between text-[10.5px]">
                                      <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
                                        <span
                                          aria-hidden="true"
                                          className="h-1.5 w-1.5 rounded-full bg-[var(--ef-slate)]"
                                        />
                                        <span>Auto-swap standby</span>
                                      </span>
                                      {standbyStamina !== null && (
                                        <span className="tabular-nums-ui text-[var(--text-muted)]">
                                          {standbyStamina}% ready
                                        </span>
                                      )}
                                    </div>
                                    <div className="grid grid-cols-3 gap-2">
                                      {standbyShift.map((m) =>
                                        renderCrewTile(m, true)
                                      )}
                                    </div>
                                  </div>
                                )}
                              </>
                            ) : isReception ? (
                              <div className="flex flex-1 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-white/[0.07] bg-[var(--bg-recessed)]/45 px-3 py-5 text-center">
                                <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                                  Clue &amp; liaison hub
                                </span>
                                <span className="text-[10.5px] text-[var(--text-muted)]">
                                  Assigned crew isn&apos;t reported by SKPort
                                </span>
                              </div>
                            ) : (
                              <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-white/[0.07] bg-[var(--bg-recessed)]/50 px-3 py-5 text-center text-[11.5px] text-[var(--text-muted)]">
                                No operators stationed
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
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
