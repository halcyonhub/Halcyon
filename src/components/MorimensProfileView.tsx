import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Link2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Unlink,
  Users,
  X,
} from "./icons";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  getMorimensStatus,
  isTauriEnv,
  removeMorimensUid,
  saveMorimensUid,
  selectMorimensUid,
  type MorimensAccount,
  type MorimensAwakener,
  type MorimensCardSlot,
  type MorimensChallengeCycle,
  type MorimensNotesResponse,
  type MorimensProfile,
  type MorimensStatus,
  type MorimensTalent,
} from "../lib/tauri";
import { halcyonToast } from "../lib/halcyonToast";
import { cn } from "../lib/utils";
import {
  collapseRevealVariants,
  deckSpring,
  gentleEase,
  instantTransition,
  pillSpring,
  snappySpring,
} from "../lib/motion";
import { useVisualPrefs } from "../lib/preferences";
import { MaskedUid, formatMaskedUid } from "./AccountConnectPrimitives";
import { DotMatrixBar } from "./DotMatrixBar";
import type { SelectOption } from "./HalcyonSelect";
import { PixelLoader } from "./PixelLoader";
import {
  AsciiHalftoneAccent,
  CORNER_DITHER_BR_MASK,
  CORNER_DITHER_TR_MASK,
  DossierMetricValue,
  EndgameResetPill,
  EndgameSquadStrip,
  InspectorPagerControls,
  PortraitFrame,
  ProfileDitherOverlay,
  ProfileSkeleton,
  ProfileTabPanel,
  ProfileTabs,
  RosterToolbar,
  formatEndgameCountdown,
  getDistinctSubtitle,
  getInteractiveCardStyle,
  getSelectedCardStyle,
  hashProfileDitherOffset,
  useTabDirection,
  type EndgameSquadMember,
  type ProfileTabOption,
  type RosterFilterGroup,
} from "./profiles/ProfilePrimitives";

const MORIMENS_ACCENT = "var(--tone-morimens)";

type MorimensSubTab = "summary" | "awakeners" | "chronicle";
const MORIMENS_TAB_ORDER: readonly MorimensSubTab[] = [
  "summary",
  "awakeners",
  "chronicle",
];

type MorimensSortKey = "level" | "enlightenment" | "rarity" | "name";
const MORIMENS_SORT_OPTIONS: SelectOption[] = [
  { value: "level", label: "Level" },
  { value: "enlightenment", label: "Enlightenment" },
  { value: "rarity", label: "Rarity" },
  { value: "name", label: "Name (A–Z)" },
];

const MORIMENS_ENLIGHT_OPTIONS = [
  { id: "e0", label: "E0" },
  { id: "e1-e2", label: "E1–E2" },
  { id: "e3+", label: "E3+", accent: "var(--tone-morimens)" },
  { id: "over-exalt", label: "Over-Exalt", accent: "#efd28d" },
] as const;

function getRarityRank(rarity: string): number {
  switch (rarity.trim().toLowerCase()) {
    case "genesis":
      return 4;
    case "ssr":
      return 3;
    case "sr":
      return 2;
    case "r":
      return 1;
    default:
      return 0;
  }
}

function getEffectiveEnlightenment(unit: MorimensAwakener): number {
  return Math.max(unit.potency_level, unit.enlight_unlocked);
}

function matchesEnlightFilter(unit: MorimensAwakener, bucket: string): boolean {
  const eff = getEffectiveEnlightenment(unit);
  switch (bucket) {
    case "e0":
      return eff <= 0;
    case "e1-e2":
      return eff >= 1 && eff <= 2;
    case "e3+":
      return eff >= 3;
    case "over-exalt":
      return unit.potency_level > 3;
    default:
      return true;
  }
}

function openExternal(url: string) {
  if (isTauriEnv()) {
    openUrl(url).catch(() => window.open(url, "_blank", "noopener,noreferrer"));
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

interface RealmPalette {
  /** Adaptive CSS variable for light & dark surfaces */
  cssVar: string;
  /** Bright hex explicitly for dark `#131215` photo scrim overlays */
  bright: string;
}

function getRealmPalette(realm: string): RealmPalette {
  switch (realm.toLowerCase()) {
    case "chaos":
      return { cssVar: "var(--realm-chaos)", bright: "#d6b46a" };
    case "aequor":
      return { cssVar: "var(--realm-aequor)", bright: "#75a3cf" };
    case "caro":
      return { cssVar: "var(--realm-caro)", bright: "#cf7d84" };
    case "ultra":
      return { cssVar: "var(--realm-ultra)", bright: "#a696d6" };
    default:
      return { cssVar: "var(--tone-morimens)", bright: MORIMENS_ACCENT };
  }
}

function getChallengeAccent(id: string): RealmPalette {
  const low = id.toLowerCase();
  if (low.includes("dzone") || low.includes("tide")) {
    return { cssVar: "var(--realm-chaos)", bright: "#d6b46a" };
  }
  if (low.includes("dive") || low.includes("pdive")) {
    return { cssVar: "var(--realm-aequor)", bright: "#75a3cf" };
  }
  if (low.includes("rail")) {
    return { cssVar: "var(--realm-ultra)", bright: "#a696d6" };
  }
  return { cssVar: "var(--tone-morimens)", bright: MORIMENS_ACCENT };
}

function formatRarityTone(rarity: string): {
  text: string;
  bg: string;
  adaptiveColor: string;
} {
  switch (rarity.toLowerCase()) {
    case "genesis":
      return {
        text: "#e6c77e",
        bg: "rgba(214, 180, 106, 0.2)",
        adaptiveColor: "var(--realm-chaos)",
      };
    case "ssr":
      return {
        text: "#c7b6ec",
        bg: "rgba(166, 150, 214, 0.2)",
        adaptiveColor: "var(--realm-ultra)",
      };
    default:
      return {
        text: "#c5beb4",
        bg: "rgba(158, 152, 144, 0.16)",
        adaptiveColor: "var(--text-secondary)",
      };
  }
}

function formatEnlightenmentBadge(potency: number): string {
  if (potency <= 0) return "E0";
  if (potency <= 3) return `E${potency}`;
  return `+${potency}`;
}

const TALENT_ORDER = ["unique", "madness", "soulforge", "gnostic", "gnosis"] as const;

function formatTalentKind(kind: string): string {
  switch (kind.toLowerCase()) {
    case "unique":
      return "Unique";
    case "madness":
      return "Madness";
    case "soulforge":
      return "Soulforge";
    case "gnostic":
    case "gnosis":
      return "Gnosis";
    default:
      return kind;
  }
}

function sortAwakenerTalents(talents: MorimensTalent[]): MorimensTalent[] {
  return [...talents].sort((a, b) => {
    const ai = TALENT_ORDER.indexOf(
      a.kind.toLowerCase() as (typeof TALENT_ORDER)[number]
    );
    const bi = TALENT_ORDER.indexOf(
      b.kind.toLowerCase() as (typeof TALENT_ORDER)[number]
    );
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
}

interface MorimensOptionalGear {
  wheel?: {
    name: string;
    level?: number;
    enlightenment?: number;
    rarity?: string;
  } | null;
  covenant?: {
    name: string;
    set_bonus?: string;
  } | null;
}

function getAwakenerOptionalGear(unit: MorimensAwakener): MorimensOptionalGear {
  const extended = unit as MorimensAwakener & MorimensOptionalGear;
  return {
    wheel: extended.wheel ?? null,
    covenant: extended.covenant ?? null,
  };
}

function buildAwakenerSummaryText(unit: MorimensAwakener): string {
  const roleMeta = [unit.rarity || "SSR", unit.realm, unit.role]
    .filter(Boolean)
    .join(" · ");
  const enlightLabel = formatEnlightenmentBadge(unit.potency_level);
  const parts: string[] = [
    `${unit.name} (${roleMeta})`,
    `Lv.${unit.level}`,
    unit.enlight_total > 0
      ? `${enlightLabel} (${unit.enlight_unlocked}/${unit.enlight_total})`
      : enlightLabel,
  ];
  const orderedTalents = sortAwakenerTalents(unit.talents);
  if (orderedTalents.length > 0) {
    parts.push(
      `Talents: ${orderedTalents
        .map((t) => `${formatTalentKind(t.kind)} Lv.${t.level}`)
        .join(" / ")}`
    );
  }
  const gear = getAwakenerOptionalGear(unit);
  if (gear.wheel?.name) {
    parts.push(
      `Wheel: ${gear.wheel.name}${
        gear.wheel.enlightenment !== undefined ? ` +${gear.wheel.enlightenment}` : ""
      }`
    );
  }
  if (gear.covenant?.name) {
    parts.push(`Covenant: ${gear.covenant.name}`);
  }
  const exaltCards = unit.cards.filter((c) => classifyCard(c) === "exalt");
  if (exaltCards.length > 0) {
    parts.push(`Exalt: ${exaltCards.map((c) => c.name).join(", ")}`);
  }
  return parts.join(" · ");
}

function formatLastOnline(unixSec: number): string | null {
  if (!unixSec || unixSec <= 0) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  const diff = nowSec - unixSec;
  if (diff < 0) return "Recently active";
  if (diff < 3600) {
    const mins = Math.max(1, Math.floor(diff / 60));
    return `Active ${mins}m ago`;
  }
  if (diff < 86400) {
    const hrs = Math.floor(diff / 3600);
    return `Active ${hrs}h ago`;
  }
  const days = Math.floor(diff / 86400);
  return days === 1 ? "Active yesterday" : `Active ${days}d ago`;
}

function classifyCard(card: MorimensCardSlot): "exalt" | "basic" | "command" {
  if (card.cost !== null && card.cost >= 50) return "exalt";
  if (card.cost === 1 && /strike|defen[cs]e/i.test(card.name)) return "basic";
  return "command";
}

/* ===========================
   EMPIRICAL PORTRAIT FRAMING (ALL 63 AWAKENERS)
   Tuple: [faceCenterX, faceCenterY, headHeightRatio, imageAspectRatio]
   Measured via template-matching each Awakener's Portrait_Minihead inside
   Portrait_Middle (0.87–1.00 NCC across all 63 Eremora Awakeners) and visually
   verified on Roster (3/3.5), Inspector (3/4), and Showcase banner contact sheets.
=========================== */

type PortraitAnchor = readonly [fx: number, fy: number, headH: number, imgAr: number];

const DEFAULT_PORTRAIT_ANCHOR: PortraitAnchor = [0.5, 0.24, 0.16, 1.333];

const MORIMENS_PORTRAIT_ANCHORS: Record<string, PortraitAnchor> = {
  C06_AF: [0.504, 0.297, 0.178, 1.333], // "24" (1024x768)
  B06_AF: [0.379, 0.158, 0.159, 0.934], // Agrippa (956x1024)
  B03_AF: [0.387, 0.229, 0.178, 1.333], // Aigis (1024x768)
  C11_AF: [0.52, 0.12, 0.178, 1.333], // Alva (1024x768)
  D10_AF: [0.533, 0.405, 0.137, 1.275], // Arachne (1024x803)
  O05_AF: [0.387, 0.188, 0.178, 1.333], // Aurita (1024x768)
  O04_AF: [0.492, 0.104, 0.178, 1.333], // Caecus (1024x768)
  B11_AF: [0.465, 0.271, 0.149, 1.117], // Caraboo (1024x917)
  D09_AF: [0.555, 0.292, 0.178, 1.333], // Casiah (1024x768)
  D11_AF: [0.424, 0.277, 0.143, 1.328], // Castor (1024x771)
  O09_AF: [0.654, 0.232, 0.144, 1.333], // Celeste (1024x768)
  D13_AF: [0.691, 0.108, 0.186, 1.067], // Clementine (1024x960)
  O10_AF: [0.482, 0.326, 0.144, 1.333], // Corposant (1024x768)
  D02_AF: [0.516, 0.198, 0.164, 1.333], // Daffodil (1024x768)
  C02_AF: [0.518, 0.261, 0.17, 1.143], // Doll (1024x896)
  C02EX_AF: [0.606, 0.311, 0.159, 0.917], // Doll: Inferno (939x1024)
  B10_AF: [0.506, 0.309, 0.123, 0.934], // Doresain (956x1024)
  D08_AF: [0.656, 0.188, 0.178, 1.333], // Erica (1024x768)
  B09_AF: [0.52, 0.317, 0.159, 1.288], // Faint (1024x795)
  O03_AF: [0.473, 0.234, 0.164, 1.333], // Faros (1024x768)
  O06_AF: [0.551, 0.267, 0.179, 1.339], // Goliath (1024x765)
  D12_AF: [0.508, 0.177, 0.164, 1.333], // Hameln (1024x768)
  B05_AF: [0.393, 0.185, 0.199, 1.333], // Helot (1024x768)
  B05EX_AF: [0.674, 0.404, 0.13, 1.333], // Helot: Catena (1024x768)
  D06_AF: [0.527, 0.203, 0.178, 1.333], // Horla (1024x768)
  D07_AF: [0.467, 0.31, 0.144, 1.333], // Jenkin (1024x768)
  C12_AF: [0.592, 0.19, 0.17, 1.067], // Karen (1024x960)
  C16_AF: [0.432, 0.201, 0.199, 1.333], // Kathigu-Ra (1024x768)
  B08_AF: [0.463, 0.142, 0.204, 1.283], // Leigh (1024x798)
  C10_AF: [0.518, 0.258, 0.199, 1.333], // Lily (1024x768)
  D01_AF: [0.496, 0.104, 0.164, 1.333], // Liz (1024x768)
  C04_AF: [0.461, 0.24, 0.178, 1.333], // Lotan (1024x768)
  C04EX_AF: [0.471, 0.326, 0.13, 1.333], // Lotan: Cetarchon (1024x768)
  O07_AF: [0.533, 0.258, 0.144, 1.333], // Miryam (1024x768)
  C17_AF: [0.607, 0.236, 0.143, 1.326], // Mouchette (1024x772)
  O02_AF: [0.518, 0.31, 0.144, 1.333], // Murphy (1024x768)
  O02EX_AF: [0.396, 0.352, 0.144, 1.333], // Murphy: Fauxborn (1024x768)
  C07_AF: [0.262, 0.246, 0.185, 0.91], // Nautila (932x1024)
  C08_AF: [0.35, 0.211, 0.181, 1.139], // Nymphaea (1024x899)
  C03_AF: [0.426, 0.276, 0.178, 1.333], // Ogier (1024x768)
  C03EX_AF: [0.484, 0.401, 0.11, 1.333], // Ogier: Oathbound (1024x768)
  C09_AF: [0.732, 0.258, 0.185, 0.934], // Pandia (956x1024)
  B12_AF: [0.439, 0.201, 0.144, 1.333], // Pickman (1024x768)
  D14_AF: [0.41, 0.238, 0.146, 1.088], // Pollux (1024x941)
  O13_AF: [0.486, 0.315, 0.13, 1.333], // Pontos (1024x768)
  C01_AF: [0.59, 0.117, 0.185, 0.866], // Ramona (887x1024)
  C01EX_AF: [0.525, 0.367, 0.121, 1.243], // Ramona: Timeworn (1024x824)
  C05_AF: [0.469, 0.266, 0.178, 1.333], // Ryker (1024x768)
  B02_AF: [0.492, 0.177, 0.164, 1.333], // Salvador (1024x768)
  O08_AF: [0.281, 0.245, 0.178, 1.333], // Sanga (1024x768)
  B15_AF: [0.557, 0.466, 0.13, 1.333], // Saya (1024x768)
  B04_AF: [0.488, 0.25, 0.164, 1.333], // Sorel (1024x768)
  C15_AF: [0.482, 0.202, 0.135, 1.247], // Tawil (1024x821)
  B01_AF: [0.551, 0.164, 0.175, 1.315], // Thais (1024x779)
  D03_AF: [0.445, 0.312, 0.164, 1.333], // Tinct (1024x768)
  O01_AF: [0.506, 0.221, 0.13, 1.333], // Tulu (1024x768)
  O01EX01_AF: [0.455, 0.229, 0.142, 1.32], // Tulu: Godking (1024x776)
  B07_AF: [0.523, 0.234, 0.164, 1.333], // Uvhash (1024x768)
  C20_AF: [0.722, 0.264, 0.098, 0.934], // Vivian (956x1024)
  O11_AF: [0.545, 0.367, 0.144, 1.333], // Vortice (1024x768)
  D04_AF: [0.484, 0.276, 0.164, 1.333], // Wanda (1024x768)
  D05_AF: [0.339, 0.213, 0.159, 0.996], // Winkle (1020x1024)
  B14_AF: [0.564, 0.242, 0.144, 1.333], // Xu (1024x768)
};

type MorimensPortraitSlot = "roster" | "inspector" | "showcase" | "spotlight" | "banner";

interface MorimensPortraitFraming {
  focalPosition: string;
  scale: number;
  transformOrigin: string;
}

const PORTRAIT_SLOT_CONFIG: Record<
  MorimensPortraitSlot,
  { boxAr: number; tx: number; ty: number; targetHeadH: number; maxZ: number }
> = {
  roster: { boxAr: 3 / 3.5, tx: 0.5, ty: 0.33, targetHeadH: 0.25, maxZ: 2.35 },
  inspector: { boxAr: 3 / 4, tx: 0.5, ty: 0.3, targetHeadH: 0.23, maxZ: 2.35 },
  showcase: { boxAr: 2.0, tx: 0.58, ty: 0.38, targetHeadH: 0.34, maxZ: 1.85 },
  spotlight: { boxAr: 1.05, tx: 0.48, ty: 0.3, targetHeadH: 0.25, maxZ: 2.2 },
  banner: { boxAr: 4.4, tx: 0.54, ty: 0.32, targetHeadH: 0.44, maxZ: 1.5 },
};

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function getMorimensPortraitFraming(
  unit: MorimensAwakener,
  slot: MorimensPortraitSlot
): MorimensPortraitFraming {
  if (!unit.image_url) {
    return { focalPosition: "50% 50%", scale: 1, transformOrigin: "50% 50%" };
  }

  const resMatch = unit.image_url.match(/Portrait_Middle_Awaker_([A-Za-z0-9_]+)\./i);
  const anchor =
    (resMatch && MORIMENS_PORTRAIT_ANCHORS[resMatch[1].toUpperCase()]) ||
    DEFAULT_PORTRAIT_ANCHOR;
  const [fx, fy, headH, imgAr] = anchor;
  const { boxAr, tx, ty, targetHeadH, maxZ } = PORTRAIT_SLOT_CONFIG[slot];

  const rw = imgAr >= boxAr ? imgAr / boxAr : 1;
  const rh = imgAr >= boxAr ? 1 : boxAr / imgAr;

  const px = rw > 1.001 ? clamp01((fx * rw - tx) / (rw - 1)) : fx;
  const py = rh > 1.001 ? clamp01((fy * rh - ty) / (rh - 1)) : fy;

  const sx = fx * rw - px * (rw - 1);
  const sy = fy * rh - py * (rh - 1);

  const zHead = targetHeadH / Math.max(headH * rh, 0.05);
  let zPan = 1;
  if (sx > tx + 0.025 && sx < 0.99) {
    zPan = Math.max(zPan, (1 - tx) / (1 - sx));
  } else if (sx < tx - 0.025 && sx > 0.01) {
    zPan = Math.max(zPan, tx / sx);
  }
  if (sy > ty + 0.04 && sy < 0.99) {
    zPan = Math.max(zPan, (1 - ty) / (1 - sy));
  }

  const z = Math.max(1, Math.min(maxZ, Math.max(zHead, Math.min(zPan, maxZ))));
  const ox = z > 1.005 ? clamp01((z * sx - tx) / (z - 1)) : 0.5;
  const oy = z > 1.005 ? clamp01((z * sy - ty) / (z - 1)) : 0.5;

  return {
    focalPosition: `${(px * 100).toFixed(1)}% ${(py * 100).toFixed(1)}%`,
    scale: Number(z.toFixed(3)),
    transformOrigin: `${(ox * 100).toFixed(1)}% ${(oy * 100).toFixed(1)}%`,
  };
}

const MORIMENS_REALMS = ["Chaos", "Aequor", "Caro", "Ultra"] as const;

/* ===========================
   SETTINGS CONNECT CARD
=========================== */

export function MorimensConnectCard({
  status,
  syncing,
  onConnect,
  onDisconnect,
  onRefresh,
}: {
  status: MorimensStatus | null;
  syncing: boolean;
  onConnect: (uid: string) => Promise<void>;
  onDisconnect: () => Promise<void>;
  onRefresh: () => void;
}) {
  const { enableAnimations } = useVisualPrefs();
  const [uidInput, setUidInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [localStatus, setLocalStatus] = useState<MorimensStatus | null>(status);

  useEffect(() => {
    setLocalStatus(status);
  }, [status]);

  const effectiveStatus = localStatus ?? status;
  const connected = Boolean(effectiveStatus?.connected);
  const activeAccount = effectiveStatus?.account ?? null;
  const savedAccounts = useMemo<MorimensAccount[]>(() => {
    const raw = effectiveStatus?.accounts ?? [];
    if (raw.length > 0) return raw;
    return activeAccount ? [activeAccount] : [];
  }, [effectiveStatus?.accounts, activeAccount]);

  const handleSave = async () => {
    const trimmed = uidInput.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      await onConnect(trimmed);
      setUidInput("");
    } finally {
      setSaving(false);
    }
  };

  const handleSelectProfile = useCallback(
    async (uid: string) => {
      if (!uid || uid === activeAccount?.uid) return;
      try {
        const st = await selectMorimensUid(uid);
        setLocalStatus(st);
        halcyonToast.success("Switched Morimens profile", {
          category: "Profiles",
          description: st.account?.name
            ? `Now viewing Keeper ${st.account.name}.`
            : `Switched to saved UID ${formatMaskedUid(uid)}.`,
        });
        onRefresh();
      } catch (err) {
        halcyonToast.error("Could not switch Morimens profile", {
          category: "Profiles",
          description:
            err instanceof Error
              ? err.message
              : typeof err === "string"
              ? err
              : "Please try again.",
        });
      }
    },
    [activeAccount?.uid, onRefresh]
  );

  const handleAddProfile = useCallback(
    async (rawUid: string): Promise<boolean> => {
      const trimmed = rawUid.trim();
      if (!trimmed) return false;
      try {
        const st = await saveMorimensUid(trimmed);
        setLocalStatus(st);
        halcyonToast.success("Added Morimens profile", {
          category: "Profiles",
          description: st.account?.name
            ? `Saved and switched to Keeper ${st.account.name}.`
            : "Saved Keeper UID via Eremora.",
        });
        onRefresh();
        return true;
      } catch (err) {
        halcyonToast.error("Could not add Morimens UID", {
          category: "Profiles",
          description:
            err instanceof Error
              ? err.message
              : typeof err === "string"
              ? err
              : "Check the UID or Eremora URL and try again.",
        });
        return false;
      }
    },
    [onRefresh]
  );

  const handleRemoveProfile = useCallback(
    async (uid: string) => {
      const target = savedAccounts.find((a) => a.uid === uid);
      const wasActive = uid === activeAccount?.uid;
      try {
        const st = await removeMorimensUid(uid);
        setLocalStatus(st);
        if (!st.connected) {
          await onDisconnect();
          return;
        }
        halcyonToast.info("Removed Morimens profile", {
          category: "Profiles",
          description: target?.name
            ? `Removed ${target.name} from saved profiles.`
            : `Removed UID ${formatMaskedUid(uid)}.`,
        });
        if (wasActive) {
          onRefresh();
        }
      } catch (err) {
        halcyonToast.error("Could not remove Morimens profile", {
          category: "Profiles",
          description:
            err instanceof Error
              ? err.message
              : typeof err === "string"
              ? err
              : "Please try again.",
        });
      }
    },
    [savedAccounts, activeAccount?.uid, onDisconnect, onRefresh]
  );

  return (
    <section className="surface-card rounded-xl overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-3.5">
        <div>
          <h2 className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)]">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: MORIMENS_ACCENT }}
            />
            <span>Morimens (Eremora)</span>
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            Public profile lookup by UID via eremora.com — no login, token, or cookies required.
          </p>
        </div>

        {connected && (
          <div className="flex items-center gap-1.5">
            <motion.button
              type="button"
              whileTap={enableAnimations ? { scale: 0.97 } : undefined}
              transition={snappySpring}
              disabled={syncing}
              onClick={onRefresh}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-transparent px-2.5 text-[11.5px] text-[var(--text-muted)] transition-colors hover:border-white/[0.06] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              {syncing ? (
                <PixelLoader variant="verifying" size={12} />
              ) : (
                <RefreshCw aria-hidden="true" className="h-3 w-3" />
              )}
              <span>{syncing ? "Syncing…" : "Refresh"}</span>
            </motion.button>
            <button
              type="button"
              onClick={() => onDisconnect()}
              className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2.5 text-[11.5px] text-[var(--danger-text)] hover:bg-[var(--danger-hover)]"
            >
              <Unlink aria-hidden="true" className="h-3 w-3" />
              <span>Disconnect</span>
            </button>
          </div>
        )}
      </div>

      {connected && activeAccount ? (
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <PortraitFrame
              src={activeAccount.avatar_url}
              alt={activeAccount.name}
              fallbackText="MR"
              variant="avatar"
              isCroppedFace
              accentColor="var(--tone-morimens)"
              className="h-9 w-9 shrink-0 rounded-lg"
            />
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                {activeAccount.name}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-y-0.5 text-[11.5px] text-[var(--text-muted)]">
                <span
                  className="tabular-nums-ui font-medium"
                  style={{ color: MORIMENS_ACCENT }}
                >
                  Lv. {activeAccount.level}
                </span>
                <span aria-hidden="true" className="mx-1.5 text-[var(--text-subtle)]/70">
                  ·
                </span>
                <MaskedUid
                  uid={activeAccount.uid}
                  prefix="UID"
                  copyLabel="Morimens UID"
                  className="font-mono-tech text-[11px]"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <KeeperProfileSwapper
              activeUid={activeAccount.uid}
              accounts={savedAccounts}
              accentColor={MORIMENS_ACCENT}
              syncing={syncing}
              onSelectProfile={handleSelectProfile}
              onAddProfile={handleAddProfile}
              onRemoveProfile={handleRemoveProfile}
            />
            <button
              type="button"
              onClick={() => openExternal(`https://eremora.com/u/${activeAccount.uid}`)}
              className="btn-press inline-flex h-7.5 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <span>Open on Eremora</span>
              <ExternalLink aria-hidden="true" className="h-3 w-3" />
            </button>
          </div>
        </div>
      ) : (
        <div className="p-5 space-y-2.5">
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <input
              type="text"
              value={uidInput}
              onChange={(e) => setUidInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSave();
              }}
              aria-label="Morimens UID or Eremora URL"
              placeholder="Morimens UID (e.g. 101498467) or eremora.com/u/…"
              className="font-mono-tech h-9 flex-1 min-w-[200px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
            />
            <button
              type="button"
              onClick={async () => {
                try {
                  const text = await navigator.clipboard.readText();
                  if (!text.trim()) {
                    halcyonToast.info("Your clipboard is empty", {
                      category: "Profiles",
                    });
                    return;
                  }
                  setUidInput(text.trim());
                } catch {
                  halcyonToast.error("Couldn't read clipboard", {
                    category: "Profiles",
                    description: "Press Ctrl+V to paste your UID instead.",
                  });
                }
              }}
              title="Paste from clipboard"
              className="btn-press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <ClipboardPaste aria-hidden="true" className="h-3.5 w-3.5" />
              <span>Paste</span>
            </button>
            <button
              type="button"
              disabled={saving || !uidInput.trim()}
              onClick={handleSave}
              className="btn-press btn-tactile inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
            >
              <Link2 aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{saving ? "Linking…" : "Link UID"}</span>
            </button>
          </div>
          <p className="m-0 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
            <span>Find your numeric UID on your in-game profile card.</span>
            <button
              type="button"
              onClick={() => openExternal("https://eremora.com")}
              className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <span>Browse eremora.com</span>
              <ExternalLink aria-hidden="true" className="h-3 w-3" />
            </button>
          </p>
        </div>
      )}
    </section>
  );
}

/* ===========================
   SHARED ENLIGHTENMENT PIPS
=========================== */

function EnlightenmentPips({
  unlocked,
  total,
  potency,
  color,
  onPhoto = false,
  compact = false,
}: {
  unlocked: number;
  total: number;
  potency: number;
  color: string;
  onPhoto?: boolean;
  compact?: boolean;
}) {
  const pipCount = Math.min(3, Math.max(3, total || 3));
  const lit = Math.min(pipCount, Math.max(unlocked, Math.min(3, potency)));
  const overPotency = potency > 3 ? potency : 0;
  return (
    <span
      className={cn(
        "inline-flex items-center",
        compact ? "gap-1.5" : "gap-2"
      )}
      title={
        overPotency > 0
          ? `Enlightenment E3 · Over-Exalt Potency +${overPotency}`
          : `Enlightenment ${formatEnlightenmentBadge(potency)}`
      }
    >
      <span className={cn("inline-flex items-center", compact ? "gap-1" : "gap-1.5")}>
        {Array.from({ length: pipCount }).map((_, idx) => {
          const isLit = idx < lit;
          return (
            <span
              key={idx}
              aria-hidden="true"
              className={cn(
                "inline-block rotate-45 rounded-[1px] transition-colors",
                compact ? "h-[5px] w-[5px]" : "h-[6px] w-[6px]"
              )}
              style={
                isLit
                  ? {
                      backgroundColor: color,
                      boxShadow: onPhoto ? `0 0 6px ${color}88` : undefined,
                    }
                  : {
                      border: onPhoto
                        ? "1px solid rgba(236, 231, 223, 0.34)"
                        : "1px solid var(--border-strong)",
                    }
              }
            />
          );
        })}
      </span>
      <span
        className={cn(
          "tabular-nums-ui font-semibold leading-none",
          compact ? "text-[10px]" : "text-[11px]"
        )}
        style={{ color: overPotency > 0 ? "#efd28d" : color }}
      >
        {overPotency > 0 ? `+${overPotency}` : formatEnlightenmentBadge(potency)}
      </span>
    </span>
  );
}

/* ===========================
   1. KEEPER DOSSIER HEADER & QUICK PROFILE SWAPPER
=========================== */

function KeeperProfileSwapper({
  activeUid,
  accounts,
  accentColor,
  syncing,
  compact = false,
  onSelectProfile,
  onAddProfile,
  onRemoveProfile,
}: {
  activeUid: string;
  accounts: MorimensAccount[];
  accentColor: string;
  syncing: boolean;
  compact?: boolean;
  onSelectProfile: (uid: string) => Promise<void>;
  onAddProfile: (rawUid: string) => Promise<boolean>;
  onRemoveProfile: (uid: string) => Promise<void>;
}) {
  const { enableAnimations } = useVisualPrefs();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newUidInput, setNewUidInput] = useState("");
  const [submittingAdd, setSubmittingAdd] = useState(false);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const addInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setAdding(false);
      setNewUidInput("");
      return;
    }
  }, [open]);

  useEffect(() => {
    if (open && adding) {
      const raf = window.requestAnimationFrame(() => {
        addInputRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [open, adding]);

  const handleSelect = async (uid: string) => {
    if (uid === activeUid) {
      setOpen(false);
      return;
    }
    setBusyUid(uid);
    try {
      await onSelectProfile(uid);
      setOpen(false);
    } finally {
      setBusyUid(null);
    }
  };

  const handleRemove = async (uid: string) => {
    setBusyUid(uid);
    try {
      await onRemoveProfile(uid);
      if (accounts.length <= 1) {
        setOpen(false);
      }
    } finally {
      setBusyUid(null);
    }
  };

  const handleAddSubmit = async () => {
    const trimmed = newUidInput.trim();
    if (!trimmed || submittingAdd) return;
    setSubmittingAdd(true);
    try {
      const ok = await onAddProfile(trimmed);
      if (ok) {
        setNewUidInput("");
        setAdding(false);
        setOpen(false);
      }
    } finally {
      setSubmittingAdd(false);
    }
  };

  const handlePasteUid = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        halcyonToast.info("Your clipboard is empty", {
          category: "Profiles",
        });
        return;
      }
      setNewUidInput(text.trim());
      addInputRef.current?.focus();
    } catch {
      halcyonToast.error("Couldn't read clipboard", {
        category: "Profiles",
        description: "Press Ctrl+V to paste your UID instead.",
      });
    }
  };

  const savedCount = accounts.length;

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Switch or manage saved Morimens Keeper profiles"
        className={cn(
          "btn-press inline-flex items-center gap-1.5 border transition-colors outline-none focus-visible:border-[var(--border-strong)]",
          compact
            ? "h-6.5 rounded-md px-2 text-[11px]"
            : "h-8 rounded-lg px-2.5 text-[12px]",
          open
            ? "border-white/[0.14] bg-[var(--bg-hover)] text-[var(--text-primary)]"
            : compact
            ? "border-white/[0.08] bg-white/[0.04] text-[var(--text-secondary)] hover:border-white/[0.16] hover:bg-white/[0.07] hover:text-[var(--text-primary)]"
            : "border-white/[0.06] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-white/[0.12] hover:text-[var(--text-primary)]"
        )}
      >
        {busyUid !== null ? (
          <PixelLoader variant="verifying" size={compact ? 11 : 12} />
        ) : (
          <Users
            aria-hidden="true"
            className={cn(
              "text-[var(--text-muted)]",
              compact ? "h-3 w-3" : "h-3.5 w-3.5"
            )}
          />
        )}
        <span>Profiles</span>
        {savedCount > 1 && (
          <span className="tabular-nums-ui text-[10.5px] text-[var(--text-subtle)]">
            {savedCount}
          </span>
        )}
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "h-3 w-3 text-[var(--text-subtle)]",
            enableAnimations && "transition-transform duration-150 ease-[var(--ease-out)]",
            open && "rotate-180 text-[var(--text-secondary)]"
          )}
        />
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Positioner
          side="bottom"
          align="end"
          sideOffset={6}
          collisionPadding={8}
          collisionAvoidance={{ side: "flip", align: "shift" }}
          className="z-[80]"
        >
          <Popover.Popup
            className={cn(
              "surface-card w-[312px] max-w-[calc(100vw-24px)] overflow-hidden rounded-xl border border-white/[0.07] shadow-[var(--shadow-popover)] outline-none",
              enableAnimations && "halcyon-dropdown-popup"
            )}
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3 py-2">
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                Keeper profiles
              </span>
              <span className="tabular-nums-ui text-[10.5px] text-[var(--text-subtle)]">
                {savedCount} saved
              </span>
            </div>

            {/* Saved accounts list */}
            <div className="max-h-[248px] overflow-y-auto p-1.5 space-y-0.5">
              {accounts.length === 0 ? (
                <div className="px-2.5 py-4 text-center text-[11.5px] text-[var(--text-subtle)]">
                  No saved Keeper profiles yet.
                </div>
              ) : (
                accounts.map((acc) => {
                  const isActive = acc.uid === activeUid;
                  const isBusy = busyUid === acc.uid;
                  return (
                    <div
                      key={acc.uid}
                      className={cn(
                        "group/row flex items-center gap-1.5 rounded-lg px-2 py-1.5 transition-colors",
                        isActive ? "bg-[var(--bg-hover)]" : "hover:bg-white/[0.04]"
                      )}
                    >
                      <button
                        type="button"
                        disabled={Boolean(busyUid) || submittingAdd || syncing}
                        onClick={() => handleSelect(acc.uid)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left outline-none disabled:opacity-60"
                      >
                        <PortraitFrame
                          src={acc.avatar_url}
                          alt={acc.name || "Keeper"}
                          fallbackText={acc.name || "KP"}
                          variant="avatar"
                          isCroppedFace
                          accentColor={isActive ? accentColor : MORIMENS_ACCENT}
                          className="h-7 w-7 shrink-0 rounded-md border-transparent"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={cn(
                                "truncate text-[12px] leading-tight",
                                isActive
                                  ? "font-semibold text-[var(--text-primary)]"
                                  : "font-medium text-[var(--text-secondary)] group-hover/row:text-[var(--text-primary)]"
                              )}
                            >
                              {acc.name || "Keeper"}
                            </span>
                            <span className="shrink-0 tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                              · Lv. {acc.level}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-[var(--text-subtle)]">
                            <span className="font-mono-tech tabular-nums-ui">
                              {formatMaskedUid(acc.uid)}
                            </span>
                            {isActive && (
                              <span
                                className="inline-flex items-center gap-0.5 font-medium"
                                style={{ color: accentColor }}
                              >
                                <Check aria-hidden="true" className="h-2.5 w-2.5" />
                                <span>Active</span>
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        disabled={Boolean(busyUid) || submittingAdd}
                        aria-label={`Remove ${acc.name || "Keeper"} (${formatMaskedUid(acc.uid)})`}
                        title="Remove saved profile"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemove(acc.uid);
                        }}
                        className="btn-press inline-flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded-md text-[var(--text-subtle)] opacity-65 transition-colors hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)] hover:opacity-100 focus-visible:opacity-100 disabled:opacity-40"
                      >
                        {isBusy ? (
                          <PixelLoader variant="verifying" size={11} />
                        ) : (
                          <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer: inline + Add UID mini-form */}
            <div className="border-t border-[var(--border-hairline)] p-2">
              {adding ? (
                <div className="space-y-2">
                  <input
                    ref={addInputRef}
                    type="text"
                    value={newUidInput}
                    onChange={(e) => setNewUidInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddSubmit();
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        e.stopPropagation();
                        setAdding(false);
                        setNewUidInput("");
                      }
                    }}
                    aria-label="Add Morimens UID or Eremora URL"
                    placeholder="UID (e.g. 101498467) or eremora.com/u/…"
                    className="font-mono-tech h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
                  />
                  <div className="flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      disabled={submittingAdd}
                      onClick={handlePasteUid}
                      title="Paste from clipboard"
                      className="btn-press inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
                    >
                      <ClipboardPaste aria-hidden="true" className="h-3 w-3" />
                      <span>Paste</span>
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={submittingAdd}
                        onClick={() => {
                          setAdding(false);
                          setNewUidInput("");
                        }}
                        className="btn-press inline-flex h-7 items-center rounded-md px-2 text-[11px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={submittingAdd || !newUidInput.trim()}
                        onClick={handleAddSubmit}
                        className="btn-press btn-tactile inline-flex h-7 items-center gap-1.5 rounded-md bg-[var(--btn-primary-bg)] px-2.5 text-[11px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
                      >
                        {submittingAdd ? (
                          <PixelLoader variant="verifying" size={11} />
                        ) : (
                          <Plus aria-hidden="true" className="h-3 w-3" />
                        )}
                        <span>{submittingAdd ? "Adding…" : "Add"}</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={Boolean(busyUid)}
                  onClick={() => setAdding(true)}
                  className="btn-press flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-white/[0.03] px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>Add UID</span>
                </button>
              )}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function KeeperHeaderCard({
  profile,
  savedAccounts,
  syncing,
  onSelectProfile,
  onAddProfile,
  onRemoveProfile,
  onDisconnect,
}: {
  profile: MorimensProfile;
  savedAccounts: MorimensAccount[];
  syncing: boolean;
  onSelectProfile: (uid: string) => Promise<void>;
  onAddProfile: (rawUid: string) => Promise<boolean>;
  onRemoveProfile: (uid: string) => Promise<void>;
  onDisconnect: () => void;
}) {
  const [failedFrameUrl, setFailedFrameUrl] = useState<string | null>(null);
  const [failedBannerUrl, setFailedBannerUrl] = useState<string | null>(null);

  const frameBroken = Boolean(
    profile.frame_url && failedFrameUrl === profile.frame_url
  );
  const hasCustomFrame = Boolean(profile.frame_url && !frameBroken);
  const bannerUnit = profile.showcase ?? profile.teams[0] ?? null;
  const dossierPalette = getRealmPalette(bannerUnit?.realm ?? "");
  const bannerSrc = bannerUnit?.image_url || bannerUnit?.mini_url || "";
  const showHeaderBanner = Boolean(bannerSrc && failedBannerUrl !== bannerSrc);
  const bannerFraming = useMemo(
    () =>
      bannerUnit
        ? getMorimensPortraitFraming(bannerUnit, "banner")
        : { focalPosition: "50% 30%", scale: 1, transformOrigin: "50% 50%" },
    [bannerUnit]
  );

  const safeNameColor = profile.name_color || undefined;
  const lastOnlineLabel = formatLastOnline(profile.last_online);

  const headerMetrics = [
    { label: "Collection", value: profile.collection_count },
    { label: "Likes", value: profile.likes },
    { label: "Followers", value: profile.followers },
    { label: "Assists", value: profile.assists },
  ];

  return (
    <header className="surface-card-lifted relative overflow-hidden rounded-2xl border border-white/[0.07] px-5 py-3.5">
      {/* Soft left atmospheric realm tint + whisper left-edge dither */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(380px 140px at 14% 50%, color-mix(in srgb, ${dossierPalette.cssVar} 12%, transparent), transparent 74%)`,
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
            `morimens-hdr:${profile.uid || profile.name}`
          ),
        }}
      />

      {/* Right-side faded Awakener art flush to card edge (-inset-y-px -right-px eliminates 1px DPI sliver) */}
      {showHeaderBanner && bannerUnit && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-y-px -right-px w-[54%] overflow-hidden"
          style={{
            maskImage:
              "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.16) 16%, rgba(0,0,0,0.65) 44%, rgba(0,0,0,0.92) 76%, black 100%)",
            WebkitMaskImage:
              "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.16) 16%, rgba(0,0,0,0.65) 44%, rgba(0,0,0,0.92) 76%, black 100%)",
          }}
        >
          <div
            className="h-full w-full"
            style={
              bannerFraming.scale > 1.005
                ? {
                    transform: `scale(${bannerFraming.scale})`,
                    transformOrigin: bannerFraming.transformOrigin,
                  }
                : undefined
            }
          >
            <img
              src={bannerSrc}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setFailedBannerUrl(bannerSrc)}
              style={{ objectPosition: bannerFraming.focalPosition }}
              className="h-full w-full object-cover opacity-[0.40]"
            />
          </div>
          {/* Strong right-side readability scrim behind metadata & 4 compact stat numbers */}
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
        {/* Left Identity */}
        <div className="flex items-center gap-3.5 min-w-0 flex-1">
          <div className={cn("relative shrink-0", hasCustomFrame ? "h-[54px] w-[54px]" : "")}>
            <PortraitFrame
              src={profile.avatar_url}
              alt={profile.name}
              fallbackText={profile.name}
              variant="avatar"
              shape="rounded"
              isCroppedFace
              accentColor={dossierPalette.cssVar}
              className={cn(
                hasCustomFrame
                  ? "h-full w-full border-0"
                  : "h-[52px] w-[52px] shrink-0 rounded-xl border border-white/[0.12] bg-[#161519]"
              )}
            />
            {hasCustomFrame && (
              <img
                src={profile.frame_url}
                alt=""
                aria-hidden="true"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setFailedFrameUrl(profile.frame_url ?? null)}
                className="pointer-events-none absolute -inset-[4px] h-[calc(100%+8px)] w-[calc(100%+8px)] object-contain"
              />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h1
                className="font-display text-[23px] font-semibold tracking-[-0.02em] leading-tight text-[var(--text-primary)] truncate"
                style={safeNameColor ? { color: safeNameColor } : undefined}
              >
                {profile.name}
              </h1>

              {/* Compact inline Keeper Swapper + Eremora / Unlink controls */}
              <div className="inline-flex items-center gap-1 shrink-0">
                <KeeperProfileSwapper
                  activeUid={profile.uid}
                  accounts={savedAccounts}
                  accentColor={dossierPalette.cssVar}
                  syncing={syncing}
                  compact
                  onSelectProfile={onSelectProfile}
                  onAddProfile={onAddProfile}
                  onRemoveProfile={onRemoveProfile}
                />
                <button
                  type="button"
                  onClick={() => openExternal(profile.eremora_url)}
                  title="Open profile on Eremora"
                  className="btn-press inline-flex h-6.5 items-center gap-0.5 rounded-md px-1.5 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
                >
                  <span>Eremora</span>
                  <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={onDisconnect}
                  aria-label="Disconnect all Morimens profiles"
                  title="Disconnect Morimens profiles"
                  className="btn-press inline-flex h-6.5 w-6.5 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
                >
                  <Unlink aria-hidden="true" className="h-3 w-3" />
                </button>
              </div>
            </div>

            {/* Clean dot-separated metadata rail (middot paired with token so it never dangles) */}
            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-[var(--text-muted)] [text-shadow:0_1px_6px_rgba(12,11,14,0.85)]">
              <span
                className="tabular-nums-ui font-medium whitespace-nowrap"
                style={{ color: dossierPalette.cssVar }}
              >
                Lv. {profile.level}
              </span>
              {profile.frame_name && (
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                    ·
                  </span>
                  <span className="text-[var(--text-secondary)] truncate max-w-[160px]">
                    {profile.frame_name}
                  </span>
                </span>
              )}
              {profile.birthday && (
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                    ·
                  </span>
                  <span className="tabular-nums-ui">Birthday {profile.birthday}</span>
                </span>
              )}
              {lastOnlineLabel && (
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                    ·
                  </span>
                  <span>{lastOnlineLabel}</span>
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                  ·
                </span>
                <MaskedUid
                  uid={profile.uid}
                  prefix="UID"
                  copyLabel="Morimens UID"
                  className="font-mono-tech text-[11.5px]"
                />
              </span>
            </div>

            {profile.note?.trim() && (
              <p className="mt-1 max-w-xl truncate text-[12px] italic text-[var(--text-muted)]/90">
                “{profile.note.trim()}”
              </p>
            )}
          </div>
        </div>

        {/* Right Compact Inline 4-Metric Readout */}
        <div className="flex items-center divide-x divide-white/[0.1] shrink-0 [text-shadow:0_1px_8px_rgba(12,11,14,0.9)]">
          {headerMetrics.map((m) => (
            <div key={m.label} className="px-3 first:pl-0 last:pr-0 text-left">
              <div className="text-[10.5px] font-medium leading-none text-[var(--text-secondary)]/85 whitespace-nowrap">
                {m.label}
              </div>
              <div className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)] whitespace-nowrap">
                <DossierMetricValue value={m.value} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </header>
  );
}

/* ===========================
   2. LIVE AWAKENER SPOTLIGHT & SELECTOR STRIP
=========================== */

interface AwakenerEntry {
  key: string;
  label: string;
  isShowcase: boolean;
  unit: MorimensAwakener;
}

function LiveAwakenerSpotlight({
  entries,
  activeEntry,
  direction,
  onSelectEntry,
  onInspectStudio,
}: {
  entries: AwakenerEntry[];
  activeEntry: AwakenerEntry;
  direction: 1 | -1;
  onSelectEntry: (key: string) => void;
  onInspectStudio: (key: string) => void;
}) {
  const { enableAnimations, showDitherTextures } = useVisualPrefs();
  const [copied, setCopied] = useState(false);

  const unit = activeEntry.unit;
  const realm = getRealmPalette(unit.realm);
  const rarity = formatRarityTone(unit.rarity);
  const framing = getMorimensPortraitFraming(unit, "spotlight");
  const orderedTalents = useMemo(() => sortAwakenerTalents(unit.talents), [unit.talents]);
  const exaltCard = useMemo(
    () => unit.cards.find((c) => classifyCard(c) === "exalt") ?? unit.cards[0] ?? null,
    [unit.cards]
  );
  const optionalGear = useMemo(() => getAwakenerOptionalGear(unit), [unit]);
  const buildSummary = useMemo(() => buildAwakenerSummaryText(unit), [unit]);

  useEffect(() => {
    setCopied(false);
  }, [unit.id]);

  const handleCopyBuild = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(buildSummary);
      setCopied(true);
      halcyonToast.success("Build copied to clipboard", {
        category: "Profiles",
        description: unit.name,
      });
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      halcyonToast.error("Could not copy build", {
        category: "Profiles",
      });
    }
  }, [buildSummary, unit.name]);

  const selectorGridCols =
    entries.length >= 5
      ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5"
      : entries.length === 3
      ? "grid-cols-1 sm:grid-cols-3"
      : "grid-cols-2 sm:grid-cols-4";

  return (
    <div>
      <section
        aria-label="Live Awakener spotlight"
        className="surface-card relative rounded-2xl border border-white/[0.07] overflow-hidden transition-[background-image] duration-300"
        style={{
          backgroundImage: `radial-gradient(560px 360px at 18% 30%, color-mix(in srgb, ${realm.bright} 16%, transparent), transparent 74%)`,
        }}
      >
        <div className="grid grid-cols-1 md:grid-cols-12 min-h-[288px]">
          {/* Left Art Plate — Overlapped Simultaneous Directional Slide (Zero Blank Flash) */}
          <div className="relative min-h-[240px] md:min-h-[296px] md:col-span-4 overflow-hidden">
            <AnimatePresence initial={false} custom={direction}>
              <motion.div
                key={activeEntry.key}
                custom={direction}
                initial={
                  enableAnimations
                    ? { opacity: 0, x: direction * 30, scale: 1.035 }
                    : false
                }
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={
                  enableAnimations
                    ? { opacity: 0, x: direction * -24, scale: 0.975 }
                    : undefined
                }
                transition={enableAnimations ? deckSpring : instantTransition}
                className="absolute inset-0 z-10"
              >
                <div
                  className="h-full w-full"
                  style={
                    framing.scale > 1.005
                      ? {
                          transform: `scale(${framing.scale})`,
                          transformOrigin: framing.transformOrigin,
                        }
                      : undefined
                  }
                >
                  <PortraitFrame
                    src={unit.image_url || unit.mini_url}
                    fallbackSrc={unit.mini_url}
                    alt={unit.name}
                    variant="bust"
                    focalPosition={framing.focalPosition}
                    scrim={false}
                    accentColor={realm.bright}
                    className="!absolute inset-0 h-full w-full !bg-transparent"
                  />
                </div>
              </motion.div>
            </AnimatePresence>

            {/* Smooth right-edge gradient dissolve into --bg-surface */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-20 hidden md:block"
              style={{
                background:
                  "linear-gradient(to right, transparent 36%, color-mix(in srgb, var(--bg-surface) 54%, transparent) 72%, var(--bg-surface) 98%)",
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

          {/* Right Spotlight Sheet — Crisp Directional Glide */}
          <motion.div
            key={`morimens-spotlight-sheet-${activeEntry.key}`}
            initial={enableAnimations ? { opacity: 0, x: direction * 14 } : false}
            animate={{ opacity: 1, x: 0 }}
            transition={
              enableAnimations
                ? { duration: 0.21, ease: gentleEase }
                : instantTransition
            }
            className={cn(
              "md:col-span-8 relative z-20 px-6 py-4.5 flex flex-col justify-between gap-3.5 overflow-hidden",
              showDitherTextures && "surface-dot-grid"
            )}
          >
            {/* Subtle Halcyon dither bloom + whisper ASCII halftone strictly in open negative space */}
            <ProfileDitherOverlay
              className="right-0 top-0 h-28 w-52 max-w-[50%] opacity-[0.24]"
              style={{
                maskImage: CORNER_DITHER_TR_MASK,
                WebkitMaskImage: CORNER_DITHER_TR_MASK,
                backgroundPosition: hashProfileDitherOffset(
                  `morimens-spot:${unit.id}:${unit.name}`
                ),
              }}
            />
            <AsciiHalftoneAccent
              variant="corner"
              className="absolute right-6 bottom-[56px] hidden sm:block text-right opacity-85"
            />

            {/* Header: Awakener Name + Realm / Class / Level / Diamond Enlightenment Pips */}
            <div className="relative z-10 space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em] leading-tight text-[var(--text-primary)] truncate">
                  {unit.name}
                </h2>
                <div className="inline-flex items-center gap-1.5 shrink-0 text-[11px] font-medium">
                  <span style={{ color: rarity.adaptiveColor }}>
                    {unit.rarity || "SSR"}
                  </span>
                  <span aria-hidden="true" className="text-[var(--text-subtle)]/60">
                    ·
                  </span>
                  <span className="text-[var(--text-subtle)]">
                    {activeEntry.label}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--text-muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: realm.cssVar }}
                  />
                  <span className="font-medium" style={{ color: realm.cssVar }}>
                    {unit.realm}
                  </span>
                </span>
                {unit.role && (
                  <>
                    <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                      ·
                    </span>
                    <span className="text-[var(--text-secondary)]">{unit.role}</span>
                  </>
                )}
                <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                  ·
                </span>
                <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                  Lv. {unit.level}
                </span>
                <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                  ·
                </span>
                <EnlightenmentPips
                  unlocked={unit.enlight_unlocked}
                  total={unit.enlight_total}
                  potency={unit.potency_level}
                  color={realm.cssVar}
                  compact
                />
              </div>
            </div>

            {/* Band A — Hairline 4-Column Talents Summary (Unique / Madness / Soulforge / Gnosis) */}
            {orderedTalents.length > 0 && (
              <div className="relative z-10 grid grid-cols-2 sm:grid-cols-4 gap-y-2.5 sm:divide-x sm:divide-white/[0.06]">
                {orderedTalents.map((t, idx) => (
                  <div
                    key={t.kind}
                    className={cn(
                      "min-w-0",
                      idx > 0 && "sm:pl-4",
                      idx < orderedTalents.length - 1 && "sm:pr-3"
                    )}
                  >
                    <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                      {formatTalentKind(t.kind)}
                    </div>
                    <div className="mt-1 font-display tabular-nums-ui text-[19px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)] whitespace-nowrap">
                      <DossierMetricValue value={`Lv. ${t.level}`} />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Band B — Signature Exalt / Wheel & Covenant Summary */}
            {(exaltCard || optionalGear.wheel || optionalGear.covenant) && (
              <div className="relative z-10 border-t border-white/[0.06] pt-3 space-y-1.5">
                {exaltCard && (
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex items-baseline gap-2 min-w-0">
                        {exaltCard.cost !== null && exaltCard.cost >= 50 && (
                          <span className="tabular-nums-ui inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-[#efd28d]">
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 rotate-45 rounded-[0.5px] bg-[#efd28d]"
                            />
                            <span>{exaltCard.cost} Aliemus</span>
                          </span>
                        )}
                        <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                          {exaltCard.name}
                        </span>
                      </div>
                      <span className="tabular-nums-ui shrink-0 text-[11px] text-[var(--text-muted)]">
                        Lv. {exaltCard.level}
                        {unit.cards.length > 1 ? ` · ${unit.cards.length} cards` : ""}
                      </span>
                    </div>
                    {exaltCard.desc?.trim() && (
                      <p className="text-[11.5px] leading-snug text-[var(--text-muted)] line-clamp-1 pr-16">
                        {exaltCard.desc.trim()}
                      </p>
                    )}
                  </div>
                )}

                {(optionalGear.wheel || optionalGear.covenant) && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                    {optionalGear.wheel && (
                      <span className="inline-flex items-baseline gap-1 min-w-0">
                        <span className="text-[var(--text-subtle)]">Wheel</span>
                        <span className="font-medium text-[var(--text-secondary)] truncate">
                          {optionalGear.wheel.name}
                        </span>
                        {optionalGear.wheel.enlightenment !== undefined && (
                          <span className="tabular-nums-ui font-semibold text-[#efd28d]">
                            +{optionalGear.wheel.enlightenment}
                          </span>
                        )}
                      </span>
                    )}
                    {optionalGear.covenant && (
                      <span className="inline-flex items-baseline gap-1 min-w-0">
                        <span className="text-[var(--text-subtle)]">Covenant</span>
                        <span className="font-medium text-[var(--text-secondary)] truncate">
                          {optionalGear.covenant.name}
                        </span>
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
                onClick={() => onInspectStudio(activeEntry.key)}
                className="btn-tactile btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)]"
              >
                <span>Inspect deck &amp; build</span>
                <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={handleCopyBuild}
                title="Copy concise build summary to clipboard"
                className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-medium text-[var(--text-muted)] transition-colors hover:bg-white/[0.05] hover:text-[var(--text-primary)]"
              >
                {copied ? (
                  <Check
                    aria-hidden="true"
                    className="h-3.5 w-3.5 text-[var(--tone-success)]"
                  />
                ) : (
                  <Copy aria-hidden="true" className="h-3.5 w-3.5" />
                )}
                <span>{copied ? "Copied" : "Copy build"}</span>
              </button>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Compact 4/5-Across Awakener Selector Strip with Transparent Hollow Glowing layoutId Frame */}
      {entries.length > 1 && (
        <div
          role="listbox"
          aria-label="Featured Awakeners"
          className={cn("mt-3 grid gap-2.5", selectorGridCols)}
        >
          {entries.map((entry) => {
            const pal = getRealmPalette(entry.unit.realm);
            const isActive = entry.key === activeEntry.key;
            const enlightBadge = formatEnlightenmentBadge(entry.unit.potency_level);
            const isOverExalt = entry.unit.potency_level > 3;

            return (
              <motion.button
                key={entry.key}
                type="button"
                role="option"
                aria-selected={isActive}
                whileHover={enableAnimations ? { y: -1.5 } : undefined}
                whileTap={enableAnimations ? { scale: 0.985 } : undefined}
                transition={snappySpring}
                title={`${entry.unit.name} · ${entry.unit.realm}${entry.unit.role ? ` · ${entry.unit.role}` : ""} · Lv. ${entry.unit.level} · ${enlightBadge}`}
                onClick={() => onSelectEntry(entry.key)}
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
                    layoutId="morimens-spotlight-active-frame"
                    aria-hidden="true"
                    transition={enableAnimations ? pillSpring : instantTransition}
                    style={{
                      backgroundColor: "transparent",
                      boxShadow: `inset 0 0 0 1.5px color-mix(in srgb, ${pal.cssVar} 76%, transparent), 0 0 16px -4px color-mix(in srgb, ${pal.cssVar} 34%, transparent)`,
                    }}
                    className="pointer-events-none absolute inset-0 z-20 rounded-xl"
                  />
                )}

                <div className="relative z-10 h-9 w-9 shrink-0 overflow-hidden rounded-lg">
                  <PortraitFrame
                    src={entry.unit.mini_url || entry.unit.image_url}
                    fallbackSrc={entry.unit.image_url}
                    alt={entry.unit.name}
                    variant="avatar"
                    isCroppedFace
                    accentColor={pal.cssVar}
                    className="h-full w-full rounded-lg border-0 transition-transform duration-200 group-hover:scale-[1.05]"
                  />
                </div>

                <div className="relative z-10 min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-[12px] font-medium leading-tight text-[var(--text-primary)]">
                      {entry.unit.name}
                    </span>
                    {entry.isShowcase && (
                      <span className="shrink-0 text-[9.5px] font-medium text-[var(--text-subtle)]">
                        Lead
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex items-baseline gap-1.5 tabular-nums-ui whitespace-nowrap text-[11px] leading-none">
                    <span
                      className="font-semibold"
                      style={{ color: isOverExalt ? "#efd28d" : pal.cssVar }}
                    >
                      {enlightBadge}
                    </span>
                    <span aria-hidden="true" className="text-[var(--text-subtle)]/50">
                      ·
                    </span>
                    <span className="font-medium text-[var(--text-subtle)]">
                      Lv. {entry.unit.level}
                    </span>
                  </div>
                </div>
              </motion.button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function TeamAwakenerCard({
  unit,
  slotLabel,
  isSelected,
  onSelect,
}: {
  unit: MorimensAwakener;
  slotLabel: string;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const realm = getRealmPalette(unit.realm);
  const rarity = formatRarityTone(unit.rarity);
  const portraitSrc = unit.image_url || unit.mini_url;
  const framing = getMorimensPortraitFraming(unit, "roster");
  const enlightBadge = formatEnlightenmentBadge(unit.potency_level);

  return (
    <button
      type="button"
      aria-pressed={isSelected}
      title={`${unit.name} · ${unit.realm}${unit.role ? ` · ${unit.role}` : ""} · Lv. ${unit.level} · ${enlightBadge}`}
      onClick={onSelect}
      style={getInteractiveCardStyle(realm.cssVar, isSelected)}
      className="surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl text-left"
    >
      {/* Tall Portrait Bay */}
      <div
        className="relative aspect-[3/3.5] w-full overflow-hidden bg-[#131215]"
        style={{
          background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${realm.bright} 20%, transparent), #131215 76%)`,
        }}
      >
        <div
          className="relative z-10 h-full w-full"
          style={
            framing.scale > 1.005
              ? {
                  transform: `scale(${framing.scale})`,
                  transformOrigin: framing.transformOrigin,
                }
              : undefined
          }
        >
          <PortraitFrame
            src={portraitSrc}
            fallbackSrc={unit.mini_url}
            alt={unit.name}
            variant="bust"
            focalPosition={framing.focalPosition}
            scrim={false}
            accentColor={realm.bright}
            hoverScale
            className="h-full w-full !bg-transparent"
          />
        </div>

        {/* Soft top-corner readability gradient + clean rarity & enlightenment markers */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 z-10 h-12 bg-gradient-to-b from-[#131215]/75 to-transparent"
        />
        <div className="pointer-events-none absolute inset-x-2.5 top-2 z-20 flex items-center justify-between gap-1">
          <span
            className="text-[10px] font-semibold tracking-wide drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
            style={{ color: rarity.text }}
          >
            {unit.rarity || "SSR"}
          </span>
          <span className="inline-flex items-center rounded-[5px] bg-[#131215]/82 px-1.5 py-0.5 leading-none">
            <EnlightenmentPips
              unlocked={unit.enlight_unlocked}
              total={unit.enlight_total}
              potency={unit.potency_level}
              color={realm.bright}
              onPhoto
              compact
            />
          </span>
        </div>
      </div>

      {/* Clean 2-Line Gallery Footer */}
      <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-2.5 py-2 space-y-1">
        <div className="flex items-center justify-between gap-1.5 min-w-0">
          <span
            title={unit.name}
            className="text-[12px] font-semibold leading-[1.2] text-[var(--text-primary)] truncate"
          >
            {unit.name}
          </span>
          <span className="tabular-nums-ui shrink-0 text-[10.5px] font-medium text-[var(--text-secondary)]">
            Lv. {unit.level}
          </span>
        </div>
        <div className="flex items-center justify-between gap-1.5 min-w-0 text-[10.5px]">
          <span className="inline-flex items-center gap-1.5 min-w-0 text-[var(--text-muted)]">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: realm.cssVar }}
            />
            <span className="truncate">{unit.realm}</span>
          </span>
          <span className="truncate text-[var(--text-subtle)]">
            {unit.role || slotLabel}
          </span>
        </div>
      </div>
    </button>
  );
}

/* ===========================
   3. FULL-BLEED MORIMENS BUILD STUDIO
=========================== */

function ArithmeticaCostBadge({
  cost,
  accent,
  isBasic,
}: {
  cost: number | null;
  accent: string;
  isBasic: boolean;
}) {
  const hasCost = cost !== null;
  const isTinted = hasCost && !isBasic && cost > 0;

  return (
    <span
      className="relative inline-flex h-[24px] w-[24px] shrink-0 items-center justify-center"
      title={hasCost ? `${cost} Arithmetica` : "Passive / 0 cost"}
    >
      <span
        aria-hidden="true"
        className="absolute h-[17px] w-[17px] rotate-45 rounded-[2.5px] border transition-colors"
        style={
          isTinted
            ? {
                borderColor: `color-mix(in srgb, ${accent} 58%, transparent)`,
                backgroundColor: `color-mix(in srgb, ${accent} 14%, var(--bg-elevated))`,
              }
            : hasCost
            ? {
                borderColor: "var(--border-strong)",
                backgroundColor: "var(--bg-elevated)",
              }
            : {
                borderColor: "var(--border-hairline)",
                backgroundColor: "var(--bg-sidebar)",
              }
        }
      />
      <span
        className={cn(
          "tabular-nums-ui relative z-10 font-semibold leading-none",
          hasCost ? "text-[11px]" : "text-[10px] text-[var(--text-muted)]"
        )}
        style={
          isTinted
            ? { color: accent }
            : hasCost
            ? { color: "var(--text-primary)" }
            : undefined
        }
      >
        {hasCost ? cost : "—"}
      </span>
    </span>
  );
}

function AwakenerBuildStudio({
  entry,
  direction,
  returnTab,
  pagerIndex,
  pagerTotal,
  onPrev,
  onNext,
  onBack,
}: {
  entry: AwakenerEntry;
  direction: 1 | -1;
  returnTab: MorimensSubTab;
  pagerIndex: number;
  pagerTotal: number;
  onPrev: () => void;
  onNext: () => void;
  onBack: () => void;
}) {
  const { enableAnimations, showDitherTextures } = useVisualPrefs();
  const unit = entry.unit;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        onBack();
      } else if (e.key === "ArrowLeft" && pagerTotal > 1) {
        e.preventDefault();
        onPrev();
      } else if (e.key === "ArrowRight" && pagerTotal > 1) {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onBack, onPrev, onNext, pagerTotal]);

  const realm = getRealmPalette(unit.realm);
  const rarity = formatRarityTone(unit.rarity);
  const heroPortrait = unit.image_url || unit.mini_url;
  const inspectorFraming = getMorimensPortraitFraming(unit, "inspector");
  const exaltCards = useMemo(
    () => unit.cards.filter((c) => classifyCard(c) === "exalt"),
    [unit.cards]
  );
  const deckCards = useMemo(
    () => unit.cards.filter((c) => classifyCard(c) !== "exalt"),
    [unit.cards]
  );
  const detailedDeckCards = useMemo(
    () => deckCards.filter((c) => Boolean(c.desc && c.desc.trim().length > 0)),
    [deckCards]
  );
  const compactDeckCards = useMemo(
    () => deckCards.filter((c) => !c.desc || c.desc.trim().length === 0),
    [deckCards]
  );
  const orderedTalents = useMemo(() => sortAwakenerTalents(unit.talents), [unit.talents]);
  const optionalGear = useMemo(() => getAwakenerOptionalGear(unit), [unit]);
  const buildSummaryText = useMemo(() => buildAwakenerSummaryText(unit), [unit]);

  return (
    <section aria-label={`${unit.name} deck and build studio`} className="pt-0.5">
      {/* Top Studio Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/[0.07]">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md px-2 -ml-2 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:bg-white/[0.05] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
            <span>
              {returnTab === "awakeners" ? "Back to Awakeners" : "Back to Summary"}
            </span>
          </button>

          <span aria-hidden="true" className="h-4 w-px shrink-0 bg-white/[0.09]" />

          <h2 className="font-display text-[20px] font-semibold tracking-[-0.02em] leading-none text-[var(--text-primary)] truncate">
            {unit.name}
          </h2>

          <div className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: realm.cssVar }}
              />
              <span className="font-medium" style={{ color: realm.cssVar }}>
                {unit.realm}
              </span>
            </span>
            {unit.role && (
              <>
                <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                  ·
                </span>
                <span>{unit.role}</span>
              </>
            )}
            <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
              ·
            </span>
            <span className="font-medium" style={{ color: rarity.adaptiveColor }}>
              {unit.rarity || "SSR"}
            </span>
            <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
              ·
            </span>
            <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
              Lv. {unit.level}
            </span>
            <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
              ·
            </span>
            <EnlightenmentPips
              unlocked={unit.enlight_unlocked}
              total={unit.enlight_total}
              potency={unit.potency_level}
              color={realm.cssVar}
              compact
            />
          </div>
        </div>

        <InspectorPagerControls
          index={pagerIndex}
          total={pagerTotal}
          onPrev={onPrev}
          onNext={onNext}
          buildSummaryText={buildSummaryText}
        />
      </div>

      {/* Full-Width 12-Col Editorial Studio Canvas: Portrait & Talents (3) | Skill Deck (5) | Enlightenment (4) */}
      <div className="mt-4 surface-card-lifted rounded-2xl border border-white/[0.07] overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[500px]">
        {/* Left Rail — Full-Bleed Awakener Portrait + Hairline Talents (+ Wheel & Covenant if present) */}
        <div className="lg:col-span-3 flex flex-col divide-y divide-white/[0.06] bg-[var(--bg-notes-card)]">
          {/* Full-Bleed Portrait Plate with Overlapped Directional Slide — Proportioned 3:4 so Awakener face & upper art stay centered above Talents */}
          <div
            className="relative aspect-[3/4] max-h-[340px] w-full shrink-0 overflow-hidden transition-[background] duration-300"
            style={{
              background: `radial-gradient(circle at 48% 28%, color-mix(in srgb, ${realm.bright} 24%, transparent), var(--bg-notes-card) 76%)`,
            }}
          >
            {/* Subtle occult corner hairlines */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-3 z-30 h-2.5 w-2.5 border-l border-t"
              style={{ borderColor: `${realm.bright}66` }}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-3 top-3 z-30 h-2.5 w-2.5 border-r border-t"
              style={{ borderColor: `${realm.bright}66` }}
            />

            <AnimatePresence initial={false} custom={direction}>
              <motion.div
                key={entry.key}
                custom={direction}
                initial={
                  enableAnimations
                    ? { opacity: 0, x: direction * 28, scale: 1.035 }
                    : false
                }
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={
                  enableAnimations
                    ? { opacity: 0, x: direction * -22, scale: 0.975 }
                    : undefined
                }
                transition={enableAnimations ? deckSpring : instantTransition}
                className="absolute inset-0 z-10"
              >
                {heroPortrait && (
                  <div
                    className="h-full w-full"
                    style={
                      inspectorFraming.scale > 1.005
                        ? {
                            transform: `scale(${inspectorFraming.scale})`,
                            transformOrigin: inspectorFraming.transformOrigin,
                          }
                        : undefined
                    }
                  >
                    <PortraitFrame
                      src={heroPortrait}
                      fallbackSrc={unit.mini_url}
                      alt={unit.name}
                      variant="bust"
                      scrim={false}
                      focalPosition={inspectorFraming.focalPosition}
                      accentColor={realm.bright}
                      className="!absolute inset-0 h-full w-full !bg-transparent"
                    />
                  </div>
                )}
              </motion.div>
            </AnimatePresence>

            {/* Soft bottom fade into rail surface */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-28"
              style={{
                background:
                  "linear-gradient(to top, var(--bg-notes-card) 0%, color-mix(in srgb, var(--bg-notes-card) 74%, transparent) 42%, transparent 100%)",
              }}
            />

            {/* Bottom editorial poster footer */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex items-end justify-between gap-2 px-4 pb-3.5 select-none">
              <div className="min-w-0">
                <div className="text-[10.5px] font-medium text-[var(--text-muted)]">
                  <span style={{ color: rarity.text }}>{unit.rarity || "SSR"}</span>
                  <span aria-hidden="true" className="mx-1.5 opacity-55">
                    ·
                  </span>
                  <span>{entry.label}</span>
                </div>
                <div className="font-display tabular-nums-ui mt-0.5 text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
                  Lv. {unit.level}
                </div>
              </div>
              <EnlightenmentPips
                unlocked={unit.enlight_unlocked}
                total={unit.enlight_total}
                potency={unit.potency_level}
                color={realm.bright}
                onPhoto
                compact
              />
            </div>
          </div>

          {/* Hairline Talents Rail (Unique / Madness / Soulforge / Gnosis) */}
          {orderedTalents.length > 0 && (
            <div className="px-4 py-3.5">
              <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-subtle)]">
                <span>Talents</span>
                <span className="tabular-nums-ui">{orderedTalents.length}</span>
              </div>
              <div className="mt-2.5 grid grid-cols-2 border-t border-white/[0.06]">
                {orderedTalents.map((t, idx) => (
                  <div
                    key={t.kind}
                    className={cn(
                      "py-2 min-w-0",
                      idx % 2 === 0 ? "pr-3 border-r border-white/[0.06]" : "pl-3",
                      idx >= 2 && "border-t border-white/[0.06]"
                    )}
                  >
                    <div className="text-[10.5px] text-[var(--text-subtle)] truncate">
                      {formatTalentKind(t.kind)}
                    </div>
                    <div className="font-display tabular-nums-ui mt-0.5 text-[15px] font-semibold leading-tight text-[var(--text-primary)]">
                      Lv. {t.level}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Optional Wheel of Destiny & Covenant Hairline Rail */}
          {(optionalGear.wheel || optionalGear.covenant) && (
            <div className="px-4 py-3 space-y-2 text-[11.5px]">
              {optionalGear.wheel && (
                <div className="min-w-0">
                  <div className="text-[10.5px] text-[var(--text-subtle)]">
                    Wheel of Destiny
                  </div>
                  <div className="mt-0.5 flex items-baseline justify-between gap-2">
                    <span className="font-medium text-[var(--text-primary)] truncate">
                      {optionalGear.wheel.name}
                    </span>
                    {optionalGear.wheel.enlightenment !== undefined && (
                      <span className="tabular-nums-ui shrink-0 text-[11px] font-semibold text-[#efd28d]">
                        +{optionalGear.wheel.enlightenment}
                      </span>
                    )}
                  </div>
                </div>
              )}
              {optionalGear.covenant && (
                <div className="min-w-0">
                  <div className="text-[10.5px] text-[var(--text-subtle)]">
                    Covenant
                  </div>
                  <div className="mt-0.5 font-medium text-[var(--text-secondary)] truncate">
                    {optionalGear.covenant.name}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Center Column — Editorial Skill Deck (Warm Gold Aliemus Exalt + Hairline 2-Col Card List) */}
        <motion.div
          key={`studio-deck-${entry.key}`}
          initial={enableAnimations ? { opacity: 0, x: direction * 12 } : false}
          animate={{ opacity: 1, x: 0 }}
          transition={
            enableAnimations
              ? { duration: 0.22, ease: gentleEase }
              : instantTransition
          }
          className={cn(
            "lg:col-span-5 relative z-10 flex flex-col divide-y divide-white/[0.06] lg:border-l lg:border-white/[0.06] overflow-hidden",
            showDitherTextures && "surface-dot-grid"
          )}
        >
          <ProfileDitherOverlay
            className="right-0 top-0 h-24 w-48 max-w-[48%] opacity-[0.20]"
            style={{
              maskImage: CORNER_DITHER_TR_MASK,
              WebkitMaskImage: CORNER_DITHER_TR_MASK,
              backgroundPosition: hashProfileDitherOffset(`studio-deck:${unit.id}`),
            }}
          />

          <div className="relative z-10 flex items-center justify-between gap-2 px-5 py-3">
            <span className="text-[12px] font-medium text-[var(--text-secondary)]">
              Skill deck
            </span>
            <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
              {unit.cards.length} {unit.cards.length === 1 ? "card" : "cards"}
            </span>
          </div>

          {unit.cards.length === 0 ? (
            <div className="relative z-10 px-5 py-6 text-[12px] text-[var(--text-muted)]">
              No skill deck cards returned for this Awakener.
            </div>
          ) : (
            <>
              {/* Rouse / Exalt Highlight Band — Clean Warm Gold Aliemus Header (No Box-in-Box Border) */}
              {exaltCards.map((card, idx) => (
                <div
                  key={`exalt-${card.name}-${idx}`}
                  className="relative z-10 px-5 py-3.5"
                  style={{
                    background: `linear-gradient(125deg, rgba(239, 210, 141, 0.11) 0%, color-mix(in srgb, ${realm.cssVar} 6%, transparent) 52%, transparent 100%)`,
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                      <span className="tabular-nums-ui inline-flex shrink-0 items-center gap-1.5 text-[11px] font-semibold tracking-wide text-[#efd28d]">
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 rotate-45 rounded-[0.5px] bg-[#efd28d]"
                        />
                        <span>{card.cost} Aliemus</span>
                      </span>
                      <span aria-hidden="true" className="text-[var(--text-subtle)]/55">
                        ·
                      </span>
                      <span className="font-display truncate text-[15px] font-semibold text-[var(--text-primary)]">
                        {card.name}
                      </span>
                    </div>
                    <span className="tabular-nums-ui shrink-0 text-[11px] font-medium text-[#efd28d]/90">
                      Exalt · Lv. {card.level}
                    </span>
                  </div>

                  {card.desc && card.desc.trim().length > 0 && (
                    <p className="mt-2 text-[12px] leading-[1.55] text-[var(--text-secondary)]">
                      {card.desc}
                    </p>
                  )}
                </div>
              ))}

              {/* Hairline Skill Card Grid — Basic Cards Side-by-Side (2-Col), Non-Basic Full Width */}
              {detailedDeckCards.length > 0 && (
                <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 flex-1">
                  {(() => {
                    let curRow = 0;
                    let curCol = 0;
                    return detailedDeckCards.map((card, idx) => {
                      const kind = classifyCard(card);
                      const isBasic = kind === "basic";
                      const nextIsBasic =
                        idx + 1 < detailedDeckCards.length &&
                        classifyCard(detailedDeckCards[idx + 1]) === "basic";
                      const isFullWidth =
                        !isBasic || (curCol === 0 && !nextIsBasic);

                      if (isFullWidth && curCol === 1) {
                        curRow += 1;
                        curCol = 0;
                      }

                      const itemRow = curRow;
                      const itemCol = curCol;

                      if (isFullWidth) {
                        curRow += 1;
                        curCol = 0;
                      } else if (curCol === 0) {
                        curCol = 1;
                      } else {
                        curRow += 1;
                        curCol = 0;
                      }

                      return (
                        <div
                          key={`card-${card.name}-${idx}`}
                          className={cn(
                            "flex flex-col px-4 py-3 border-white/[0.06]",
                            isFullWidth && "sm:col-span-2",
                            !isFullWidth && itemCol === 0 && "sm:border-r",
                            idx > 0 && "border-t",
                            itemRow === 0 ? "sm:border-t-0" : "sm:border-t"
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <ArithmeticaCostBadge
                                cost={card.cost}
                                accent={realm.cssVar}
                                isBasic={isBasic}
                              />
                              <span
                                className={cn(
                                  "text-[12.5px] font-medium text-[var(--text-primary)]",
                                  isFullWidth ? "leading-snug" : "truncate"
                                )}
                              >
                                {card.name}
                              </span>
                            </div>
                            <span className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--text-muted)] pt-0.5">
                              Lv. {card.level}
                            </span>
                          </div>
                          <p className="mt-2 text-[11.5px] leading-[1.52] text-[var(--text-secondary)]">
                            {card.desc}
                          </p>
                        </div>
                      );
                    });
                  })()}
                </div>
              )}

              {/* Compact Passives & Tokens Hairline Band (cards without descriptions) */}
              {compactDeckCards.length > 0 && (
                <div className="relative z-10 px-5 py-3 space-y-1.5">
                  <div className="text-[10.5px] font-medium text-[var(--text-subtle)]">
                    Passives &amp; tokens
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 divide-y sm:divide-y-0 divide-white/[0.05]">
                    {compactDeckCards.map((card, idx) => {
                      const kind = classifyCard(card);
                      return (
                        <div
                          key={`compact-${card.name}-${idx}`}
                          className="flex items-center justify-between gap-2 py-1.5"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <ArithmeticaCostBadge
                              cost={card.cost}
                              accent={realm.cssVar}
                              isBasic={kind === "basic"}
                            />
                            <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                              {card.name}
                            </span>
                          </div>
                          <span className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--text-muted)]">
                            Lv. {card.level}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </motion.div>

        {/* Right Rail — Enlightenment (E1–E3 / Over-Exalt) Tarot Spine */}
        <motion.div
          key={`studio-enlight-${entry.key}`}
          initial={enableAnimations ? { opacity: 0, x: direction * 12 } : false}
          animate={{ opacity: 1, x: 0 }}
          transition={
            enableAnimations
              ? { duration: 0.22, ease: gentleEase }
              : instantTransition
          }
          className="lg:col-span-4 relative z-10 flex flex-col divide-y divide-white/[0.06] lg:border-l lg:border-white/[0.06] overflow-hidden"
        >
          <AsciiHalftoneAccent
            variant="corner"
            className="absolute right-4 bottom-3 hidden sm:block text-right opacity-75"
          />

          <div className="relative z-10 flex items-center justify-between gap-2 px-5 py-3">
            <span className="text-[12px] font-medium text-[var(--text-secondary)]">
              Enlightenment
            </span>
            <div className="flex items-center gap-2">
              <EnlightenmentPips
                unlocked={unit.enlight_unlocked}
                total={unit.enlight_total}
                potency={unit.potency_level}
                color={realm.cssVar}
                compact
              />
              {unit.enlight_total > 0 && (
                <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                  {unit.enlight_unlocked}/{unit.enlight_total}
                </span>
              )}
            </div>
          </div>

          <div className="relative z-10 flex-1 px-5 py-3.5">
            {unit.enlightenment.length > 0 ? (
              <div className="relative pl-5">
                {/* Continuous vertical tarot rail */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-[4.5px] top-2 bottom-2 w-px bg-white/[0.08]"
                />
                <div className="divide-y divide-white/[0.05]">
                  {unit.enlightenment.map((node, idx) => {
                    const isOverNode = idx >= 3;
                    const pipColor = isOverNode ? "#efd28d" : realm.cssVar;
                    return (
                      <div
                        key={`${node.name}-${idx}`}
                        className="relative py-2.5 first:pt-0.5 last:pb-0.5"
                      >
                        {/* Diamond pip marker */}
                        <span
                          aria-hidden="true"
                          className="absolute -left-[20px] top-[7px] h-[9px] w-[9px] rotate-45 rounded-[1.5px]"
                          style={
                            node.unlocked
                              ? {
                                  backgroundColor: pipColor,
                                  boxShadow: `0 0 0 3px color-mix(in srgb, ${pipColor} 20%, transparent)`,
                                }
                              : {
                                  backgroundColor: "var(--bg-notes-card)",
                                  border: "1.5px solid var(--border-strong)",
                                }
                          }
                        />
                        <div className="flex items-baseline justify-between gap-2">
                          <span
                            className={cn(
                              "text-[12.5px] leading-snug",
                              node.unlocked
                                ? "font-semibold text-[var(--text-primary)]"
                                : "font-medium text-[var(--text-muted)]"
                            )}
                          >
                            {node.name}
                          </span>
                          <span
                            className={cn(
                              "tabular-nums-ui shrink-0 text-[10.5px] font-medium",
                              node.unlocked
                                ? isOverNode
                                  ? "text-[#efd28d]"
                                  : "text-[var(--tone-success)]"
                                : "text-[var(--text-subtle)]"
                            )}
                          >
                            {node.unlocked ? "Unlocked" : "Dormant"}
                          </span>
                        </div>
                        {node.desc && (
                          <p
                            className={cn(
                              "mt-1 text-[11.5px] leading-[1.55]",
                              node.unlocked
                                ? "text-[var(--text-secondary)]"
                                : "text-[var(--text-subtle)]"
                            )}
                          >
                            {node.desc}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="py-3 text-[12px] text-[var(--text-muted)]">
                No Enlightenment nodes returned for this Awakener.
              </div>
            )}
          </div>

          {/* Over-Exalt Potency Footer when Potency > 3 */}
          {unit.potency_level > 3 && (
            <div className="relative z-10 flex items-center justify-between gap-2 px-5 py-2.5 text-[11.5px]">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#efd28d]">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rotate-45 rounded-[0.5px] bg-[#efd28d]"
                />
                <span>Over-Exalt active</span>
              </span>
              <span className="tabular-nums-ui font-semibold text-[#efd28d]">
                Potency +{unit.potency_level}
              </span>
            </div>
          )}
        </motion.div>
      </div>
    </section>
  );
}

/* ===========================
   4. ATMOSPHERIC CHALLENGE CYCLE CARD
=========================== */

function ChallengeCard({
  challenge,
  expanded,
  onToggle,
}: {
  challenge: MorimensChallengeCycle;
  expanded: boolean;
  onToggle: () => void;
}) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const endUnix =
    challenge.end_time > 0
      ? challenge.end_time
      : challenge.ends_in > 0
      ? Math.floor(Date.now() / 1000) + challenge.ends_in
      : 0;
  const timer = formatEndgameCountdown(endUnix);
  const cleared = Boolean(challenge.latest_score && challenge.latest_score > 0);
  const modeAccent = getChallengeAccent(challenge.id);
  const hasDetails =
    challenge.stages.length > 0 || challenge.latest_team.length > 0;
  const scoreRatio =
    challenge.career_best &&
    challenge.career_best > 0 &&
    challenge.latest_score !== null &&
    challenge.latest_score > 0
      ? Math.min(100, Math.round((challenge.latest_score / challenge.career_best) * 100))
      : null;

  const challengeSubtitle = getDistinctSubtitle(challenge.name, challenge.subtitle);

  return (
    <div
      style={
        expanded
          ? getSelectedCardStyle(modeAccent.cssVar, { topTint: true })
          : undefined
      }
      className={cn(
        "surface-card relative rounded-2xl border border-white/[0.07] overflow-hidden flex flex-col transition-[border-color,background-color,box-shadow] duration-150",
        showDitherTextures && "surface-dot-grid"
      )}
    >
      <ProfileDitherOverlay
        className="right-0 bottom-0 h-20 w-36 max-w-[55%] opacity-[0.16]"
        style={{
          maskImage: CORNER_DITHER_BR_MASK,
          WebkitMaskImage: CORNER_DITHER_BR_MASK,
          backgroundPosition: hashProfileDitherOffset(`morimens-ch:${challenge.id}`),
        }}
      />
      <div className="relative z-10 p-4 flex flex-col gap-3">
        {/* Title + reset pill */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">
              {challenge.name}
            </div>
            {challengeSubtitle && (
              <div className="mt-0.5 text-[11px] text-[var(--text-subtle)] truncate">
                {challengeSubtitle}
              </div>
            )}
          </div>
          <EndgameResetPill
            label={timer.label}
            tier={timer.tier}
            cleared={cleared}
            expanded={expanded}
          />
        </div>

        {/* Hero Best Score + Latest vs Best gauge */}
        <div className="space-y-2">
          {challenge.career_best !== null || challenge.latest_score !== null ? (
            <div className="flex items-baseline justify-between gap-2">
              {challenge.career_best !== null ? (
                <div>
                  <div className="text-[11px] font-medium text-[var(--text-subtle)]">
                    Career best
                  </div>
                  <div
                    className="font-display tabular-nums-ui mt-0.5 text-[25px] font-semibold leading-none tracking-[-0.03em]"
                    style={{ color: modeAccent.cssVar }}
                  >
                    <DossierMetricValue
                      value={
                        challenge.id === "railway"
                          ? `Lv. ${challenge.career_best}`
                          : challenge.career_best
                      }
                    />
                  </div>
                </div>
              ) : (
                <div className="text-[11.5px] text-[var(--text-muted)]">
                  No career best recorded
                </div>
              )}

              {challenge.latest_score !== null && (
                <div className="tabular-nums-ui text-right text-[11.5px] text-[var(--text-muted)]">
                  <div>{challenge.latest_label || "Latest"}</div>
                  <div className="font-medium text-[var(--text-primary)]">
                    <DossierMetricValue value={challenge.latest_score} />
                    {challenge.latest_stages ? ` (${challenge.latest_stages} zones)` : ""}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="text-[12px] text-[var(--text-muted)]">
              No clears recorded yet
            </div>
          )}

          {scoreRatio !== null && (
            <DotMatrixBar
              percent={scoreRatio}
              color={modeAccent.cssVar}
              size="xs"
              simpleHeightClass="h-1"
              ariaLabel={`${challenge.name} latest vs best`}
            />
          )}
        </div>
      </div>

      {/* Footer toggle (never stretches sibling cards — opens full-width horizontal drawer below) */}
      {hasDetails && (
        <motion.button
          type="button"
          whileTap={enableAnimations ? { scale: 0.985 } : undefined}
          transition={snappySpring}
          aria-expanded={expanded}
          onClick={onToggle}
          className={cn(
            "relative z-10 mt-auto flex w-full items-center justify-between border-t border-white/[0.06] px-4 py-2 text-[11px] transition-colors",
            expanded
              ? "bg-[var(--bg-hover)]/65 font-medium text-[var(--text-primary)]"
              : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          )}
        >
          <span>
            {challenge.stages.length > 0
              ? `${challenge.stages.length} recorded clear${challenge.stages.length === 1 ? "" : "s"}`
              : "Latest team"}
          </span>
          <ChevronDown
            aria-hidden="true"
            style={expanded ? { color: modeAccent.cssVar } : undefined}
            className={cn(
              "h-3 w-3 transition-transform duration-200 ease-[var(--ease-out)]",
              expanded ? "rotate-180" : ""
            )}
          />
        </motion.button>
      )}
    </div>
  );
}

function ChallengeClearDrawer({
  challenge,
  rosterMap,
  teamAvatars,
  onClose,
}: {
  challenge: MorimensChallengeCycle;
  rosterMap: Map<string, MorimensAwakener>;
  teamAvatars?: Record<string, string>;
  onClose: () => void;
}) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const modeAccent = getChallengeAccent(challenge.id);
  const toSquadMembers = (names: string[]): EndgameSquadMember[] =>
    names.map((name) => {
      const key = name.trim().toLowerCase();
      const match = rosterMap.get(key);
      const iconUrl = match?.mini_url || teamAvatars?.[key] || match?.image_url || null;
      const accentColor = match
        ? getRealmPalette(match.realm).cssVar
        : modeAccent.cssVar;
      return {
        name,
        iconUrl,
        accentColor,
      };
    });

  return (
    <div
      className={cn(
        "surface-card-lifted rounded-2xl border border-white/[0.07] overflow-hidden",
        showDitherTextures && "surface-dot-grid"
      )}
    >
      <div className="relative z-10 flex items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: modeAccent.cssVar }}
          />
          <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
            {challenge.name} —{" "}
            {challenge.stages.length > 0
              ? `${challenge.stages.length} recorded clear${challenge.stages.length === 1 ? "" : "s"}`
              : "Latest team"}
          </span>
        </div>
        <motion.button
          type="button"
          whileTap={enableAnimations ? { scale: 0.96 } : undefined}
          transition={snappySpring}
          onClick={onClose}
          className="inline-flex h-6 items-center gap-1 rounded-md border border-transparent px-2 text-[11px] text-[var(--text-muted)] transition-colors hover:border-white/[0.06] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <X aria-hidden="true" className="h-3 w-3" />
          <span>Hide</span>
        </motion.button>
      </div>

      {challenge.stages.length > 0 ? (
        <div
          className={cn(
            "relative z-10",
            challenge.stages.length === 3
              ? "grid grid-cols-1 md:grid-cols-3 gap-3 bg-[var(--bg-recessed)] p-3.5"
              : challenge.stages.length === 1
              ? "grid grid-cols-1 bg-[var(--bg-recessed)] p-3.5"
              : "grid grid-cols-1 md:grid-cols-2 gap-px bg-[var(--border-hairline)]"
          )}
        >
          {challenge.stages.map((st, idx) => (
            <div
              key={`${st.name}-${idx}`}
              className={cn(
                "bg-[var(--bg-surface)] p-3.5 space-y-2.5",
                (challenge.stages.length === 3 || challenge.stages.length === 1) &&
                  "rounded-xl border border-white/[0.06]"
              )}
            >
              <div className="flex items-baseline justify-between gap-2 text-[12px]">
                <div className="flex items-baseline gap-1.5 min-w-0">
                  <span className="font-medium text-[var(--text-primary)] truncate">
                    {st.name}
                  </span>
                  {st.rec_level !== null && st.rec_level > 0 && (
                    <span className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--text-subtle)]">
                      Lv. {st.rec_level}
                    </span>
                  )}
                </div>
                <span
                  className="tabular-nums-ui shrink-0 font-semibold"
                  style={{ color: modeAccent.cssVar }}
                >
                  {st.score.toLocaleString()} pts
                </span>
              </div>
              {st.keeper_skill && (
                <div className="flex items-baseline gap-1.5 text-[11px] text-[var(--text-muted)]">
                  <span className="text-[var(--text-subtle)]">Posse</span>
                  <span aria-hidden="true" className="text-[var(--text-subtle)]/70">
                    ·
                  </span>
                  <span className="font-medium text-[var(--text-secondary)]">
                    {st.keeper_skill}
                  </span>
                </div>
              )}
              {st.team.length > 0 && (
                <EndgameSquadStrip
                  members={toSquadMembers(st.team)}
                  layout={challenge.stages.length === 3 ? "row" : "tile"}
                  columns={4}
                  compact
                />
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 bg-[var(--bg-canvas)]/26 px-4 py-3">
          <div className="flex-1 min-w-[260px]">
            <EndgameSquadStrip
              members={toSquadMembers(challenge.latest_team)}
              columns={4}
              compact
            />
          </div>
          {challenge.keeper_skill && (
            <div className="flex items-baseline gap-1.5 text-[11px] text-[var(--text-muted)]">
              <span className="text-[var(--text-subtle)]">Posse</span>
              <span aria-hidden="true" className="text-[var(--text-subtle)]/70">
                ·
              </span>
              <span className="font-medium text-[var(--text-secondary)]">
                {challenge.keeper_skill}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ===========================
   5. CHRONICLE & CAREER LEDGER
=========================== */

function ChronicleCareerSection({ profile }: { profile: MorimensProfile }) {
  const { showDitherTextures } = useVisualPrefs();
  const hasTop = profile.stats.length > 0;
  const hasStory = profile.story.length > 0;
  const hasExtra = profile.extra_progress.length > 0;
  if (!hasTop && !hasStory && !hasExtra) return null;

  return (
    <section className="space-y-2.5">
      <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
        Chronicle &amp; career
      </h3>

      <div
        className={cn(
          "surface-card relative rounded-2xl border border-white/[0.07] overflow-hidden",
          showDitherTextures && "surface-dot-grid"
        )}
      >
        <ProfileDitherOverlay
          className="right-0 top-0 h-24 w-48 max-w-[45%] opacity-[0.18]"
          style={{
            maskImage: CORNER_DITHER_TR_MASK,
            WebkitMaskImage: CORNER_DITHER_TR_MASK,
            backgroundPosition: hashProfileDitherOffset(
              `morimens-chronicle:${profile.uid || profile.name}`
            ),
          }}
        />
        <AsciiHalftoneAccent
          variant="corner"
          className="absolute right-4 bottom-3 hidden sm:block text-right opacity-75"
        />
        {/* Top band: Unboxed 4-up Highlights */}
        {hasTop && (
          <div className="relative z-10 grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 divide-white/[0.06] bg-[var(--bg-canvas)]/18">
            {profile.stats.map((st, idx) => (
              <div
                key={st.key || st.label}
                className={cn(
                  "px-4 py-3.5",
                  idx >= 4 && "border-t border-white/[0.06]",
                  idx % 4 !== 0 && "sm:border-l sm:border-white/[0.06]"
                )}
              >
                <div className="font-display tabular-nums-ui text-[22px] font-semibold leading-tight tracking-[-0.025em] text-[var(--text-primary)]">
                  <DossierMetricValue value={st.value} />
                </div>
                <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                  {st.label}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Lower band: 12-Col Story Chapter Rail + 2-Col Editorial Career Ledger */}
        {(hasStory || hasExtra) && (
          <div
            className={cn(
              "relative z-10 grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.06]",
              hasTop ? "border-t border-white/[0.06]" : ""
            )}
          >
            {hasStory && (
              <div className={cn("p-4", hasExtra ? "lg:col-span-5" : "lg:col-span-12")}>
                <div className="mb-3 text-[12px] font-medium text-[var(--text-secondary)]">
                  Story progression
                </div>
                <div className="relative pl-4 space-y-3.5">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-[3px] top-1.5 bottom-1.5 w-px bg-[var(--border-hairline)]"
                  />
                  {profile.story.map((st) => (
                    <div key={st.key || st.label} className="relative">
                      <span
                        aria-hidden="true"
                        className="absolute -left-[16px] top-[5px] h-[7px] w-[7px] rounded-full bg-[var(--tone-morimens)]"
                      />
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[11.5px] text-[var(--text-muted)]">
                          {st.label}
                        </span>
                        <span className="tabular-nums-ui text-[11px] font-semibold text-[var(--tone-morimens)]">
                          {st.code}
                        </span>
                      </div>
                      {st.stage && (
                        <div className="mt-0.5 text-[12.5px] text-[var(--text-primary)]">
                          {st.stage}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {hasExtra && (
              <div className={cn("p-4", hasStory ? "lg:col-span-7" : "lg:col-span-12")}>
                <div className="mb-2 text-[12px] font-medium text-[var(--text-secondary)]">
                  Career record
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
                  {profile.extra_progress.map((entry) => (
                    <div
                      key={entry.key}
                      className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] py-2"
                    >
                      <span className="text-[12px] text-[var(--text-muted)] truncate">
                        {entry.label}
                      </span>
                      <span
                        className={cn(
                          "tabular-nums-ui shrink-0 text-[12.5px]",
                          entry.value === 0
                            ? "font-normal text-[var(--text-muted)]"
                            : "font-medium text-[var(--text-primary)]"
                        )}
                      >
                        {entry.value.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/* ===========================
   5B. KEEPER OVERVIEW & D-ZONE STRIP (SUMMARY BAND 2)
=========================== */

function KeeperInvestmentSnapshot({
  profile,
  roster,
  accentColor,
  onOpenRoster,
}: {
  profile: MorimensProfile;
  roster: MorimensAwakener[];
  accentColor: string;
  onOpenRoster?: () => void;
}) {
  const { showDitherTextures } = useVisualPrefs();
  const e3Count = roster.filter((u) => getEffectiveEnlightenment(u) >= 3).length;
  const overExaltCount = roster.filter((u) => u.potency_level > 3).length;

  const wheelEntry =
    profile.stats.find((s) => /wheel|destiny|wod/i.test(`${s.key} ${s.label}`)) ??
    profile.extra_progress.find((s) => /wheel|destiny|wod/i.test(`${s.key} ${s.label}`)) ??
    null;

  const dTideChallenge =
    profile.challenges.find((c) => /dzone|tide/i.test(`${c.id} ${c.name}`)) ?? null;
  const dTideScore =
    dTideChallenge?.latest_score ?? dTideChallenge?.career_best ?? null;
  const dTideLabel =
    dTideChallenge?.period !== null && dTideChallenge?.period !== undefined
      ? `D-Zone Period #${dTideChallenge.period}`
      : dTideChallenge?.name || "D-Zone";
  const dTideSublabel =
    dTideChallenge?.latest_score !== null && dTideChallenge?.latest_score !== undefined
      ? dTideChallenge.latest_stages
        ? `${dTideChallenge.latest_label || "Latest"} · ${dTideChallenge.latest_stages} zones`
        : dTideChallenge.latest_label || "Latest cycle"
      : dTideChallenge?.career_best !== null && dTideChallenge?.career_best !== undefined
      ? "Career best"
      : null;

  const fourthCell =
    dTideScore !== null && dTideScore > 0
      ? {
          key: "dtide",
          label: dTideLabel,
          value: dTideScore,
          sub: dTideSublabel ?? undefined,
          accent: "var(--realm-chaos)",
        }
      : wheelEntry
      ? {
          key: "wheels",
          label: "Wheels of Destiny",
          value: wheelEntry.value,
          sub: wheelEntry.label !== "Wheels of Destiny" ? wheelEntry.label : undefined,
        }
      : {
          key: "visitors",
          label: "Profile visitors",
          value: profile.visitors,
          sub:
            profile.following > 0
              ? `${profile.following.toLocaleString()} following`
              : undefined,
        };

  const cells: Array<{
    key: string;
    label: string;
    value: number | string;
    sub?: string;
    accent?: string;
  }> = [
    {
      key: "owned",
      label: profile.collection_count > 0 ? "Collection score" : "Awakeners owned",
      value: profile.collection_count > 0 ? profile.collection_count : roster.length,
      sub:
        roster.length > 0 && profile.collection_count > roster.length
          ? `${roster.length} displayed`
          : undefined,
      accent: accentColor,
    },
    {
      key: "e3",
      label: "E3+ enlightened",
      value: e3Count,
      sub: roster.length > 0 ? `of ${roster.length} displayed` : undefined,
      accent: e3Count > 0 ? "var(--tone-morimens)" : undefined,
    },
    {
      key: "over-exalt",
      label: "Over-Exalt unlocked",
      value: overExaltCount,
      sub: overExaltCount > 0 ? "Potency +4 and above" : "None in displayed roster",
      accent: overExaltCount > 0 ? "#efd28d" : undefined,
    },
    fourthCell,
  ];

  return (
    <section aria-label="Keeper overview and D-Zone" className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
          Keeper overview &amp; D-Zone
        </h3>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[var(--text-muted)]">
          {profile.visitors > 0 && fourthCell.key !== "visitors" && (
            <span className="tabular-nums-ui">
              <span className="text-[var(--text-subtle)]">Visitors </span>
              <span className="font-medium text-[var(--text-secondary)]">
                {profile.visitors.toLocaleString()}
              </span>
            </span>
          )}
          {wheelEntry && fourthCell.key !== "wheels" && (
            <span className="tabular-nums-ui">
              <span className="text-[var(--text-subtle)]">Wheels </span>
              <span className="font-medium text-[var(--text-secondary)]">
                {wheelEntry.value.toLocaleString()}
              </span>
            </span>
          )}
          {onOpenRoster && roster.length > 0 && (
            <button
              type="button"
              onClick={onOpenRoster}
              className="btn-press inline-flex items-center gap-0.5 font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
            >
              <span>Full roster ({roster.length})</span>
              <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div
        className={cn(
          "surface-card relative overflow-hidden rounded-2xl border border-white/[0.07]",
          showDitherTextures && "surface-dot-grid"
        )}
      >
        <ProfileDitherOverlay
          className="right-0 bottom-0 h-20 w-44 max-w-[45%] opacity-[0.16]"
          style={{
            maskImage: CORNER_DITHER_BR_MASK,
            WebkitMaskImage: CORNER_DITHER_BR_MASK,
            backgroundPosition: hashProfileDitherOffset(
              `morimens-overview:${profile.uid || profile.name}`
            ),
          }}
        />
        <div className="relative z-10 grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06]">
          {cells.map((cell) => (
            <div key={cell.key} className="min-w-0 px-4 py-3.5">
              <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                {cell.label}
              </div>
              <div
                className="font-display tabular-nums-ui mt-1 text-[20px] font-semibold leading-none tracking-[-0.02em]"
                style={{ color: cell.accent || "var(--text-primary)" }}
              >
                <DossierMetricValue value={cell.value} />
              </div>
              {cell.sub && (
                <div className="tabular-nums-ui mt-1.5 text-[10.5px] text-[var(--text-muted)] truncate">
                  {cell.sub}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ===========================
   MAIN MORIMENS PROFILE VIEW
=========================== */

export function MorimensProfileView({
  notes,
  accountConnected = null,
  syncing,
  onConnectUid,
  onDisconnect,
  onRefresh,
}: {
  notes: MorimensNotesResponse | null;
  accountConnected?: boolean | null;
  syncing: boolean;
  onConnectUid: (uid: string) => Promise<void>;
  onDisconnect: () => Promise<void>;
  onRefresh: () => void;
}) {
  const { enableAnimations } = useVisualPrefs();
  const [subTab, setSubTab] = useState<MorimensSubTab>("summary");
  const tabDirection = useTabDirection(subTab, MORIMENS_TAB_ORDER);

  const [uidInput, setUidInput] = useState("");
  const [linking, setLinking] = useState(false);
  const [editingUid, setEditingUid] = useState(false);
  const [savedAccounts, setSavedAccounts] = useState<MorimensAccount[]>([]);
  const [activeStatusUid, setActiveStatusUid] = useState<string>("");

  const [spotlightKey, setSpotlightKey] = useState<string | null>(null);
  const [spotlightDir, setSpotlightDir] = useState<1 | -1>(1);
  const [studioKey, setStudioKey] = useState<string | null>(null);
  const [studioDir, setStudioDir] = useState<1 | -1>(1);
  const [returnTab, setReturnTab] = useState<MorimensSubTab>("summary");

  const [expandedChallengeId, setExpandedChallengeId] = useState<string | null>(null);
  const [rosterSearch, setRosterSearch] = useState("");
  const [selectedRealms, setSelectedRealms] = useState<string[]>([]);
  const [selectedEnlights, setSelectedEnlights] = useState<string[]>([]);
  const [rosterSort, setRosterSort] = useState<MorimensSortKey>("level");

  const profile = notes?.profile ?? null;
  const connected = accountConnected === true || Boolean(notes?.connected);
  const showDisconnectedLinker =
    editingUid || (accountConnected === false && !connected && !syncing);

  const dossierAccent = useMemo(
    () =>
      getRealmPalette(
        (profile?.showcase ?? profile?.teams[0])?.realm ?? ""
      ).cssVar,
    [profile?.showcase, profile?.teams]
  );

  const applyMorimensStatus = useCallback((st: MorimensStatus) => {
    const nextAccounts =
      st.accounts && st.accounts.length > 0
        ? st.accounts
        : st.account
        ? [st.account]
        : [];
    setSavedAccounts(nextAccounts);
    setActiveStatusUid(st.account?.uid ?? "");
  }, []);

  useEffect(() => {
    let cancelled = false;
    getMorimensStatus()
      .then((st) => {
        if (!cancelled) {
          applyMorimensStatus(st);
        }
      })
      .catch(() => {
        // Non-fatal: profile header still renders cleanly from live notes
      });
    return () => {
      cancelled = true;
    };
  }, [
    connected,
    profile?.uid,
    profile?.name,
    profile?.level,
    profile?.avatar_url,
    applyMorimensStatus,
  ]);

  useEffect(() => {
    setSpotlightKey(null);
    setSpotlightDir(1);
    setStudioKey(null);
    setStudioDir(1);
    setReturnTab("summary");
    setExpandedChallengeId(null);
    setRosterSearch("");
    setSelectedRealms([]);
    setSelectedEnlights([]);
    setRosterSort("level");
    setSubTab("summary");
  }, [profile?.uid]);

  const displayAccounts = useMemo<MorimensAccount[]>(() => {
    if (!profile) return savedAccounts;
    const liveEntry: MorimensAccount = {
      uid: profile.uid,
      name: profile.name,
      level: profile.level,
      note: profile.note,
      avatar_url: profile.avatar_url,
    };
    if (savedAccounts.length === 0) {
      return [liveEntry];
    }
    let matched = false;
    const merged = savedAccounts.map((acc) => {
      if (acc.uid === profile.uid) {
        matched = true;
        return liveEntry;
      }
      return acc;
    });
    return matched ? merged : [liveEntry, ...merged];
  }, [savedAccounts, profile]);

  const handleLink = async () => {
    const trimmed = uidInput.trim();
    if (!trimmed) return;
    setLinking(true);
    try {
      await onConnectUid(trimmed);
      setUidInput("");
      setEditingUid(false);
      getMorimensStatus()
        .then(applyMorimensStatus)
        .catch(() => {});
    } finally {
      setLinking(false);
    }
  };

  const handleSelectProfile = useCallback(
    async (uid: string) => {
      if (!uid || uid === (profile?.uid ?? activeStatusUid)) return;
      try {
        const st = await selectMorimensUid(uid);
        applyMorimensStatus(st);
        halcyonToast.success("Switched Morimens profile", {
          category: "Profiles",
          description: st.account?.name
            ? `Now viewing Keeper ${st.account.name}.`
            : `Switched to saved UID ${formatMaskedUid(uid)}.`,
        });
        onRefresh();
      } catch (err) {
        halcyonToast.error("Could not switch Morimens profile", {
          category: "Profiles",
          description:
            err instanceof Error
              ? err.message
              : typeof err === "string"
              ? err
              : "Please try again.",
        });
      }
    },
    [profile?.uid, activeStatusUid, applyMorimensStatus, onRefresh]
  );

  const handleAddProfile = useCallback(
    async (rawUid: string): Promise<boolean> => {
      const trimmed = rawUid.trim();
      if (!trimmed) return false;
      try {
        const st = await saveMorimensUid(trimmed);
        applyMorimensStatus(st);
        halcyonToast.success("Added Morimens profile", {
          category: "Profiles",
          description: st.account?.name
            ? `Saved and switched to Keeper ${st.account.name}.`
            : "Saved Keeper UID via Eremora.",
        });
        onRefresh();
        return true;
      } catch (err) {
        halcyonToast.error("Could not add Morimens UID", {
          category: "Profiles",
          description:
            err instanceof Error
              ? err.message
              : typeof err === "string"
              ? err
              : "Check the UID or Eremora URL and try again.",
        });
        return false;
      }
    },
    [applyMorimensStatus, onRefresh]
  );

  const handleRemoveProfile = useCallback(
    async (uid: string) => {
      const target = displayAccounts.find((a) => a.uid === uid);
      const wasActive = uid === (profile?.uid ?? activeStatusUid);
      try {
        const st = await removeMorimensUid(uid);
        applyMorimensStatus(st);
        if (!st.connected) {
          await onDisconnect();
          return;
        }
        halcyonToast.info("Removed Morimens profile", {
          category: "Profiles",
          description: target?.name
            ? `Removed ${target.name} from saved profiles.`
            : `Removed UID ${formatMaskedUid(uid)}.`,
        });
        if (wasActive) {
          onRefresh();
        }
      } catch (err) {
        halcyonToast.error("Could not remove Morimens profile", {
          category: "Profiles",
          description:
            err instanceof Error
              ? err.message
              : typeof err === "string"
              ? err
              : "Please try again.",
        });
      }
    },
    [
      displayAccounts,
      profile?.uid,
      activeStatusUid,
      applyMorimensStatus,
      onDisconnect,
      onRefresh,
    ]
  );

  const handleDisconnectAll = useCallback(async () => {
    await onDisconnect();
    setSavedAccounts([]);
    setActiveStatusUid("");
  }, [onDisconnect]);

  const displayedAwakeners = useMemo<AwakenerEntry[]>(() => {
    const list: AwakenerEntry[] = [];
    if (profile?.showcase) {
      list.push({
        key: `showcase-${profile.showcase.id}`,
        label: "Showcase",
        isShowcase: true,
        unit: profile.showcase,
      });
    }
    if (profile?.teams) {
      profile.teams.forEach((unit, idx) => {
        list.push({
          key: `team-${idx}-${unit.id}`,
          label: `Team ${idx + 1}`,
          isShowcase: false,
          unit,
        });
      });
    }
    return list;
  }, [profile]);

  // Unique Awakeners for the full Awakeners Roster tab & investment metrics
  const uniqueRosterEntries = useMemo<AwakenerEntry[]>(() => {
    const seen = new Set<number>();
    const list: AwakenerEntry[] = [];
    for (const entry of displayedAwakeners) {
      if (seen.has(entry.unit.id)) continue;
      seen.add(entry.unit.id);
      list.push(entry);
    }
    return list;
  }, [displayedAwakeners]);

  const uniqueRosterUnits = useMemo(
    () => uniqueRosterEntries.map((e) => e.unit),
    [uniqueRosterEntries]
  );

  const rosterMap = useMemo(() => {
    const map = new Map<string, MorimensAwakener>();
    for (const entry of displayedAwakeners) {
      const k = entry.unit.name.trim().toLowerCase();
      if (!map.has(k)) map.set(k, entry.unit);
    }
    return map;
  }, [displayedAwakeners]);

  const showcaseEntry = displayedAwakeners.find((a) => a.isShowcase) ?? null;
  const teamEntries = displayedAwakeners.filter((a) => !a.isShowcase);

  // Featured Spotlight pool for Summary Band 1 (Showcase first + top 4 unique team Awakeners = 5-across selector)
  const spotlightEntries = useMemo<AwakenerEntry[]>(() => {
    const showcaseId = showcaseEntry?.unit.id ?? null;
    const candidates = teamEntries.filter(
      (e) => showcaseId === null || e.unit.id !== showcaseId
    );
    const seen = new Set<number>(showcaseId !== null ? [showcaseId] : []);
    const deduped: AwakenerEntry[] = [];
    for (const c of candidates) {
      if (seen.has(c.unit.id)) continue;
      seen.add(c.unit.id);
      deduped.push(c);
    }
    const sorted = [...deduped].sort((a, b) => {
      if (b.unit.level !== a.unit.level) return b.unit.level - a.unit.level;
      const eDiff =
        getEffectiveEnlightenment(b.unit) - getEffectiveEnlightenment(a.unit);
      if (eDiff !== 0) return eDiff;
      return getRarityRank(b.unit.rarity) - getRarityRank(a.unit.rarity);
    });
    const combined = showcaseEntry ? [showcaseEntry, ...sorted] : sorted;
    return combined.slice(0, 5);
  }, [teamEntries, showcaseEntry]);

  const activeSpotlightEntry = useMemo<AwakenerEntry | null>(() => {
    if (spotlightEntries.length === 0) return null;
    return (
      spotlightEntries.find((e) => e.key === spotlightKey) ?? spotlightEntries[0]
    );
  }, [spotlightEntries, spotlightKey]);

  const selectSpotlight = useCallback(
    (nextKey: string) => {
      const currentKey = activeSpotlightEntry?.key ?? spotlightEntries[0]?.key;
      if (!nextKey || nextKey === currentKey) return;
      const curIdx = spotlightEntries.findIndex((e) => e.key === currentKey);
      const nextIdx = spotlightEntries.findIndex((e) => e.key === nextKey);
      setSpotlightDir(nextIdx >= curIdx ? 1 : -1);
      setSpotlightKey(nextKey);
    },
    [spotlightEntries, activeSpotlightEntry?.key]
  );

  const toggleRealm = useCallback((id: string) => {
    setSelectedRealms((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const toggleEnlight = useCallback((id: string) => {
    setSelectedEnlights((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const clearRosterFilters = useCallback(() => {
    setRosterSearch("");
    setSelectedRealms([]);
    setSelectedEnlights([]);
  }, []);

  const hasActiveRosterFilters =
    rosterSearch.trim().length > 0 ||
    selectedRealms.length > 0 ||
    selectedEnlights.length > 0;

  const rosterFilterGroups = useMemo<RosterFilterGroup[]>(
    () => [
      {
        id: "realm",
        label: "Realm",
        options: MORIMENS_REALMS.map((realm) => ({
          id: realm,
          label: realm,
          accent: getRealmPalette(realm).cssVar,
        })),
        selected: selectedRealms,
        onToggle: toggleRealm,
        onClear: () => setSelectedRealms([]),
      },
      {
        id: "enlightenment",
        label: "Enlightenment",
        options: MORIMENS_ENLIGHT_OPTIONS.map((opt) => ({
          id: opt.id,
          label: opt.label,
          accent: "accent" in opt ? opt.accent : undefined,
        })),
        selected: selectedEnlights,
        onToggle: toggleEnlight,
        onClear: () => setSelectedEnlights([]),
      },
    ],
    [selectedRealms, selectedEnlights, toggleRealm, toggleEnlight]
  );

  const filteredRosterEntries = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    const filtered = uniqueRosterEntries.filter(({ unit }) => {
      if (
        selectedRealms.length > 0 &&
        !selectedRealms.some(
          (r) => unit.realm.trim().toLowerCase() === r.toLowerCase()
        )
      ) {
        return false;
      }
      if (
        selectedEnlights.length > 0 &&
        !selectedEnlights.some((bucket) => matchesEnlightFilter(unit, bucket))
      ) {
        return false;
      }
      if (
        q &&
        !unit.name.toLowerCase().includes(q) &&
        !unit.realm.toLowerCase().includes(q) &&
        !unit.role.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      switch (rosterSort) {
        case "enlightenment": {
          const potDiff = b.unit.potency_level - a.unit.potency_level;
          if (potDiff !== 0) return potDiff;
          const eDiff =
            getEffectiveEnlightenment(b.unit) - getEffectiveEnlightenment(a.unit);
          if (eDiff !== 0) return eDiff;
          return b.unit.level - a.unit.level;
        }
        case "rarity": {
          const rDiff = getRarityRank(b.unit.rarity) - getRarityRank(a.unit.rarity);
          if (rDiff !== 0) return rDiff;
          return b.unit.level - a.unit.level;
        }
        case "name":
          return a.unit.name.localeCompare(b.unit.name);
        case "level":
        default: {
          if (b.unit.level !== a.unit.level) return b.unit.level - a.unit.level;
          return b.unit.potency_level - a.unit.potency_level;
        }
      }
    });
  }, [
    uniqueRosterEntries,
    rosterSearch,
    selectedRealms,
    selectedEnlights,
    rosterSort,
  ]);

  /* ===========================
     FULL-BLEED BUILD STUDIO NAVIGATION
  =========================== */

  const openStudio = useCallback((key: string, fromTab: MorimensSubTab) => {
    setReturnTab(fromTab);
    setStudioDir(1);
    setStudioKey(key);
  }, []);

  const closeStudio = useCallback(() => {
    setStudioKey(null);
    setSubTab(returnTab);
  }, [returnTab]);

  const studioEntry = useMemo(
    () =>
      studioKey
        ? displayedAwakeners.find((a) => a.key === studioKey) ?? null
        : null,
    [displayedAwakeners, studioKey]
  );

  const studioNavList = useMemo<AwakenerEntry[]>(() => {
    const primary =
      returnTab === "awakeners" ? filteredRosterEntries : spotlightEntries;
    if (studioKey && primary.some((a) => a.key === studioKey)) {
      return primary;
    }
    return uniqueRosterEntries.length > 0 ? uniqueRosterEntries : spotlightEntries;
  }, [
    returnTab,
    filteredRosterEntries,
    spotlightEntries,
    studioKey,
    uniqueRosterEntries,
  ]);

  const studioNavIndex = useMemo(
    () =>
      studioKey ? studioNavList.findIndex((a) => a.key === studioKey) : -1,
    [studioNavList, studioKey]
  );

  const navigateStudio = useCallback(
    (delta: -1 | 1) => {
      if (studioNavList.length <= 1 || studioNavIndex < 0) return;
      const nextIdx =
        (studioNavIndex + delta + studioNavList.length) % studioNavList.length;
      const next = studioNavList[nextIdx];
      if (!next) return;
      setStudioDir(delta);
      setStudioKey(next.key);
      if (
        returnTab === "summary" &&
        spotlightEntries.some((e) => e.key === next.key)
      ) {
        setSpotlightDir(delta);
        setSpotlightKey(next.key);
      }
    },
    [studioNavList, studioNavIndex, returnTab, spotlightEntries]
  );

  const handlePrevStudio = useCallback(() => navigateStudio(-1), [navigateStudio]);
  const handleNextStudio = useCallback(() => navigateStudio(1), [navigateStudio]);

  const hasChronicle = Boolean(
    profile &&
      (profile.stats.length > 0 ||
        profile.story.length > 0 ||
        profile.extra_progress.length > 0)
  );

  const tabOptions = useMemo<readonly ProfileTabOption<MorimensSubTab>[]>(() => {
    const opts: ProfileTabOption<MorimensSubTab>[] = [
      { id: "summary", label: "Summary" },
      {
        id: "awakeners",
        label: "Awakeners",
        count: uniqueRosterEntries.length > 0 ? uniqueRosterEntries.length : undefined,
      },
    ];
    if (hasChronicle) {
      opts.push({ id: "chronicle", label: "Chronicle" });
    }
    return opts;
  }, [uniqueRosterEntries.length, hasChronicle]);

  // Zero-orphan challenge grid column layout
  const challengeGridCols = useMemo(() => {
    const n = profile?.challenges.length ?? 0;
    if (n <= 1) return "grid-cols-1";
    if (n === 2) return "grid-cols-1 md:grid-cols-2";
    if (n === 3) return "grid-cols-1 md:grid-cols-3";
    if (n === 4) return "grid-cols-1 sm:grid-cols-2";
    return "grid-cols-1 md:grid-cols-2 lg:grid-cols-3";
  }, [profile?.challenges.length]);

  return (
    <div className="mt-2 space-y-4 pb-6">
      {/* Inline UID Linker when disconnected or switching UID */}
      {showDisconnectedLinker && (
        <section className="surface-card-lifted rounded-2xl border border-white/[0.07] p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                {editingUid ? "Switch Morimens UID" : "Link your Morimens account"}
              </h2>
              <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                Enter your in-game UID or paste an{" "}
                <span className="font-mono-tech text-[var(--text-secondary)]">
                  eremora.com/u/&lt;uid&gt;
                </span>{" "}
                link to display your Awakeners, Enlightenment builds, career records, and D-Zone progress.
              </p>
            </div>
            {editingUid && (
              <button
                type="button"
                aria-label="Cancel switching UID"
                onClick={() => setEditingUid(false)}
                className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                title="Cancel"
              >
                <X aria-hidden="true" className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={uidInput}
              onChange={(e) => setUidInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleLink();
              }}
              aria-label="Morimens UID or Eremora URL"
              placeholder="e.g. 101498467 or https://eremora.com/u/101498467"
              className="font-mono-tech h-9 flex-1 min-w-[240px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] focus:border-[var(--border-strong)]"
            />
            <button
              type="button"
              disabled={linking || !uidInput.trim()}
              onClick={handleLink}
              className="btn-press btn-tactile inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[12.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
            >
              <Link2 aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{linking ? "Fetching…" : "Link UID"}</span>
            </button>
          </div>
        </section>
      )}

      {/* Error State when connected but Eremora fetch failed */}
      {connected && !profile && notes?.error && (
        <section className="surface-card rounded-2xl border border-white/[0.07] px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-[var(--tone-error)]">
              Could not sync Eremora profile
            </div>
            <div className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              {notes.error}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {displayAccounts.length > 0 && (
              <KeeperProfileSwapper
                activeUid={activeStatusUid}
                accounts={displayAccounts}
                accentColor={MORIMENS_ACCENT}
                syncing={syncing}
                onSelectProfile={handleSelectProfile}
                onAddProfile={handleAddProfile}
                onRemoveProfile={handleRemoveProfile}
              />
            )}
            <motion.button
              type="button"
              whileTap={enableAnimations ? { scale: 0.97 } : undefined}
              transition={snappySpring}
              disabled={syncing}
              onClick={onRefresh}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.06] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-primary)] transition-colors hover:border-white/[0.12] hover:bg-[var(--bg-hover)] disabled:opacity-40"
            >
              {syncing ? (
                <PixelLoader variant="verifying" size={12} />
              ) : (
                <RefreshCw aria-hidden="true" className="h-3 w-3" />
              )}
              <span>{syncing ? "Syncing…" : "Retry"}</span>
            </motion.button>
            <button
              type="button"
              onClick={() => setEditingUid(true)}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <span>Change UID</span>
            </button>
          </div>
        </section>
      )}

      {/* Loading state when connected & fetching first time */}
      {connected && !profile && !notes?.error && (
        <ProfileSkeleton endgameCols={3} rosterCols={4} />
      )}

      {/* Full Connected Occult-Editorial Keeper Dossier */}
      {profile && (
        <>
          <KeeperHeaderCard
            profile={profile}
            savedAccounts={displayAccounts}
            syncing={syncing}
            onSelectProfile={handleSelectProfile}
            onAddProfile={handleAddProfile}
            onRemoveProfile={handleRemoveProfile}
            onDisconnect={() => handleDisconnectAll()}
          />

          {/* Full-Bleed Morimens Build Studio OR Tabbed Profile Body (Fluid View Swap) */}
          <AnimatePresence mode="wait" initial={false}>
            {studioEntry ? (
              <motion.div
                key="morimens-build-studio"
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
                <AwakenerBuildStudio
                  entry={studioEntry}
                  direction={studioDir}
                  returnTab={returnTab}
                  pagerIndex={studioNavIndex >= 0 ? studioNavIndex : 0}
                  pagerTotal={studioNavIndex >= 0 ? studioNavList.length : 1}
                  onPrev={handlePrevStudio}
                  onNext={handleNextStudio}
                  onBack={closeStudio}
                />
              </motion.div>
            ) : (
              <motion.div
                key="morimens-tabbed-body"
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
                <ProfileTabs
                  value={subTab}
                  options={tabOptions}
                  onChange={(next) => {
                    setSubTab(next);
                  }}
                  accentColor={dossierAccent}
                />

                {/* TAB 1: SUMMARY */}
                {subTab === "summary" && (
                  <ProfileTabPanel
                    tabKey="morimens-summary"
                    direction={tabDirection}
                    className="space-y-5"
                  >
                    {/* BAND 1 — Full-Width Live Awakener Spotlight + Compact Selector Strip (Fits Cleanly Above the Fold) */}
                    {activeSpotlightEntry ? (
                      <LiveAwakenerSpotlight
                        entries={spotlightEntries}
                        activeEntry={activeSpotlightEntry}
                        direction={spotlightDir}
                        onSelectEntry={selectSpotlight}
                        onInspectStudio={(key) => openStudio(key, "summary")}
                      />
                    ) : (
                      <div className="surface-card rounded-2xl border border-white/[0.07] p-6 text-[12.5px] text-[var(--text-muted)]">
                        No Awakeners currently displayed on this Keeper profile.
                      </div>
                    )}

                    {/* BAND 2 — Hairline 4-Column Keeper Overview & D-Zone Strip */}
                    <KeeperInvestmentSnapshot
                      profile={profile}
                      roster={uniqueRosterUnits}
                      accentColor={dossierAccent}
                      onOpenRoster={
                        uniqueRosterEntries.length > 0
                          ? () => setSubTab("awakeners")
                          : undefined
                      }
                    />

                    {/* BAND 3 — Challenges & Cycles (D-Zone / Phantasmal Dive / Astral Reign) */}
                    {profile.challenges.length > 0 && (
                      <section className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                            Challenges &amp; cycles
                          </h3>
                          <button
                            type="button"
                            onClick={() =>
                              openExternal(`${profile.eremora_url}/challenges/dzone`)
                            }
                            className="btn-press inline-flex items-center gap-1 text-[11.5px] text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
                          >
                            <span>Full clear logs on Eremora</span>
                            <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
                          </button>
                        </div>

                        <div className={cn("grid gap-3 items-stretch", challengeGridCols)}>
                          {profile.challenges.map((ch) => (
                            <ChallengeCard
                              key={ch.id}
                              challenge={ch}
                              expanded={expandedChallengeId === ch.id}
                              onToggle={() =>
                                setExpandedChallengeId(
                                  expandedChallengeId === ch.id ? null : ch.id
                                )
                              }
                            />
                          ))}
                        </div>

                        <AnimatePresence initial={false}>
                          {(() => {
                            const activeChallenge = profile.challenges.find(
                              (c) =>
                                c.id === expandedChallengeId &&
                                (c.stages.length > 0 || c.latest_team.length > 0)
                            );
                            return activeChallenge ? (
                              <motion.div
                                key={activeChallenge.id}
                                variants={collapseRevealVariants}
                                initial={enableAnimations ? "initial" : false}
                                animate="animate"
                                exit={enableAnimations ? "exit" : undefined}
                                transition={
                                  enableAnimations ? undefined : instantTransition
                                }
                                className="overflow-hidden"
                              >
                                <ChallengeClearDrawer
                                  challenge={activeChallenge}
                                  rosterMap={rosterMap}
                                  teamAvatars={profile.team_avatars}
                                  onClose={() => setExpandedChallengeId(null)}
                                />
                              </motion.div>
                            ) : null;
                          })()}
                        </AnimatePresence>
                      </section>
                    )}
                  </ProfileTabPanel>
                )}

                {/* TAB 2: AWAKENERS ROSTER WITH UNIFIED MULTI-SELECT ROSTER TOOLBAR */}
                {subTab === "awakeners" && (
                  <ProfileTabPanel
                    tabKey="morimens-awakeners"
                    direction={tabDirection}
                    className="space-y-4"
                  >
                    <RosterToolbar
                      search={rosterSearch}
                      onSearchChange={setRosterSearch}
                      searchPlaceholder="Search Awakeners by name, realm, or role…"
                      sortValue={rosterSort}
                      sortOptions={MORIMENS_SORT_OPTIONS}
                      onSortChange={(val) => setRosterSort(val as MorimensSortKey)}
                      filterGroups={rosterFilterGroups}
                      totalCount={uniqueRosterEntries.length}
                      filteredCount={filteredRosterEntries.length}
                      itemLabel="Awakeners"
                      hasActiveFilters={hasActiveRosterFilters}
                      onClearAll={clearRosterFilters}
                    />

                    {filteredRosterEntries.length > 0 ? (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
                        {filteredRosterEntries.map((entry) => (
                          <TeamAwakenerCard
                            key={entry.key}
                            unit={entry.unit}
                            slotLabel={entry.isShowcase ? "Showcase" : entry.label}
                            isSelected={false}
                            onSelect={() => openStudio(entry.key, "awakeners")}
                          />
                        ))}
                      </div>
                    ) : (
                      <div className="surface-strip flex items-center justify-between rounded-xl px-4 py-4 text-[12px] text-[var(--text-muted)]">
                        <span>No Awakeners match the current filters.</span>
                        <button
                          type="button"
                          onClick={clearRosterFilters}
                          className="btn-press text-[var(--text-primary)] underline-offset-2 hover:underline"
                        >
                          Clear filters
                        </button>
                      </div>
                    )}
                  </ProfileTabPanel>
                )}

                {/* TAB 3: CHRONICLE & CAREER LEDGER */}
                {subTab === "chronicle" && hasChronicle && (
                  <ProfileTabPanel tabKey="morimens-chronicle" direction={tabDirection}>
                    <ChronicleCareerSection profile={profile} />
                  </ProfileTabPanel>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}

      {/* 5. Quiet Bottom Colophon Footnote (keeps above-the-fold focused on Keeper dossier) */}
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3 text-[11.5px] text-[var(--text-subtle)]">
        <span className="inline-flex items-center gap-2">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
          <span>
            Launcher &amp; profile viewer only — automated runners are disabled to respect Morimens&apos; anti-script policy.
          </span>
        </span>
        <button
          type="button"
          onClick={() => openExternal("https://eremora.com")}
          className="inline-flex items-center gap-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          <span>Read-only UID data via Eremora</span>
          <ExternalLink className="h-3 w-3" />
        </button>
      </footer>
    </div>
  );
}
