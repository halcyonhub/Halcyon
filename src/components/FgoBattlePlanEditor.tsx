import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { toast } from "sonner";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Plus,
  Repeat,
  Save,
  Search,
  Swords,
  Trash2,
  X,
} from "./icons";
import { HalcyonSelect } from "./HalcyonSelect";
import { PixelLoader } from "./PixelLoader";
import {
  FGO_CARD_STRATEGIES,
  FGO_DPS_SLOTS,
  FGO_FILL_PRIORITIES,
  FGO_MYSTIC_CODES,
} from "../lib/gameOptions";
import { useVisualPrefs } from "../lib/preferences";
import {
  deleteFgoBattlePlan,
  listFgoBattlePlans,
  loadFgoBattlePlan,
  saveFgoBattlePlan,
  searchFgoServants,
  type FgoBattlePlan,
  type FgoBattlePlanSummary,
  type FgoPlanSlot,
  type FgoPlanStep,
  type FgoServantIndexEntry,
} from "../lib/tauri";
import { cn } from "../lib/utils";

const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

/** Halcyon signature Bayer-dithered Chaldea orbital horizon behind the battle stage */
function ChaldeaStageBackdrop() {
  const { showDitherTextures, highDpiCanvas } = useVisualPrefs();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!showDitherTextures) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let cancelled = false;
    let rafId = 0;

    const draw = () => {
      if (cancelled) return;
      const rect = canvas.getBoundingClientRect();
      const dpr = highDpiCanvas ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (w <= 0 || h <= 0) return;

      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const isLight = document.documentElement.dataset.theme === "light";
      const step = 4;
      const cols = Math.ceil(w / step);
      const rows = Math.ceil(h / step);

      // Center concentric Chaldea rings gently behind the Attack orb / right-center horizon
      const cx = w * 0.78;
      const cy = h * 0.62;
      const maxR = Math.max(w, h) * 0.72;

      for (let r = 0; r < rows; r++) {
        const y = r * step;
        const ny = y / Math.max(1, h);
        for (let c = 0; c < cols; c++) {
          const x = c * step;
          const dx = x - cx;
          const dy = (y - cy) * 1.15;
          const dist = Math.hypot(dx, dy) / maxR;

          // Concentric Chaldea rings + faint tactical horizon band near bottom
          const rings = Math.pow(Math.sin(dist * 24) * 0.5 + 0.5, 2.2) * Math.exp(-dist * 1.9);
          const horizon = Math.exp(-Math.pow((ny - 0.88) * 5.2, 2)) * 0.32;
          const field = Math.max(rings * 0.9, horizon);
          if (field <= 0.04) continue;

          const bayer = (BAYER4[r & 3][c & 3] + 0.5) / 16;
          if (field <= bayer * 0.78) continue;

          const strength = Math.min(1, (field - bayer * 0.55) * 1.7);
          const alpha = (isLight ? 0.06 : 0.05) + strength * (isLight ? 0.14 : 0.15);
          const useGold = ny > 0.76 && ((c + r) & 3) === 0;
          ctx.fillStyle = useGold
            ? `rgba(214, 180, 106, ${(alpha * 0.85).toFixed(3)})`
            : isLight
            ? `rgba(74, 102, 150, ${alpha.toFixed(3)})`
            : `rgba(134, 160, 212, ${alpha.toFixed(3)})`;
          ctx.fillRect(x, y, strength > 0.58 ? 1.8 : 1.25, strength > 0.58 ? 1.8 : 1.25);
        }
      }
    };

    const schedule = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        draw();
      });
    };

    draw();
    const ro = new ResizeObserver(schedule);
    ro.observe(canvas);
    const mo = new MutationObserver(schedule);
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      mo.disconnect();
    };
  }, [showDitherTextures, highDpiCanvas]);

  if (!showDitherTextures) return null;
  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}

/* Warm desaturated mineral fills harmonized with Halcyon Cozy Dark */
const SLOT_PALETTE = [
  {
    fill: "#b5564c",
    fillHover: "#c46258",
    dot: "#d67d6b",
    text: "#faf6f0",
    letters: ["a", "b", "c"] as const,
  },
  {
    fill: "#4179ad",
    fillHover: "#4d87bd",
    dot: "#6fa6d6",
    text: "#faf6f0",
    letters: ["d", "e", "f"] as const,
  },
  {
    fill: "#bc7f35",
    fillHover: "#cb8c40",
    dot: "#d6b46a",
    text: "#faf6f0",
    letters: ["g", "h", "i"] as const,
  },
] as const;

const MASTER_PALETTE = {
  fill: "#367d76",
  fillHover: "#418d86",
  text: "#f7f4ee",
  letters: ["j", "k", "l"] as const,
};

const ENEMY_PALETTE = {
  fill: "#4c8a60",
  dot: "#82be90",
  text: "#f7f4ee",
};

const BACK_ROW_ENEMIES = [1, 2, 3] as const;
const FRONT_ROW_ENEMIES = [4, 5, 6] as const;

const ENEMY_SLOT_META: Record<
  number,
  { pos: string; shortPos: string; row: "back" | "front" }
> = {
  1: { pos: "Back Left", shortPos: "Back L", row: "back" },
  2: { pos: "Back Center", shortPos: "Back C", row: "back" },
  3: { pos: "Back Right", shortPos: "Back R", row: "back" },
  4: { pos: "Front Left", shortPos: "Front L", row: "front" },
  5: { pos: "Front Center", shortPos: "Front C", row: "front" },
  6: { pos: "Front Right", shortPos: "Front R", row: "front" },
};

function planUsesSixEnemyTargets(plan: FgoBattlePlan): boolean {
  return plan.turns.some(
    (t) =>
      (t.enemy_target != null && t.enemy_target >= 4) ||
      t.steps.some(
        (s) =>
          (s.kind === "servant_skill" || s.kind === "master_skill") &&
          s.enemy_target != null &&
          s.enemy_target >= 4
      )
  );
}

function formatEnemyTargetLabel(
  enemyNum: number,
  showRowContext: boolean
): string {
  const meta = ENEMY_SLOT_META[enemyNum];
  if (!meta) return `Enemy ${enemyNum}`;
  if (meta.row === "front" || showRowContext) {
    return `Enemy ${enemyNum} (${meta.pos})`;
  }
  return `Enemy ${enemyNum}`;
}

function formatEnemyTargetStatus(
  enemyNum: number,
  showRowContext: boolean
): string {
  const meta = ENEMY_SLOT_META[enemyNum];
  if (!meta) return `Lock Enemy ${enemyNum}`;
  if (meta.row === "front" || showRowContext) {
    return `Lock Enemy ${enemyNum} · ${meta.shortPos}`;
  }
  return `Lock Enemy ${enemyNum}`;
}

const SWAP_PALETTE = {
  fill: "#7261a8",
  text: "#f7f4ee",
};

const ATTACK_PALETTE = {
  fill: "#4179ad",
  fillHover: "#4d87bd",
  text: "#faf6f0",
};

const OPTION_FILLS = [
  { fill: "#4c8a60", text: "#faf6f0" }, // Option 1 / Quick
  { fill: "#4179ad", text: "#faf6f0" }, // Option 2 / Arts
  { fill: "#b5564c", text: "#faf6f0" }, // Option 3 / Buster
] as const;

const KEYCAP_SHADOW =
  "inset 0 1px 0 rgba(255, 248, 235, 0.18), 0 2px 6px rgba(0, 0, 0, 0.28)";

type SpecialSubMode = "np2" | "np3" | "choices2" | "choices3";

interface ChoicePreset {
  servant: string;
  servantIds?: number[];
  skills?: number[];
  labels: string[];
  values: number[];
  field: "np_type" | "skill_choice";
  alsoNeedsTarget?: boolean;
}

const SPECIAL_PRESETS: Record<SpecialSubMode, ChoicePreset[]> = {
  np3: [
    {
      servant: "Space Ishtar",
      servantIds: [1100900],
      skills: [2],
      labels: ["Quick NP", "Arts NP", "Buster NP"],
      values: [3, 1, 2],
      field: "np_type",
    },
  ],
  np2: [
    {
      servant: "EMIYA",
      servantIds: [200100],
      skills: [3],
      labels: ["Arts NP", "Buster NP"],
      values: [1, 2],
      field: "np_type",
    },
    {
      servant: "BB Dubai",
      servantIds: [2300600],
      skills: [3],
      labels: ["Attack NP", "Defense NP"],
      values: [1, 2],
      field: "np_type",
    },
  ],
  choices2: [
    {
      servant: "Kukulkan",
      servantIds: [2501100],
      skills: [1, 2, 3],
      labels: ["Skip Stars", "Consume 10 Stars"],
      values: [1, 2],
      field: "skill_choice",
      alsoNeedsTarget: true,
    },
    {
      servant: "Dante Alighieri",
      servantIds: [2801000],
      skills: [2],
      labels: ["Heaven (Arts)", "Hell (Buster)"],
      values: [1, 2],
      field: "skill_choice",
    },
    {
      servant: "Barghest (Summer)",
      servantIds: [204900],
      skills: [3],
      labels: ["AoE NP", "Single-Target NP"],
      values: [1, 2],
      field: "skill_choice",
    },
    {
      servant: "Ashwatthama",
      servantIds: [203300],
      skills: [1],
      labels: ["Invincible", "Guts"],
      values: [1, 2],
      field: "skill_choice",
    },
    {
      servant: "Prelati",
      servantIds: [505600, 505700],
      skills: [1],
      labels: ["Keep Form", "Switch Form"],
      values: [1, 2],
      field: "skill_choice",
    },
    {
      servant: "Lilith",
      servantIds: [405900],
      skills: [3],
      labels: ["Skip Effect", "Apply Effect"],
      values: [1, 2],
      field: "skill_choice",
    },
    {
      servant: "Flora",
      servantIds: [1002000, 1002100],
      skills: [3],
      labels: ["Normal State", "Underworld Garden"],
      values: [1, 2],
      field: "skill_choice",
    },
  ],
  choices3: [
    {
      servant: "Hakuno",
      servantIds: [2300700, 2300800],
      skills: [3],
      labels: ["Sky", "Earth", "Man"],
      values: [1, 2, 3],
      field: "skill_choice",
    },
    {
      servant: "Soujuurou",
      servantIds: [704900],
      skills: [3],
      labels: ["Quick", "Arts", "Buster"],
      values: [1, 2, 3],
      field: "skill_choice",
    },
    {
      servant: "Charlotte (Summer)",
      servantIds: [603800],
      skills: [3],
      labels: ["Arts Up", "Crit Up", "NP Up"],
      values: [1, 2, 3],
      field: "skill_choice",
    },
    {
      servant: "Van Gogh (Miner)",
      servantIds: [305600],
      skills: [1],
      labels: ["Quick", "Arts", "Buster"],
      values: [1, 2, 3],
      field: "skill_choice",
    },
    {
      servant: "Angra Mainyu",
      servantIds: [1100100],
      skills: [3],
      labels: ["No Guts", "50% Guts", "1 HP Guts"],
      values: [1, 2, 3],
      field: "skill_choice",
    },
  ],
};

function detectSpecialModeForServant(
  svtId: number | null | undefined,
  skill: number
): { mode: SpecialSubMode; presetIdx: number } | null {
  if (!svtId) return null;
  for (const mode of ["np3", "np2", "choices2", "choices3"] as SpecialSubMode[]) {
    const idx = SPECIAL_PRESETS[mode].findIndex(
      (p) =>
        p.servantIds?.includes(svtId) &&
        (!p.skills || p.skills.includes(skill))
    );
    if (idx !== -1) return { mode, presetIdx: idx };
  }
  return null;
}

function slugifyFileName(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${cleaned || "battle-plan"}.json`;
}

function makeStarterPlan(
  kind: "arts_3t" | "buster_plugsuit" | "multicore_3t" | "blank_3t"
): FgoBattlePlan {
  if (kind === "arts_3t") {
    return {
      file_name: "",
      name: "3T Arts Loop",
      mystic_code_id: 210,
      slots: [
        { svt_id: null, name: "Arts DPS", face_url: null, support: false },
        { svt_id: null, name: "Support A", face_url: null, support: false },
        { svt_id: null, name: "Friend Support", face_url: null, support: true },
        null,
        null,
        null,
      ],
      turns: [
        {
          steps: [
            { kind: "servant_skill", slot: 2, skill: 1, target: null },
            { kind: "servant_skill", slot: 2, skill: 2, target: 1 },
            { kind: "servant_skill", slot: 2, skill: 3, target: 1 },
            { kind: "servant_skill", slot: 3, skill: 1, target: null },
            { kind: "servant_skill", slot: 3, skill: 3, target: 1 },
            { kind: "servant_skill", slot: 1, skill: 1, target: null },
          ],
          np_slots: [1],
          enemy_target: null,
        },
        {
          steps: [{ kind: "servant_skill", slot: 3, skill: 2, target: 1 }],
          np_slots: [1],
          enemy_target: null,
        },
        {
          steps: [
            { kind: "servant_skill", slot: 1, skill: 2, target: null },
            { kind: "servant_skill", slot: 1, skill: 3, target: null },
            { kind: "master_skill", skill: 1, target: null },
          ],
          np_slots: [1],
          enemy_target: null,
        },
      ],
      card_strategy: "np",
      fill_priority: "servant",
      preferred_dps_slot: "1",
      auto_servant_skills: true,
      max_turns: 40,
    };
  }

  if (kind === "buster_plugsuit") {
    return {
      file_name: "",
      name: "3T Buster Plugsuit",
      mystic_code_id: 210,
      slots: [
        { svt_id: null, name: "Buster DPS", face_url: null, support: false },
        { svt_id: null, name: "Support A", face_url: null, support: false },
        { svt_id: null, name: "Friend Support", face_url: null, support: true },
        { svt_id: null, name: "Backline Buffer", face_url: null, support: false },
        null,
        null,
      ],
      turns: [
        {
          steps: [
            { kind: "servant_skill", slot: 1, skill: 1, target: null },
            { kind: "servant_skill", slot: 2, skill: 3, target: 1 },
            { kind: "servant_skill", slot: 3, skill: 3, target: 1 },
          ],
          np_slots: [1],
          enemy_target: null,
        },
        {
          steps: [
            { kind: "servant_skill", slot: 2, skill: 1, target: 1 },
            { kind: "servant_skill", slot: 3, skill: 1, target: 1 },
            { kind: "servant_skill", slot: 1, skill: 2, target: null },
          ],
          np_slots: [1],
          enemy_target: null,
        },
        {
          steps: [
            { kind: "order_change", front_slot: 3, back_slot: 1 },
            { kind: "servant_skill", slot: 3, skill: 1, target: null },
            { kind: "servant_skill", slot: 3, skill: 2, target: 1 },
            { kind: "servant_skill", slot: 3, skill: 3, target: 1 },
            { kind: "master_skill", skill: 1, target: null },
          ],
          np_slots: [1],
          enemy_target: null,
        },
      ],
      card_strategy: "brave",
      fill_priority: "servant",
      preferred_dps_slot: "1",
      auto_servant_skills: true,
      max_turns: 40,
    };
  }

  if (kind === "multicore_3t") {
    return {
      file_name: "",
      name: "3T Multi-Core",
      mystic_code_id: 210,
      slots: [
        { svt_id: null, name: "Wave 2/3 DPS", face_url: null, support: false },
        { svt_id: null, name: "Wave 1 Clearer", face_url: null, support: false },
        { svt_id: null, name: "Friend Support", face_url: null, support: true },
        null,
        null,
        null,
      ],
      turns: [
        {
          steps: [
            { kind: "servant_skill", slot: 2, skill: 1, target: null },
            { kind: "servant_skill", slot: 3, skill: 1, target: null },
          ],
          np_slots: [2],
          enemy_target: null,
        },
        {
          steps: [
            { kind: "servant_skill", slot: 1, skill: 1, target: null },
            { kind: "servant_skill", slot: 3, skill: 2, target: 1 },
          ],
          np_slots: [1],
          enemy_target: null,
        },
        {
          steps: [
            { kind: "servant_skill", slot: 1, skill: 2, target: null },
            { kind: "servant_skill", slot: 3, skill: 3, target: 1 },
            { kind: "master_skill", skill: 1, target: null },
          ],
          np_slots: [1, 2],
          enemy_target: null,
        },
      ],
      card_strategy: "balanced",
      fill_priority: "chain",
      preferred_dps_slot: "1",
      auto_servant_skills: true,
      max_turns: 40,
    };
  }

  return {
    file_name: "",
    name: "Custom 3T Plan",
    mystic_code_id: 210,
    slots: [null, null, null, null, null, null],
    turns: [
      { steps: [], np_slots: [], enemy_target: null },
      { steps: [], np_slots: [], enemy_target: null },
      { steps: [], np_slots: [], enemy_target: null },
    ],
    card_strategy: "balanced",
    fill_priority: "chain",
    preferred_dps_slot: "auto",
    auto_servant_skills: true,
    max_turns: 40,
  };
}

function computeLiveFieldOrder(
  turns: FgoBattlePlan["turns"],
  throughTurnIdx: number
): number[] {
  const order = [0, 1, 2, 3, 4, 5];
  for (let ti = 0; ti <= throughTurnIdx && ti < turns.length; ti++) {
    for (const step of turns[ti].steps) {
      if (step.kind === "order_change") {
        const fIdx = Math.max(0, Math.min(2, step.front_slot - 1));
        const bIdx = 3 + Math.max(0, Math.min(2, step.back_slot - 1));
        const tmp = order[fIdx];
        order[fIdx] = order[bIdx];
        order[bIdx] = tmp;
      }
    }
  }
  return order;
}

type StageView =
  | { screen: "main" }
  | { screen: "master" }
  | { screen: "order_change"; frontSlot: number | null }
  | {
      screen: "target";
      source:
        | { kind: "servant"; slot: number; skill: number }
        | { kind: "master"; skill: number };
      npTypeChoice: number | null;
      skillChoice: number | null;
      choiceLabel: string | null;
    }
  | {
      screen: "special_choice";
      slot: number;
      skill: number;
      mode: SpecialSubMode;
      presetIdx: number;
    }
  | { screen: "attack" };

export function FgoBattlePlanEditor({
  activePlanFile,
  resourcePack,
  onActivatePlan,
  onPlansChanged,
}: {
  activePlanFile: string;
  resourcePack: string;
  onActivatePlan: (fileName: string) => void;
  onPlansChanged?: (plans: FgoBattlePlanSummary[]) => void;
}) {
  const [plans, setPlans] = useState<FgoBattlePlanSummary[]>([]);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [draft, setDraft] = useState<FgoBattlePlan>(() =>
    makeStarterPlan("arts_3t")
  );
  const [activeTurnIdx, setActiveTurnIdx] = useState(0);
  const [stage, setStage] = useState<StageView>({ screen: "main" });
  const [selectedChip, setSelectedChip] = useState<{
    turnIdx: number;
    stepIdx: number;
  } | null>(null);
  const [showCardRules, setShowCardRules] = useState(false);
  const [sixEnemyMode, setSixEnemyMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [dirty, setDirty] = useState(false);

  // Inline Servant portrait/name picker (initial slot index 0..5)
  const [pickingSlot, setPickingSlot] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<FgoServantIndexEntry[]>([]);
  const [searching, setSearching] = useState(false);

  const refreshPlans = useCallback(async () => {
    setLoadingPlans(true);
    try {
      const list = await listFgoBattlePlans();
      setPlans(list);
      onPlansChanged?.(list);
      return list;
    } catch {
      return [];
    } finally {
      setLoadingPlans(false);
    }
  }, [onPlansChanged]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const list = await refreshPlans();
      if (!alive) return;
      const target =
        list.find((p) => p.file_name === activePlanFile) ?? list[0] ?? null;
      if (target) {
        try {
          const loaded = await loadFgoBattlePlan(target.file_name);
          if (!alive) return;
          setDraft(loaded);
          setSixEnemyMode(planUsesSixEnemyTargets(loaded));
          setActiveTurnIdx(0);
          setStage({ screen: "main" });
          setSelectedChip(null);
          setDirty(false);
        } catch {
          // keep starter draft
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [activePlanFile, refreshPlans]);

  // Debounced Servant search when labeling a slot
  useEffect(() => {
    if (pickingSlot === null) return;
    let alive = true;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const region = resourcePack === "CN" ? "JP" : "NA";
        const res = await searchFgoServants(
          searchQuery.trim(),
          undefined,
          undefined,
          region
        );
        if (alive) setSearchResults(res.slice(0, 12));
      } catch {
        if (alive) setSearchResults([]);
      } finally {
        if (alive) setSearching(false);
      }
    }, 180);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [pickingSlot, searchQuery, resourcePack]);

  const mysticMeta = useMemo(
    () =>
      FGO_MYSTIC_CODES.find((m) => m.id === draft.mystic_code_id) ??
      FGO_MYSTIC_CODES[0],
    [draft.mystic_code_id]
  );

  const mysticOptions = useMemo(
    () =>
      FGO_MYSTIC_CODES.map((m) => ({
        value: String(m.id),
        label: m.label,
        sublabel: m.skills.join(" · "),
      })),
    []
  );

  const currentTurn = draft.turns[activeTurnIdx] ?? {
    steps: [],
    np_slots: [],
    enemy_target: null,
  };

  const liveOrder = useMemo(
    () => computeLiveFieldOrder(draft.turns, activeTurnIdx),
    [draft.turns, activeTurnIdx]
  );

  const slotAtPosition = (posIdx: number): FgoPlanSlot | null => {
    const initialIdx = liveOrder[posIdx] ?? posIdx;
    return draft.slots[initialIdx] ?? null;
  };

  const labelAtPosition = (posIdx: number): string => {
    const s = slotAtPosition(posIdx);
    if (s?.name?.trim()) return s.name.trim();
    return posIdx < 3 ? `Servant ${posIdx + 1}` : `Back ${posIdx - 2}`;
  };

  const updateDraft = (updater: (prev: FgoBattlePlan) => FgoBattlePlan) => {
    setDraft((prev) => updater(prev));
    setDirty(true);
  };

  const handleSelectPlan = async (fileName: string) => {
    try {
      const loaded = await loadFgoBattlePlan(fileName);
      setDraft(loaded);
      setSixEnemyMode(planUsesSixEnemyTargets(loaded));
      setActiveTurnIdx(0);
      setStage({ screen: "main" });
      setSelectedChip(null);
      setDirty(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleLoadStarter = (
    kind: "arts_3t" | "buster_plugsuit" | "multicore_3t" | "blank_3t"
  ) => {
    setDraft(makeStarterPlan(kind));
    setSixEnemyMode(false);
    setActiveTurnIdx(0);
    setStage({ screen: "main" });
    setSelectedChip(null);
    setDirty(true);
  };

  const appendStep = (step: FgoPlanStep) => {
    updateDraft((prev) => ({
      ...prev,
      turns: prev.turns.map((t, i) =>
        i === activeTurnIdx ? { ...t, steps: [...t.steps, step] } : t
      ),
    }));
    setStage({ screen: "main" });
  };

  const setTurnEnemyTarget = (enemyNum: number | null) => {
    updateDraft((prev) => ({
      ...prev,
      turns: prev.turns.map((t, i) =>
        i === activeTurnIdx
          ? { ...t, enemy_target: t.enemy_target === enemyNum ? null : enemyNum }
          : t
      ),
    }));
  };

  const handleDeleteSelected = () => {
    if (selectedChip) {
      updateDraft((prev) => ({
        ...prev,
        turns: prev.turns.map((t, i) =>
          i === selectedChip.turnIdx
            ? {
                ...t,
                steps: t.steps.filter((_, si) => si !== selectedChip.stepIdx),
              }
            : t
        ),
      }));
      setSelectedChip(null);
      return;
    }
    if (stage.screen !== "main") {
      setStage({ screen: "main" });
      return;
    }
    if (currentTurn.steps.length > 0) {
      updateDraft((prev) => ({
        ...prev,
        turns: prev.turns.map((t, i) =>
          i === activeTurnIdx ? { ...t, steps: t.steps.slice(0, -1) } : t
        ),
      }));
    } else if (currentTurn.np_slots.length > 0) {
      updateDraft((prev) => ({
        ...prev,
        turns: prev.turns.map((t, i) =>
          i === activeTurnIdx ? { ...t, np_slots: t.np_slots.slice(0, -1) } : t
        ),
      }));
    } else if (currentTurn.enemy_target) {
      setTurnEnemyTarget(null);
    }
  };

  const handleClearTurn = () => {
    updateDraft((prev) => ({
      ...prev,
      turns: prev.turns.map((t, i) =>
        i === activeTurnIdx ? { steps: [], np_slots: [], enemy_target: null } : t
      ),
    }));
    setSelectedChip(null);
    setStage({ screen: "main" });
  };

  const toggleNpSlot = (slotNum: number) => {
    updateDraft((prev) => ({
      ...prev,
      turns: prev.turns.map((t, i) => {
        if (i !== activeTurnIdx) return t;
        const exists = t.np_slots.includes(slotNum);
        const np_slots = exists
          ? t.np_slots.filter((n) => n !== slotNum)
          : [...t.np_slots, slotNum].slice(0, 3);
        return { ...t, np_slots };
      }),
    }));
  };

  const handleFinishTurnAndAdvance = () => {
    if (activeTurnIdx < draft.turns.length - 1) {
      setActiveTurnIdx(activeTurnIdx + 1);
      setStage({ screen: "main" });
    } else if (draft.turns.length < 10) {
      updateDraft((prev) => ({
        ...prev,
        turns: [...prev.turns, { steps: [], np_slots: [], enemy_target: null }],
      }));
      setActiveTurnIdx(draft.turns.length);
      setStage({ screen: "main" });
    } else {
      setStage({ screen: "main" });
    }
  };

  const removeTurn = (idx: number) => {
    if (draft.turns.length <= 1) return;
    updateDraft((prev) => ({
      ...prev,
      turns: prev.turns.filter((_, i) => i !== idx),
    }));
    setActiveTurnIdx((cur) => Math.max(0, Math.min(cur, draft.turns.length - 2)));
    setStage({ screen: "main" });
    setSelectedChip(null);
  };

  const setInitialSlot = (initialIdx: number, slot: FgoPlanSlot | null) => {
    updateDraft((prev) => {
      const slots = [...prev.slots];
      while (slots.length < 6) slots.push(null);
      slots[initialIdx] = slot;
      return { ...prev, slots };
    });
  };

  const handleSave = async (activate: boolean) => {
    const cleanName = draft.name.trim() || "Custom 3T Plan";
    const fileName = draft.file_name.trim() || slugifyFileName(cleanName);
    setSaving(true);
    try {
      const summary = await saveFgoBattlePlan({
        ...draft,
        name: cleanName,
        file_name: fileName,
      });
      setDraft((prev) => ({
        ...prev,
        name: summary.name,
        file_name: summary.file_name,
      }));
      setDirty(false);
      await refreshPlans();
      if (activate) {
        onActivatePlan(summary.file_name);
        toast.success(`Saved "${summary.name}" & synced to MaaFgo`);
      } else {
        toast.success(`Saved battle plan "${summary.name}"`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!draft.file_name) return;
    setDeleting(true);
    try {
      await deleteFgoBattlePlan(draft.file_name);
      if (activePlanFile === draft.file_name) {
        onActivatePlan("");
      }
      const list = await refreshPlans();
      if (list.length > 0) {
        const loaded = await loadFgoBattlePlan(list[0].file_name);
        setDraft(loaded);
        setSixEnemyMode(planUsesSixEnemyTargets(loaded));
      } else {
        setDraft(makeStarterPlan("arts_3t"));
        setSixEnemyMode(false);
      }
      setActiveTurnIdx(0);
      setStage({ screen: "main" });
      setSelectedChip(null);
      setDirty(false);
      toast.success("Deleted battle plan");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setDeleting(false);
    }
  };

  // Crisp FGA-style solid chip per command
  const renderStepChip = (step: FgoPlanStep) => {
    if (step.kind === "servant_skill") {
      const pal = SLOT_PALETTE[Math.max(0, Math.min(2, step.slot - 1))];
      const letter = pal.letters[Math.max(0, Math.min(2, step.skill - 1))];
      const targetStr = step.target ? String(step.target) : "";
      const choiceStr = step.np_type_choice
        ? step.np_type_choice === 1
          ? "(A)"
          : step.np_type_choice === 2
          ? "(B)"
          : "(Q)"
        : step.skill_choice
        ? `(${step.skill_choice})`
        : "";
      const enemyStr = step.enemy_target ? `·E${step.enemy_target}` : "";
      return {
        label: `${letter}${targetStr}${choiceStr}${enemyStr}`,
        bg: pal.fill,
        fg: pal.text,
        title: `${labelAtPosition(step.slot - 1)} Skill ${step.skill}${
          step.target ? ` → ${labelAtPosition(step.target - 1)}` : ""
        }${choiceStr ? ` ${choiceStr}` : ""}${
          step.enemy_target
            ? ` on ${formatEnemyTargetLabel(step.enemy_target, sixEnemyMode)}`
            : ""
        }`,
      };
    }
    if (step.kind === "master_skill") {
      const letter = MASTER_PALETTE.letters[Math.max(0, Math.min(2, step.skill - 1))];
      const targetStr = step.target ? String(step.target) : "";
      const enemyStr = step.enemy_target ? `·E${step.enemy_target}` : "";
      return {
        label: `${letter}${targetStr}${enemyStr}`,
        bg: MASTER_PALETTE.fill,
        fg: MASTER_PALETTE.text,
        title: `Master Skill ${step.skill} (${mysticMeta.skills[step.skill - 1]})${
          step.target ? ` → ${labelAtPosition(step.target - 1)}` : ""
        }${
          step.enemy_target
            ? ` on ${formatEnemyTargetLabel(step.enemy_target, sixEnemyMode)}`
            : ""
        }`,
      };
    }
    return {
      label: `x${step.front_slot}${step.back_slot}`,
      bg: SWAP_PALETTE.fill,
      fg: SWAP_PALETTE.text,
      title: `Order Change: Front ${step.front_slot} ↔ Back ${step.back_slot}`,
    };
  };

  const hasFrontRowTargetInPlan = useMemo(
    () => planUsesSixEnemyTargets(draft),
    [draft]
  );

  const renderEnemyTargetButton = (enemyNum: number) => {
    const selected = currentTurn.enemy_target === enemyNum;
    return (
      <button
        key={enemyNum}
        type="button"
        title={`${formatEnemyTargetLabel(enemyNum, sixEnemyMode)} — click to lock or clear`}
        onClick={() => setTurnEnemyTarget(enemyNum)}
        className={cn(
          "btn-press inline-flex items-center gap-2 rounded-full py-1 text-[12px] transition-colors",
          selected
            ? "px-2.5 -mx-1 font-medium text-[#f5f3ee]"
            : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        )}
        style={selected ? { backgroundColor: ENEMY_PALETTE.fill } : undefined}
      >
        <span
          className={cn(
            "flex h-3.5 w-3.5 items-center justify-center rounded-full border transition-colors",
            selected ? "border-[#f5f3ee]" : "border-[var(--text-subtle)]"
          )}
        >
          {selected && (
            <span className="h-1.5 w-1.5 rounded-full bg-[#f5f3ee]" />
          )}
        </span>
        <span>Enemy {enemyNum}</span>
      </button>
    );
  };

  const usedServantSkillSet = useMemo(() => {
    const set = new Set<string>();
    for (const s of currentTurn.steps) {
      if (s.kind === "servant_skill") set.add(`${s.slot}-${s.skill}`);
    }
    return set;
  }, [currentTurn.steps]);

  const usedMasterSkillSet = useMemo(() => {
    const set = new Set<number>();
    for (const t of draft.turns.slice(0, activeTurnIdx + 1)) {
      for (const s of t.steps) {
        if (s.kind === "master_skill") set.add(s.skill);
        if (s.kind === "order_change") set.add(3);
      }
    }
    return set;
  }, [draft.turns, activeTurnIdx]);

  const existingSaved = plans.some((p) => p.file_name === draft.file_name);
  const isCurrentlyActive = Boolean(
    draft.file_name && draft.file_name === activePlanFile
  );

  const strategySummary = useMemo(() => {
    const cs =
      FGO_CARD_STRATEGIES.find((c) => c.value === draft.card_strategy)?.label ??
      draft.card_strategy;
    const fp =
      FGO_FILL_PRIORITIES.find((f) => f.value === draft.fill_priority)?.label ??
      draft.fill_priority;
    return `${cs} · ${fp}`;
  }, [draft.card_strategy, draft.fill_priority]);

  return (
    <section className="surface-card rounded-xl border border-white/[0.07] overflow-hidden">
      {/* Header + Starter Presets */}
      <div className="surface-dot-grid relative flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] px-4 sm:px-5 py-3">
        <div className="relative z-10 flex items-center gap-2 min-w-0">
          <Swords
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 text-[var(--fgo-accent)]"
          />
          <h3 className="text-[13.5px] font-medium text-[var(--text-primary)]">
            Battle Skill Maker
          </h3>
          {isCurrentlyActive && (
            <span className="status-pill-subtle border-[var(--tone-success)]/25 bg-[var(--tone-success)]/12 text-[10.5px] text-[var(--tone-success)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-success)]" />
              <span>Active</span>
            </span>
          )}
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-1 text-[11px]">
          <span className="mr-1 text-[var(--text-subtle)]">Presets:</span>
          {(
            [
              { id: "arts_3t", label: "3T Arts" },
              { id: "buster_plugsuit", label: "3T Buster" },
              { id: "multicore_3t", label: "Multi-Core" },
              { id: "blank_3t", label: "Blank" },
            ] as const
          ).map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleLoadStarter(preset.id)}
              className="btn-press rounded-md px-2 py-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Saved Plans Strip (only shown when saved plans exist) */}
      {!loadingPlans && plans.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-4 sm:px-5 py-1.5">
          <span className="mr-1.5 text-[11px] text-[var(--text-subtle)]">
            Saved
          </span>
          {plans.map((p) => {
            const selected = p.file_name === draft.file_name;
            const active = p.file_name === activePlanFile;
            return (
              <button
                key={p.file_name}
                type="button"
                onClick={() => void handleSelectPlan(p.file_name)}
                className={cn(
                  "btn-press inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] transition-colors",
                  selected
                    ? "bg-[var(--seg-active-bg)] font-medium text-[var(--text-primary)]"
                    : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)]/60 hover:text-[var(--text-primary)]"
                )}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full bg-[var(--tone-success)]"
                  />
                )}
                <span>{p.name}</span>
                <span className="tabular-nums-ui text-[10px] text-[var(--text-subtle)]">
                  {p.turns}T
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Plan Name + Mystic Code Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-b border-[var(--border-hairline)] px-4 sm:px-5 py-3">
        <div className="space-y-1">
          <label className="block text-[11px] text-[var(--text-muted)]">
            Plan name
          </label>
          <input
            type="text"
            value={draft.name}
            placeholder="e.g. Morgan 3T Buster Loop"
            onChange={(e) =>
              updateDraft((prev) => ({ ...prev, name: e.target.value }))
            }
            className="h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12.5px] text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--border-strong)]"
          />
        </div>
        <div className="space-y-1">
          <label className="block text-[11px] text-[var(--text-muted)]">
            Mystic Code
          </label>
          <HalcyonSelect
            className="w-full"
            value={String(draft.mystic_code_id)}
            options={mysticOptions}
            onChange={(v) =>
              updateDraft((prev) => ({
                ...prev,
                mystic_code_id: Number(v) || 210,
              }))
            }
          />
        </div>
      </div>

      {/* ===========================================================
          OPEN BATTLE STAGE (FGA spatial clarity + Halcyon Cozy Dark)
      =========================================================== */}
      <div className="relative overflow-hidden bg-[var(--bg-canvas)]">
        <ChaldeaStageBackdrop />

        {/* TOP HUD: Enemy 1–3 (+ optional Front Row 4–6) (left) · Master Skills + Turn HUD (right) */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 pt-3.5 pb-2.5">
          {sixEnemyMode ? (
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-4">
                <span className="w-9 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
                  Back
                </span>
                {BACK_ROW_ENEMIES.map(renderEnemyTargetButton)}
                <button
                  type="button"
                  onClick={() => setSixEnemyMode(false)}
                  title="Hide Front Row enemies (Enemy 4–6)"
                  className="btn-press inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors"
                  style={{
                    borderColor: ENEMY_PALETTE.dot,
                    backgroundColor: "rgba(76, 138, 96, 0.16)",
                    color: ENEMY_PALETTE.dot,
                  }}
                >
                  <span>6-Enemy</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <span className="w-9 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-subtle)]">
                  Front
                </span>
                {FRONT_ROW_ENEMIES.map(renderEnemyTargetButton)}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-4">
              {BACK_ROW_ENEMIES.map(renderEnemyTargetButton)}
              <button
                type="button"
                onClick={() => setSixEnemyMode(true)}
                title="Show Front Row enemies (Enemy 4–6) for 6-enemy quests"
                className="btn-press inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/60 px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--border-subtle)] hover:text-[var(--text-primary)]"
              >
                <span>6-Enemy</span>
                {hasFrontRowTargetInPlan && (
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: ENEMY_PALETTE.dot }}
                  />
                )}
              </button>
            </div>
          )}

          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={() =>
                setStage(
                  stage.screen === "master"
                    ? { screen: "main" }
                    : { screen: "master" }
                )
              }
              className="btn-press inline-flex h-8 items-center rounded-full px-4 text-[12px] font-semibold transition-all hover:brightness-110"
              style={{
                backgroundColor:
                  stage.screen === "master" || stage.screen === "order_change"
                    ? MASTER_PALETTE.fillHover
                    : MASTER_PALETTE.fill,
                color: MASTER_PALETTE.text,
                boxShadow: KEYCAP_SHADOW,
              }}
            >
              Master Skills
            </button>

            <div className="tabular-nums-ui text-right leading-tight">
              <div className="font-[var(--font-display)] text-[13px] font-semibold tracking-tight text-[var(--text-primary)]">
                Turn {activeTurnIdx + 1} / {draft.turns.length}
              </div>
              <div className="text-[10.5px] text-[var(--text-subtle)]">
                {currentTurn.enemy_target
                  ? formatEnemyTargetStatus(
                      currentTurn.enemy_target,
                      sixEnemyMode
                    )
                  : "Auto target"}
              </div>
            </div>
          </div>
        </div>

        {/* FULL-BLEED COMMAND TIMELINE RIBBON (flat solid FGA chips, zero nested boxes) */}
        <div className="relative z-10 border-y border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/80 backdrop-blur-[2px] px-4 sm:px-5 py-2.5 space-y-2">
          <div className="flex flex-wrap items-center gap-x-1 gap-y-1.5">
            {draft.turns.map((turn, tIdx) => {
              const isCurrent = tIdx === activeTurnIdx;
              return (
                <div
                  key={tIdx}
                  className={cn(
                    "inline-flex flex-wrap items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors",
                    isCurrent ? "bg-white/[0.045]" : "opacity-80 hover:opacity-100"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTurnIdx(tIdx);
                      setStage({ screen: "main" });
                      setSelectedChip(null);
                    }}
                    className={cn(
                      "rounded px-1.5 py-[3px] font-mono-tech text-[10.5px] font-bold transition-colors",
                      isCurrent
                        ? "bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    T{tIdx + 1}
                  </button>

                  {turn.enemy_target && (
                    <button
                      type="button"
                      title={`Lock ${formatEnemyTargetLabel(
                        turn.enemy_target,
                        sixEnemyMode
                      )} (click to clear)`}
                      onClick={() => {
                        setActiveTurnIdx(tIdx);
                        updateDraft((prev) => ({
                          ...prev,
                          turns: prev.turns.map((tr, i) =>
                            i === tIdx ? { ...tr, enemy_target: null } : tr
                          ),
                        }));
                      }}
                      className="rounded-[5px] px-1.5 py-[3px] font-mono-tech text-[11px] font-bold leading-none transition-transform hover:brightness-110"
                      style={{
                        backgroundColor: ENEMY_PALETTE.fill,
                        color: ENEMY_PALETTE.text,
                      }}
                    >
                      t{turn.enemy_target}
                    </button>
                  )}

                  {turn.steps.map((step, sIdx) => {
                    const chip = renderStepChip(step);
                    const isSel =
                      selectedChip?.turnIdx === tIdx &&
                      selectedChip?.stepIdx === sIdx;
                    return (
                      <button
                        key={`${tIdx}-${sIdx}`}
                        type="button"
                        title={chip.title}
                        onClick={() => {
                          setActiveTurnIdx(tIdx);
                          setSelectedChip(
                            isSel ? null : { turnIdx: tIdx, stepIdx: sIdx }
                          );
                        }}
                        className={cn(
                          "rounded-[5px] px-1.5 py-[3px] font-mono-tech text-[11px] font-bold leading-none transition-all hover:brightness-110",
                          isSel &&
                            "ring-2 ring-[var(--text-primary)] ring-offset-1 ring-offset-[var(--bg-canvas)]"
                        )}
                        style={{
                          backgroundColor: chip.bg,
                          color: chip.fg,
                        }}
                      >
                        {chip.label}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    title="Edit Noble Phantasms for this turn"
                    onClick={() => {
                      setActiveTurnIdx(tIdx);
                      setStage({ screen: "attack" });
                      setSelectedChip(null);
                    }}
                    className="rounded-[5px] bg-[#2e2b35] px-1.5 py-[3px] font-mono-tech text-[11px] font-semibold leading-none text-[#d7d1c7] transition-colors hover:bg-[#3a3642]"
                  >
                    {turn.np_slots.length > 0
                      ? `NP ${turn.np_slots.join("")}`
                      : "Auto"}
                  </button>

                  {draft.turns.length > 1 && isCurrent && (
                    <button
                      type="button"
                      title={`Remove Turn ${tIdx + 1}`}
                      onClick={() => removeTurn(tIdx)}
                      className="ml-0.5 rounded p-0.5 text-[var(--text-subtle)] hover:text-[var(--danger-text)]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}

            {draft.turns.length < 10 && (
              <button
                type="button"
                onClick={() => {
                  updateDraft((prev) => ({
                    ...prev,
                    turns: [
                      ...prev.turns,
                      { steps: [], np_slots: [], enemy_target: null },
                    ],
                  }));
                  setActiveTurnIdx(draft.turns.length);
                  setStage({ screen: "main" });
                }}
                className="btn-press inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] text-[var(--text-subtle)] transition-colors hover:bg-white/[0.05] hover:text-[var(--text-primary)]"
              >
                <Plus className="h-3 w-3" />
                <span>T{draft.turns.length + 1}</span>
              </button>
            )}
          </div>

          {/* Quiet utility bar: Undo / Delete · Clear Turn · Selected readout | Backline bench */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleDeleteSelected}
                disabled={
                  !selectedChip &&
                  stage.screen === "main" &&
                  currentTurn.steps.length === 0 &&
                  currentTurn.np_slots.length === 0 &&
                  !currentTurn.enemy_target
                }
                className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] disabled:opacity-30"
              >
                <Trash2 className="h-3 w-3" />
                <span>{selectedChip ? "Delete selected" : "Undo"}</span>
              </button>

              <button
                type="button"
                onClick={handleClearTurn}
                disabled={
                  currentTurn.steps.length === 0 &&
                  currentTurn.np_slots.length === 0 &&
                  !currentTurn.enemy_target
                }
                className="text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] disabled:opacity-30"
              >
                Clear Turn {activeTurnIdx + 1}
              </button>

              {selectedChip &&
                draft.turns[selectedChip.turnIdx]?.steps[selectedChip.stepIdx] && (
                  <span className="text-[var(--text-primary)]">
                    ·{" "}
                    {
                      renderStepChip(
                        draft.turns[selectedChip.turnIdx].steps[
                          selectedChip.stepIdx
                        ]
                      ).title
                    }
                  </span>
                )}
            </div>

            {/* Minimal Bench Links (no pill soup) */}
            <div className="flex items-center gap-2.5 text-[var(--text-subtle)]">
              <span>Bench</span>
              {[3, 4, 5].map((posIdx) => {
                const initialIdx = liveOrder[posIdx] ?? posIdx;
                const sl = draft.slots[initialIdx] ?? null;
                return (
                  <button
                    key={posIdx}
                    type="button"
                    title="Click to assign backline Servant"
                    onClick={() => {
                      setPickingSlot(
                        pickingSlot === initialIdx ? null : initialIdx
                      );
                      setSearchQuery("");
                    }}
                    className="inline-flex items-center gap-1 text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
                  >
                    {sl?.face_url && (
                      <img
                        src={sl.face_url}
                        alt={sl.name}
                        className="h-3.5 w-3.5 rounded-sm object-cover"
                      />
                    )}
                    <span className="max-w-[78px] truncate">
                      {sl?.name || `Back ${posIdx - 2}`}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* INLINE SERVANT LABEL SEARCH (only when user clicks a Servant name) */}
        {pickingSlot !== null && (
          <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 sm:px-5 py-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[var(--text-primary)]">
                Assign{" "}
                {pickingSlot < 3
                  ? `Servant ${pickingSlot + 1}`
                  : `Back ${pickingSlot - 2}`}
              </span>
              <div className="flex items-center gap-3 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    const cur = draft.slots[pickingSlot];
                    const nextSupport = !cur?.support;
                    setInitialSlot(pickingSlot, {
                      ...cur,
                      svt_id: cur?.svt_id ?? null,
                      name:
                        cur?.name ||
                        (pickingSlot < 3
                          ? `Servant ${pickingSlot + 1}`
                          : `Back ${pickingSlot - 2}`),
                      face_url: cur?.face_url ?? null,
                      support: nextSupport,
                      support_class_filter: nextSupport
                        ? cur?.support_class_filter ?? "def"
                        : null,
                    });
                  }}
                  className={cn(
                    "font-medium transition-colors",
                    draft.slots[pickingSlot]?.support
                      ? "text-[#d6b46a]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  )}
                >
                  {draft.slots[pickingSlot]?.support
                    ? "Friend Support ✓"
                    : "Mark as Support"}
                </button>
                {draft.slots[pickingSlot]?.support && (
                  <div
                    className="inline-flex items-center rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5 text-[10px]"
                    title="Which Support list tab MaaFgo searches for this Friend Support. External BBC mode does not support the ALL tab (Native Auto-Battle only)."
                  >
                    <button
                      type="button"
                      onClick={() => {
                        const cur = draft.slots[pickingSlot];
                        if (!cur) return;
                        setInitialSlot(pickingSlot, {
                          ...cur,
                          support_class_filter: "def",
                        });
                      }}
                      className={cn(
                        "rounded px-1.5 py-0.5 font-medium transition-colors",
                        (draft.slots[pickingSlot]?.support_class_filter ?? "def") !== "all"
                          ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                          : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      )}
                    >
                      Default Tab
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const cur = draft.slots[pickingSlot];
                        if (!cur) return;
                        setInitialSlot(pickingSlot, {
                          ...cur,
                          support_class_filter: "all",
                        });
                      }}
                      className={cn(
                        "rounded px-1.5 py-0.5 font-medium transition-colors",
                        draft.slots[pickingSlot]?.support_class_filter === "all"
                          ? "bg-[#d6b46a]/20 text-[#d6b46a]"
                          : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      )}
                    >
                      ALL Tab
                    </button>
                  </div>
                )}
                {draft.slots[pickingSlot] && (
                  <button
                    type="button"
                    onClick={() => {
                      setInitialSlot(pickingSlot, null);
                      setPickingSlot(null);
                    }}
                    className="text-[var(--text-muted)] hover:text-[var(--danger-text)]"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPickingSlot(null)}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {draft.slots[pickingSlot]?.support &&
              draft.slots[pickingSlot]?.support_class_filter === "all" && (
                <p className="text-[10.5px] text-[var(--text-subtle)]">
                  ALL Tab searches only the ALL support tab (MaaFgo Native Auto-Battle only; external BBC mode rejects ALL tab).
                </p>
              )}

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-subtle)]" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Servant by English name (e.g. Castoria, Morgan, Kukulkan, Space Ishtar)…"
                className="h-8 w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-8 pr-3 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-36 overflow-y-auto">
              {searching ? (
                <div className="col-span-full py-2 text-[11px] text-[var(--text-subtle)]">
                  Searching Servant index…
                </div>
              ) : searchResults.length > 0 ? (
                searchResults.map((sv) => (
                  <button
                    key={sv.id}
                    type="button"
                    onClick={() => {
                      const prev = draft.slots[pickingSlot];
                      const sameServant = prev?.svt_id === sv.id;
                      setInitialSlot(pickingSlot, {
                        ...(sameServant ? prev : undefined),
                        svt_id: sv.id,
                        name: sv.name,
                        face_url: sv.face_url || null,
                        support: Boolean(prev?.support),
                        support_class_filter: prev?.support
                          ? prev.support_class_filter ?? "def"
                          : null,
                      });
                      setPickingSlot(null);
                    }}
                    className="btn-press flex items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-[var(--bg-hover)]"
                  >
                    {sv.face_url && (
                      <img
                        src={sv.face_url}
                        alt={sv.name}
                        className="h-6 w-6 shrink-0 rounded object-cover bg-[#131215]"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-[11px] font-medium text-[var(--text-primary)]">
                        {sv.name}
                      </div>
                      <div className="text-[9.5px] text-[var(--text-subtle)]">
                        {sv.rarity}★ · {sv.class_name}
                      </div>
                    </div>
                  </button>
                ))
              ) : (
                <div className="col-span-full py-2 text-[11px] text-[var(--text-subtle)]">
                  Type a Servant name to label this slot, or leave generic.
                </div>
              )}
            </div>
          </div>
        )}

        {/* ===========================================================
            MAIN STAGE AREA (Open, unboxed, grounded — 5 FGA screens)
        =========================================================== */}
        <div className="relative z-10 px-4 sm:px-6 py-6 min-h-[208px] flex flex-col justify-center">
          {/* SCREEN 1: MAIN BATTLE FLOOR (No card wrappers around Servants!) */}
          {stage.screen === "main" && (
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pt-3">
              {/* 3 Open Frontline Servant Columns */}
              <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-6">
                {[0, 1, 2].map((posIdx) => {
                  const slotNum = posIdx + 1;
                  const initialIdx = liveOrder[posIdx] ?? posIdx;
                  const sl = draft.slots[initialIdx] ?? null;
                  const pal = SLOT_PALETTE[posIdx];
                  const swappedIn = initialIdx >= 3;

                  return (
                    <div key={posIdx} className="space-y-2.5">
                      {/* 3 Crisp Solid Tactile Skill Keycaps (a b c / d e f / g h i) */}
                      <div className="grid grid-cols-3 gap-2">
                        {[1, 2, 3].map((sk) => {
                          const letter = pal.letters[sk - 1];
                          const used = usedServantSkillSet.has(`${slotNum}-${sk}`);
                          return (
                            <button
                              key={sk}
                              type="button"
                              title={`${labelAtPosition(posIdx)} · Skill ${sk}${
                                used ? " (already queued this turn)" : ""
                              }`}
                              onClick={() => {
                                const detected = detectSpecialModeForServant(
                                  sl?.svt_id,
                                  sk
                                );
                                if (detected) {
                                  setStage({
                                    screen: "special_choice",
                                    slot: slotNum,
                                    skill: sk,
                                    mode: detected.mode,
                                    presetIdx: detected.presetIdx,
                                  });
                                } else {
                                  setStage({
                                    screen: "target",
                                    source: {
                                      kind: "servant",
                                      slot: slotNum,
                                      skill: sk,
                                    },
                                    npTypeChoice: null,
                                    skillChoice: null,
                                    choiceLabel: null,
                                  });
                                }
                              }}
                              className={cn(
                                "btn-press relative flex h-12 flex-col items-center justify-center rounded-xl transition-all hover:brightness-110",
                                used && "opacity-70"
                              )}
                              style={{
                                backgroundColor: pal.fill,
                                color: pal.text,
                                boxShadow: KEYCAP_SHADOW,
                              }}
                            >
                              {used && (
                                <span
                                  aria-hidden="true"
                                  className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#faf6f0]/85"
                                />
                              )}
                              <span className="font-mono-tech text-[15px] font-bold leading-none">
                                {letter}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {/* Clean Servant Dossier Label directly beneath the 3 skills */}
                      <button
                        type="button"
                        onClick={() => {
                          setPickingSlot(
                            pickingSlot === initialIdx ? null : initialIdx
                          );
                          setSearchQuery("");
                        }}
                        title="Click to assign Servant portrait & name"
                        className="group flex w-full items-center justify-center gap-1.5 border-t border-[var(--border-hairline)] pt-2 text-center transition-colors hover:text-[var(--text-primary)]"
                      >
                        <span
                          className="font-mono-tech text-[10px] font-semibold opacity-80"
                          style={{ color: pal.dot }}
                        >
                          0{slotNum}
                        </span>
                        {sl?.face_url && (
                          <img
                            src={sl.face_url}
                            alt={sl.name}
                            className="h-4 w-4 rounded object-cover bg-[#131215]"
                          />
                        )}
                        <span className="truncate text-[12px] font-medium text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]">
                          {labelAtPosition(posIdx)}
                        </span>
                        {sl?.support && (
                          <span className="text-[10px] font-medium text-[#d6b46a]">
                            {sl.support_class_filter === "all" ? "Sup · ALL" : "Sup"}
                          </span>
                        )}
                        {swappedIn && (
                          <span className="text-[10px] font-medium text-[#a696d6]">
                            Swap
                          </span>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Grounded Bottom-Right Solid Round Chaldea ATTACK Trigger */}
              <div className="flex justify-end lg:pl-2">
                <button
                  type="button"
                  onClick={() => setStage({ screen: "attack" })}
                  className="btn-press flex h-12 lg:h-[84px] w-full lg:w-[84px] flex-row lg:flex-col items-center justify-center gap-1.5 lg:gap-0.5 rounded-xl lg:rounded-full lg:ring-1 lg:ring-[#86a0d4]/30 lg:ring-offset-[5px] lg:ring-offset-[var(--bg-canvas)] transition-all hover:brightness-110"
                  style={{
                    backgroundColor: ATTACK_PALETTE.fill,
                    color: ATTACK_PALETTE.text,
                    boxShadow:
                      "inset 0 1px 0 rgba(255, 248, 235, 0.24), 0 8px 22px rgba(0, 0, 0, 0.38)",
                  }}
                >
                  <span className="font-[var(--font-display)] text-[14px] font-bold tracking-tight">
                    Attack
                  </span>
                  <span className="font-mono-tech text-[10px] opacity-85">
                    {currentTurn.np_slots.length > 0
                      ? `NP ${currentTurn.np_slots.join("→")}`
                      : "Pick NPs"}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* SCREEN 2: FGA "CHOOSE TARGET" SCREEN */}
          {stage.screen === "target" && (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[13px] font-medium text-[var(--text-primary)]">
                  Choose target ·{" "}
                  <span className="text-[var(--text-secondary)]">
                    {stage.source.kind === "servant"
                      ? `${labelAtPosition(stage.source.slot - 1)} Skill ${stage.source.skill}`
                      : `Master Skill ${stage.source.skill} (${mysticMeta.skills[stage.source.skill - 1]})`}
                  </span>
                  {stage.choiceLabel && (
                    <span className="ml-2 rounded-full bg-[#d6b46a]/18 px-2 py-0.5 text-[11px] font-medium text-[#d6b46a]">
                      {stage.choiceLabel}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setStage({ screen: "main" })}
                  className="text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  Cancel
                </button>
              </div>

              {/* 3 Solid Color-Coded Servant Target Pills */}
              <div className="grid grid-cols-3 gap-4 max-w-[520px] mx-auto">
                {[1, 2, 3].map((targetSlot) => {
                  const pal = SLOT_PALETTE[targetSlot - 1];
                  const sl = slotAtPosition(targetSlot - 1);
                  return (
                    <button
                      key={targetSlot}
                      type="button"
                      onClick={() => {
                        if (stage.source.kind === "servant") {
                          appendStep({
                            kind: "servant_skill",
                            slot: stage.source.slot,
                            skill: stage.source.skill,
                            target: targetSlot,
                            enemy_target: currentTurn.enemy_target ?? null,
                            np_type_choice: stage.npTypeChoice,
                            skill_choice: stage.skillChoice,
                          });
                        } else {
                          appendStep({
                            kind: "master_skill",
                            skill: stage.source.skill,
                            target: targetSlot,
                            enemy_target: currentTurn.enemy_target ?? null,
                          });
                        }
                      }}
                      className="btn-press flex flex-col items-center justify-center gap-1 rounded-full px-4 py-3.5 text-center transition-all hover:brightness-110"
                      style={{
                        backgroundColor: pal.fill,
                        color: pal.text,
                        boxShadow: KEYCAP_SHADOW,
                      }}
                    >
                      {sl?.face_url && (
                        <img
                          src={sl.face_url}
                          alt={sl.name}
                          className="h-7 w-7 rounded-full object-cover ring-1 ring-white/25"
                        />
                      )}
                      <span className="text-[12.5px] font-semibold truncate max-w-full">
                        {labelAtPosition(targetSlot - 1)}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Centered "No Target" Pill */}
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => {
                    if (stage.source.kind === "servant") {
                      appendStep({
                        kind: "servant_skill",
                        slot: stage.source.slot,
                        skill: stage.source.skill,
                        target: null,
                        enemy_target: currentTurn.enemy_target ?? null,
                        np_type_choice: stage.npTypeChoice,
                        skill_choice: stage.skillChoice,
                      });
                    } else {
                      appendStep({
                        kind: "master_skill",
                        skill: stage.source.skill,
                        target: null,
                        enemy_target: currentTurn.enemy_target ?? null,
                      });
                    }
                  }}
                  className="btn-press rounded-full bg-[var(--btn-primary-bg)] px-6 py-2 text-[12px] font-semibold text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)]"
                >
                  No Target
                </button>
              </div>

              {/* Bottom Special Choice Skills Bar */}
              {stage.source.kind === "servant" && !stage.choiceLabel && (
                <div className="flex flex-wrap items-center justify-center gap-2 border-t border-[var(--border-hairline)] pt-3 text-[11px]">
                  <span className="text-[var(--text-subtle)] mr-1">
                    Special choice skill:
                  </span>
                  {(
                    [
                      { mode: "np2", label: "NP Type (2)" },
                      { mode: "np3", label: "NP Type (3)" },
                      { mode: "choices2", label: "Choices (2)" },
                      { mode: "choices3", label: "Choices (3)" },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.mode}
                      type="button"
                      onClick={() =>
                        setStage({
                          screen: "special_choice",
                          slot:
                            stage.source.kind === "servant"
                              ? stage.source.slot
                              : 1,
                          skill: stage.source.skill,
                          mode: item.mode,
                          presetIdx: 0,
                        })
                      }
                      className="btn-press rounded-full bg-[var(--bg-elevated)] px-3 py-1 font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--seg-active-bg)] hover:text-[var(--text-primary)]"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SCREEN 3: FGA SPECIAL SKILL SUB-CHOICE SCREEN */}
          {stage.screen === "special_choice" &&
            (() => {
              const presets = SPECIAL_PRESETS[stage.mode];
              const activePreset = presets[stage.presetIdx] ?? presets[0];
              const titleMap: Record<SpecialSubMode, string> = {
                np2: "NP Type (2)",
                np3: "NP Type (3)",
                choices2: "Choices (2)",
                choices3: "Choices (3)",
              };
              return (
                <div className="space-y-5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[13px] font-medium text-[var(--text-primary)]">
                      {titleMap[stage.mode]} ·{" "}
                      <span className="text-[var(--text-secondary)]">
                        {labelAtPosition(stage.slot - 1)} Skill {stage.skill}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setStage({
                          screen: "target",
                          source: {
                            kind: "servant",
                            slot: stage.slot,
                            skill: stage.skill,
                          },
                          npTypeChoice: null,
                          skillChoice: null,
                          choiceLabel: null,
                        })
                      }
                      className="text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      ← Back
                    </button>
                  </div>

                  {/* 2 or 3 Solid Color-Coded Option Pills */}
                  <div
                    className={cn(
                      "grid gap-4 max-w-[520px] mx-auto",
                      activePreset.labels.length === 2
                        ? "grid-cols-2"
                        : "grid-cols-3"
                    )}
                  >
                    {activePreset.labels.map((optLabel, idx) => {
                      const col = OPTION_FILLS[idx % OPTION_FILLS.length];
                      const val = activePreset.values[idx];
                      return (
                        <button
                          key={optLabel}
                          type="button"
                          onClick={() => {
                            const npChoice =
                              activePreset.field === "np_type" ? val : null;
                            const skChoice =
                              activePreset.field === "skill_choice"
                                ? val
                                : null;
                            if (activePreset.alsoNeedsTarget) {
                              setStage({
                                screen: "target",
                                source: {
                                  kind: "servant",
                                  slot: stage.slot,
                                  skill: stage.skill,
                                },
                                npTypeChoice: npChoice,
                                skillChoice: skChoice,
                                choiceLabel: optLabel,
                              });
                            } else {
                              appendStep({
                                kind: "servant_skill",
                                slot: stage.slot,
                                skill: stage.skill,
                                target: null,
                                enemy_target: currentTurn.enemy_target ?? null,
                                np_type_choice: npChoice,
                                skill_choice: skChoice,
                              });
                            }
                          }}
                          className="btn-press flex flex-col items-center justify-center rounded-full px-4 py-4 text-center transition-all hover:brightness-110"
                          style={{
                            backgroundColor: col.fill,
                            color: col.text,
                            boxShadow: KEYCAP_SHADOW,
                          }}
                        >
                          <span className="text-[13px] font-semibold">
                            {optLabel}
                          </span>
                          <span className="mt-0.5 text-[10px] opacity-80">
                            Option {idx + 1}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Servant Label Preset Switcher */}
                  <div className="flex flex-wrap items-center justify-center gap-1.5 border-t border-[var(--border-hairline)] pt-3 text-[11px]">
                    <span className="text-[var(--text-subtle)] mr-1">
                      Labels for:
                    </span>
                    {presets.map((p, idx) => (
                      <button
                        key={p.servant}
                        type="button"
                        onClick={() => setStage({ ...stage, presetIdx: idx })}
                        className={cn(
                          "btn-press rounded-full px-3 py-1 font-medium transition-colors",
                          idx === stage.presetIdx
                            ? "bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]"
                            : "bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--seg-active-bg)] hover:text-[var(--text-primary)]"
                        )}
                      >
                        {p.servant}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}

          {/* SCREEN 4: MASTER SKILLS */}
          {stage.screen === "master" && (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[13px] font-medium text-[var(--text-primary)]">
                  Master Skills ·{" "}
                  <span className="text-[var(--text-secondary)]">
                    {mysticMeta.label}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setStage({ screen: "main" })}
                  className="text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  ← Back
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-[600px] mx-auto w-full">
                {[1, 2, 3].map((sk) => {
                  const isSwap = sk === 3 && mysticMeta.plugsuit;
                  const used = usedMasterSkillSet.has(sk);
                  const letter = MASTER_PALETTE.letters[sk - 1];
                  return (
                    <button
                      key={sk}
                      type="button"
                      onClick={() => {
                        if (isSwap) {
                          setStage({ screen: "order_change", frontSlot: null });
                        } else {
                          setStage({
                            screen: "target",
                            source: { kind: "master", skill: sk },
                            npTypeChoice: null,
                            skillChoice: null,
                            choiceLabel: null,
                          });
                        }
                      }}
                      className={cn(
                        "btn-press flex flex-col items-center justify-center gap-1 rounded-xl px-4 py-4 text-center transition-all hover:brightness-110",
                        used && !isSwap && "opacity-70"
                      )}
                      style={{
                        backgroundColor: isSwap
                          ? SWAP_PALETTE.fill
                          : MASTER_PALETTE.fill,
                        color: isSwap
                          ? SWAP_PALETTE.text
                          : MASTER_PALETTE.text,
                        boxShadow: KEYCAP_SHADOW,
                      }}
                    >
                      <span className="inline-flex items-center gap-1.5 font-mono-tech text-[13.5px] font-bold">
                        {isSwap && <Repeat className="h-3.5 w-3.5" />}
                        <span>
                          {isSwap ? "Order Change" : `Skill ${sk} (${letter})`}
                        </span>
                      </span>
                      <span className="text-[11px] opacity-85">
                        {mysticMeta.skills[sk - 1]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* SCREEN 4B: ORDER CHANGE */}
          {stage.screen === "order_change" && (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)]">
                  <Repeat className="h-3.5 w-3.5 text-[#a696d6]" />
                  <span>
                    {stage.frontSlot === null
                      ? "Order Change — Pick Frontline Servant to swap out"
                      : `Order Change — Pick Backline Servant to bring in for ${labelAtPosition(
                          stage.frontSlot - 1
                        )}`}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setStage({ screen: "main" })}
                  className="text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  Cancel
                </button>
              </div>

              <div className="grid grid-cols-3 gap-3 max-w-[560px] mx-auto w-full">
                {stage.frontSlot === null
                  ? [1, 2, 3].map((f) => {
                      const sl = slotAtPosition(f - 1);
                      const pal = SLOT_PALETTE[f - 1];
                      return (
                        <button
                          key={f}
                          type="button"
                          onClick={() =>
                            setStage({ screen: "order_change", frontSlot: f })
                          }
                          className="btn-press flex items-center justify-center gap-2 rounded-xl px-3 py-3.5 text-center transition-all hover:brightness-110"
                          style={{
                            backgroundColor: pal.fill,
                            color: pal.text,
                            boxShadow: KEYCAP_SHADOW,
                          }}
                        >
                          {sl?.face_url && (
                            <img
                              src={sl.face_url}
                              alt={sl.name}
                              className="h-7 w-7 rounded-md object-cover"
                            />
                          )}
                          <div className="min-w-0 text-left">
                            <div className="text-[10px] opacity-80">
                              Front {f}
                            </div>
                            <div className="truncate text-[12px] font-semibold">
                              {labelAtPosition(f - 1)}
                            </div>
                          </div>
                        </button>
                      );
                    })
                  : [1, 2, 3].map((b) => {
                      const sl = slotAtPosition(2 + b);
                      return (
                        <button
                          key={b}
                          type="button"
                          onClick={() =>
                            appendStep({
                              kind: "order_change",
                              front_slot: stage.frontSlot!,
                              back_slot: b,
                            })
                          }
                          className="btn-press flex items-center justify-center gap-2 rounded-xl px-3 py-3.5 text-center transition-all hover:brightness-110"
                          style={{
                            backgroundColor: SWAP_PALETTE.fill,
                            color: SWAP_PALETTE.text,
                            boxShadow: KEYCAP_SHADOW,
                          }}
                        >
                          {sl?.face_url && (
                            <img
                              src={sl.face_url}
                              alt={sl.name}
                              className="h-7 w-7 rounded-md object-cover"
                            />
                          )}
                          <div className="min-w-0 text-left">
                            <div className="text-[10px] opacity-80">
                              Back {b}
                            </div>
                            <div className="truncate text-[12px] font-semibold">
                              {labelAtPosition(2 + b)}
                            </div>
                          </div>
                        </button>
                      );
                    })}
              </div>
            </div>
          )}

          {/* SCREEN 5: ATTACK / NOBLE PHANTASMS */}
          {stage.screen === "attack" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[13px] font-medium text-[var(--text-primary)]">
                  Turn {activeTurnIdx + 1} Attack ·{" "}
                  <span className="text-[var(--text-muted)] font-normal">
                    Tap Noble Phantasms in firing order
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setStage({ screen: "main" })}
                  className="text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  ← Back to skills
                </button>
              </div>

              <div className="grid grid-cols-3 gap-4 max-w-[540px] mx-auto w-full">
                {[0, 1, 2].map((posIdx) => {
                  const slotNum = posIdx + 1;
                  const sl = slotAtPosition(posIdx);
                  const pal = SLOT_PALETTE[posIdx];
                  const orderIdx = currentTurn.np_slots.indexOf(slotNum);
                  const selected = orderIdx !== -1;

                  return (
                    <button
                      key={posIdx}
                      type="button"
                      onClick={() => toggleNpSlot(slotNum)}
                      className={cn(
                        "btn-press relative flex flex-col items-center justify-center gap-1.5 rounded-xl px-3 py-4 text-center transition-all hover:brightness-110",
                        !selected && "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                      )}
                      style={
                        selected
                          ? {
                              backgroundColor: pal.fill,
                              color: pal.text,
                              boxShadow: KEYCAP_SHADOW,
                            }
                          : undefined
                      }
                    >
                      {selected && (
                        <span className="tabular-nums-ui absolute right-2 top-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#131215]/75 text-[10.5px] font-bold text-[#faf6f0]">
                          {orderIdx + 1}
                        </span>
                      )}
                      {sl?.face_url ? (
                        <img
                          src={sl.face_url}
                          alt={sl.name}
                          className="h-10 w-10 rounded-lg object-cover bg-[#131215]"
                        />
                      ) : (
                        <span className="font-mono-tech text-[14px] font-bold">
                          NP {slotNum}
                        </span>
                      )}
                      <span className="truncate text-[12px] font-semibold max-w-full">
                        {labelAtPosition(posIdx)}
                      </span>
                      <span className="text-[10.5px] opacity-80">
                        {selected ? `Fires #${orderIdx + 1}` : "Tap to fire"}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                  <span>Chain:</span>
                  {[0, 1, 2].map((ci) => {
                    const npSlot = currentTurn.np_slots[ci];
                    const pal = npSlot ? SLOT_PALETTE[npSlot - 1] : null;
                    return (
                      <span
                        key={ci}
                        className="rounded px-2 py-0.5 font-medium"
                        style={
                          pal
                            ? { backgroundColor: pal.fill, color: pal.text }
                            : {
                                backgroundColor: "var(--bg-elevated)",
                                color: "var(--text-muted)",
                              }
                        }
                      >
                        {ci + 1}.{" "}
                        {npSlot
                          ? `${labelAtPosition(npSlot - 1)} NP`
                          : "Auto card"}
                      </span>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={handleFinishTurnAndAdvance}
                  className="btn-press inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
                >
                  <span>
                    {activeTurnIdx < draft.turns.length - 1
                      ? `Next → Turn ${activeTurnIdx + 2}`
                      : `Add Turn ${draft.turns.length + 1}`}
                  </span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Collapsible Face-Card Fallback Rules (keeps main editor clean & uses Halcyon Switch) */}
      <div className="border-t border-[var(--border-hairline)]">
        <button
          type="button"
          onClick={() => setShowCardRules((v) => !v)}
          className="flex w-full items-center justify-between gap-3 px-4 sm:px-5 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)]/40"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[12px] font-medium text-[var(--text-secondary)]">
              Face-card fallback rules
            </span>
            <span className="truncate text-[11px] text-[var(--text-subtle)]">
              {strategySummary}
            </span>
          </div>
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] transition-transform duration-150",
              showCardRules && "rotate-180"
            )}
          />
        </button>

        {showCardRules && (
          <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)]/50 px-4 sm:px-5 py-3.5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="block text-[10.5px] text-[var(--text-muted)]">
                  Chain priority
                </label>
                <HalcyonSelect
                  className="w-full"
                  value={draft.card_strategy}
                  options={FGO_CARD_STRATEGIES}
                  onChange={(v) =>
                    updateDraft((prev) => ({ ...prev, card_strategy: v }))
                  }
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[10.5px] text-[var(--text-muted)]">
                  Card fill priority
                </label>
                <HalcyonSelect
                  className="w-full"
                  value={draft.fill_priority}
                  options={FGO_FILL_PRIORITIES}
                  onChange={(v) =>
                    updateDraft((prev) => ({ ...prev, fill_priority: v }))
                  }
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[10.5px] text-[var(--text-muted)]">
                  Main DPS slot
                </label>
                <HalcyonSelect
                  className="w-full"
                  value={draft.preferred_dps_slot}
                  options={FGO_DPS_SLOTS}
                  onChange={(v) =>
                    updateDraft((prev) => ({ ...prev, preferred_dps_slot: v }))
                  }
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 pt-1">
              <span className="text-[12px] text-[var(--text-secondary)]">
                Auto-cast remaining Servant skills if battle extends past Turn{" "}
                {draft.turns.length}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={draft.auto_servant_skills}
                onClick={() =>
                  updateDraft((prev) => ({
                    ...prev,
                    auto_servant_skills: !prev.auto_servant_skills,
                  }))
                }
                className={cn(
                  "btn-press relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150",
                  draft.auto_servant_skills
                    ? "border-[var(--switch-on-bg)] bg-[var(--switch-on-bg)]"
                    : "border-[var(--border-strong)] bg-[var(--bg-sidebar)]"
                )}
              >
                <span
                  className={cn(
                    "switch-thumb inline-block h-3.5 w-3.5 rounded-full transition-transform duration-150",
                    draft.auto_servant_skills
                      ? "translate-x-[18px] bg-[var(--switch-thumb-on)]"
                      : "translate-x-[2px] bg-[var(--text-subtle)]"
                  )}
                />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Footer Save / Delete Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] px-4 sm:px-5 py-3">
        <div>
          {existingSaved && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              disabled={deleting}
              onClick={() => void handleDelete()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] text-[var(--text-muted)] transition-colors hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)] disabled:opacity-40"
            >
              {deleting ? (
                <PixelLoader variant="configuring" size={12} />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              <span>{deleting ? "Deleting…" : "Delete plan"}</span>
            </motion.button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {dirty && (
            <span className="text-[11px] text-[#d6b46a]">Unsaved changes</span>
          )}
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            disabled={saving}
            onClick={() => void handleSave(false)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-45"
          >
            <Save className="h-3.5 w-3.5" />
            <span>Save</span>
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            disabled={saving}
            onClick={() => void handleSave(true)}
            className="btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:opacity-45"
          >
            {saving ? (
              <PixelLoader variant="configuring" size={12} />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            <span>{saving ? "Saving…" : "Save & Use Plan"}</span>
          </motion.button>
        </div>
      </div>
    </section>
  );
}
