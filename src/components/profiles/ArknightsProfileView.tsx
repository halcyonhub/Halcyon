import { useMemo, useState } from "react";
import {
  Award,
  Building2,
  ChevronLeft,
  ChevronRight,
  Clock,
  GraduationCap,
  Package,
  Radio,
  Search,
  Shield,
  Users,
} from "../icons";
import { cn } from "../../lib/utils";
import { useLiveSecondClock } from "../../lib/liveStores";
import type {
  ArknightsDepotItem,
  ArknightsOperator,
  ArknightsProfile,
  ArknightsRecruitSlot,
} from "../../lib/tauri";
import { SegmentedControl } from "../SegmentedControl";
import {
  DossierHeaderShell,
  InspectorDrawer,
  PortraitFrame,
  ProfileTabPanel,
  ProgressionPips,
  SafeIcon,
  getArknightsRarityPalette,
  getInteractiveCardStyle,
  getSelectedCardStyle,
  useTabDirection,
} from "./ProfilePrimitives";

const AK_CLASSES = [
  "All",
  "Vanguard",
  "Guard",
  "Defender",
  "Sniper",
  "Caster",
  "Medic",
  "Supporter",
  "Specialist",
] as const;

type AkTab = "overview" | "base" | "roster" | "depot";
const AK_TAB_ORDER: readonly AkTab[] = ["overview", "base", "roster", "depot"];

type RosterSort = "investment" | "rarity" | "name";
type DepotCategory = "all" | "upgrade" | "chips_books" | "consumable" | "other";

const ROSTER_PAGE_SIZE = 30;
const DEPOT_PAGE_SIZE = 60;

function ditherPosition(seed: string | number): string {
  const s = String(seed);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const x = ((h >>> 0) * 73) % 240;
  const y = (((h >>> 16) ^ (h & 0xffff)) * 131) % 240;
  return `${x}px ${y}px`;
}

function formatDurationSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m ${String(r).padStart(2, "0")}s`;
  return `${r}s`;
}

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 100_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

function depotRarityAccent(rarity: number): string {
  if (rarity >= 5) return "var(--ak-6star)";
  if (rarity === 4) return "var(--ak-5star)";
  if (rarity === 3) return "var(--ak-4star)";
  return "var(--border-strong)";
}

function getIsThemeAccent(themeId: string, name: string): string {
  const id = themeId.toLowerCase();
  const label = name.toLowerCase();
  if (id === "rogue_1" || label.includes("is#2") || label.includes("phantom")) {
    return "#cf7474";
  }
  if (id === "rogue_2" || label.includes("is#3") || label.includes("mizuki")) {
    return "#6fa6c7";
  }
  if (
    id === "rogue_3" ||
    label.includes("is#4") ||
    label.includes("sami") ||
    label.includes("expeditioner")
  ) {
    return "#8eb7cf";
  }
  if (id === "rogue_4" || label.includes("is#5") || label.includes("sarkaz")) {
    return "#d69462";
  }
  if (id === "rogue_5" || label.includes("is#6") || label.includes("sui")) {
    return "#7ab896";
  }
  return "var(--ak-prts)";
}

const IS_THEME_BANNERS: Record<string, string> = {
  rogue_1:
    "https://arknights.wiki.gg/images/CN_Phantom_%26_Crimson_Solitaire_banner.png?4e0c36",
  rogue_2:
    "https://arknights.wiki.gg/images/CN_Mizuki_%26_Caerula_Arbor_banner.png?ba23dd",
  rogue_3:
    "https://arknights.wiki.gg/images/CN_Expeditioner%27s_Joklumarkar_banner.png?e087f9",
  rogue_4:
    "https://arknights.wiki.gg/images/CN_Sarkaz%27s_Furnaceside_Fables_banner.png?2d3dd6",
  rogue_5:
    "https://arknights.wiki.gg/images/CN_Sui%27s_Garden_of_Grotesqueries_banner.png?398035",
};

function getIsThemeBanner(themeId: string, name: string): string | null {
  const id = themeId.toLowerCase();
  if (IS_THEME_BANNERS[id]) return IS_THEME_BANNERS[id];
  const label = name.toLowerCase();
  if (label.includes("is#6") || label.includes("sui")) {
    return IS_THEME_BANNERS.rogue_5;
  }
  if (label.includes("is#5") || label.includes("sarkaz")) {
    return IS_THEME_BANNERS.rogue_4;
  }
  if (
    label.includes("is#4") ||
    label.includes("sami") ||
    label.includes("expeditioner") ||
    label.includes("joklumarkar")
  ) {
    return IS_THEME_BANNERS.rogue_3;
  }
  if (label.includes("is#3") || label.includes("mizuki")) {
    return IS_THEME_BANNERS.rogue_2;
  }
  if (label.includes("is#2") || label.includes("phantom")) {
    return IS_THEME_BANNERS.rogue_1;
  }
  return null;
}

function getIsThemeOrder(themeId: string, name: string): number {
  const id = themeId.toLowerCase();
  const rogueMatch = id.match(/^rogue_(\d+)$/);
  if (rogueMatch) return Number(rogueMatch[1]) + 1;
  const codeMatch = name.match(/IS#(\d+)/i);
  if (codeMatch) return Number(codeMatch[1]);
  return 0;
}

function splitIsThemeName(name: string): { code: string | null; title: string } {
  const match = name.trim().match(/^(IS#\d+)\s+(.+)$/i);
  if (match) {
    return { code: match[1].toUpperCase(), title: match[2].trim() };
  }
  return { code: null, title: name.trim() };
}

type ArknightsIsTheme = ArknightsProfile["integrated_strategies"][number];

function IsBannerCard({
  theme,
  featured = false,
}: {
  theme: ArknightsIsTheme;
  featured?: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const accent = getIsThemeAccent(theme.theme_id, theme.name);
  const bannerUrl = getIsThemeBanner(theme.theme_id, theme.name);
  const { code, title } = splitIsThemeName(theme.name);
  const endings = Math.max(0, theme.endings_unlocked);
  const litPips = Math.min(4, endings);

  const endingsDisplay = (
    <span
      className="tabular-nums-ui inline-flex items-center gap-2"
      title={`${endings} ending${endings === 1 ? "" : "s"} unlocked`}
    >
      <span aria-hidden="true" className="inline-flex items-center gap-1.5">
        {Array.from({ length: 4 }).map((_, idx) => {
          const lit = idx < litPips;
          return (
            <span
              key={idx}
              className="inline-block h-[6px] w-[6px] rotate-45 rounded-[1px]"
              style={
                lit
                  ? {
                      backgroundColor: accent,
                      boxShadow: `0 0 8px color-mix(in srgb, ${accent} 78%, transparent)`,
                    }
                  : {
                      border: "1px solid var(--border-strong)",
                      backgroundColor: "transparent",
                    }
              }
            />
          );
        })}
      </span>
      <span
        className={
          endings > 0
            ? "font-medium text-[var(--text-primary)]"
            : "text-[var(--text-muted)]"
        }
      >
        {endings > 0
          ? `${endings} ${endings === 1 ? "ending" : "endings"}`
          : "—"}
      </span>
    </span>
  );

  if (featured) {
    return (
      <div className="surface-card group relative overflow-hidden rounded-xl">
        <span
          aria-hidden="true"
          className="block h-[2px] w-full"
          style={{ backgroundColor: accent }}
        />
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Unobstructed native 1560x500 banner art (zero vertical crop, zero text collision) */}
          <div
            className="relative lg:col-span-8 aspect-[1560/500] overflow-hidden bg-[#131215] border-b lg:border-b-0 lg:border-r border-[var(--border-hairline)]"
            style={{
              background: `radial-gradient(360px 160px at 78% 50%, color-mix(in srgb, ${accent} 20%, transparent), #131215 74%)`,
            }}
          >
            {bannerUrl && !imgFailed && (
              <img
                src={bannerUrl}
                alt={theme.name}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover object-center transition-transform duration-300 ease-out group-hover:scale-[1.02]"
              />
            )}
          </div>

          {/* Matte Rhodes Island telemetry bay */}
          <div className="lg:col-span-4 flex flex-col justify-between gap-3 bg-[var(--bg-surface)] p-4">
            <div className="flex items-center justify-between gap-2">
              <span
                className="font-mono-tech shrink-0 rounded-md px-2 py-0.5 text-[10.5px] font-semibold tracking-wide"
                style={{
                  color: accent,
                  backgroundColor: `color-mix(in srgb, ${accent} 14%, transparent)`,
                  border: `1px solid color-mix(in srgb, ${accent} 38%, transparent)`,
                }}
              >
                {code ?? "IS"}
              </span>
              <span className="font-display tabular-nums-ui text-[20px] font-semibold leading-none text-[var(--text-primary)]">
                Lv. {theme.reward_level}
              </span>
            </div>

            <div
              title={theme.name}
              className="font-display text-[18px] font-semibold leading-snug text-[var(--text-primary)]"
            >
              {title}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-2.5 text-[11.5px]">
              <span>
                <strong className="tabular-nums-ui font-semibold text-[var(--text-primary)]">
                  {theme.relics_unlocked}
                </strong>{" "}
                <span className="text-[var(--text-muted)]">Relics</span>
              </span>
              {endingsDisplay}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="surface-card group flex flex-col overflow-hidden rounded-xl">
      <span
        aria-hidden="true"
        className="block h-[2px] w-full shrink-0"
        style={{ backgroundColor: accent }}
      />

      {/* Unobstructed native 1560x500 banner art */}
      <div
        className="relative aspect-[1560/500] w-full overflow-hidden bg-[#131215]"
        style={{
          background: `radial-gradient(280px 120px at 78% 50%, color-mix(in srgb, ${accent} 20%, transparent), #131215 74%)`,
        }}
      >
        {bannerUrl && !imgFailed && (
          <img
            src={bannerUrl}
            alt={theme.name}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover object-center transition-transform duration-300 ease-out group-hover:scale-[1.02]"
          />
        )}
      </div>

      {/* Matte telemetry footer below banner */}
      <div className="flex flex-1 flex-col justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-3">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="font-mono-tech shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold tracking-wide"
              style={{
                color: accent,
                backgroundColor: `color-mix(in srgb, ${accent} 14%, transparent)`,
                border: `1px solid color-mix(in srgb, ${accent} 34%, transparent)`,
              }}
            >
              {code ?? "IS"}
            </span>
            <span
              title={theme.name}
              className="truncate font-display text-[14.5px] font-semibold text-[var(--text-primary)]"
            >
              {title}
            </span>
          </div>
          <span className="font-display tabular-nums-ui shrink-0 text-[15px] font-semibold text-[var(--text-primary)]">
            Lv. {theme.reward_level}
          </span>
        </div>

        <div className="flex items-center justify-between gap-3 text-[11.5px]">
          <span>
            <strong className="tabular-nums-ui font-semibold text-[var(--text-primary)]">
              {theme.relics_unlocked}
            </strong>{" "}
            <span className="text-[var(--text-muted)]">Relics</span>
          </span>
          {endingsDisplay}
        </div>
      </div>
    </div>
  );
}

function computeLiveDrones(base: ArknightsProfile["base"], nowSec: number) {
  if (!base || !base.drones_max) return null;
  const max = base.drones_max;
  const baseVal = base.drones_base_value ?? base.drones_current ?? 0;
  const lastTs = base.drones_last_update_ts ?? 0;
  const regenSec = base.drones_regen_sec ?? 360;
  let current = base.drones_current ?? baseVal;
  if (lastTs > 0 && regenSec > 0 && nowSec > lastTs) {
    current = Math.min(max, baseVal + Math.floor((nowSec - lastTs) / regenSec));
  }
  const fullEta =
    base.drones_full_ts && base.drones_full_ts > nowSec
      ? base.drones_full_ts - nowSec
      : 0;
  return { current, max, fullEta };
}

type LiveArknightsEtaProps =
  | {
      kind: "recruit-slot";
      slot: ArknightsRecruitSlot;
    }
  | {
      kind: "training";
      state: string;
      finishTs: number;
    }
  | {
      kind: "drones-inline";
      base: ArknightsProfile["base"];
    }
  | {
      kind: "drones-full";
      base: ArknightsProfile["base"];
    }
  | {
      kind: "recruit-summary";
      slots: ArknightsRecruitSlot[];
    };

/**
 * Isolated 1s live countdown leaf for Arknights recruitment, training, and drone ETAs.
 * Subscribes to the shared visibility-aware clock so the 2,090-line parent view never re-renders per second.
 */
function LiveArknightsEta(props: LiveArknightsEtaProps) {
  const needsTick = (() => {
    if (props.kind === "recruit-slot") {
      return props.slot.state === "recruiting" && props.slot.finish_ts > 0;
    }
    if (props.kind === "training") {
      return props.state === "training" && props.finishTs > 0;
    }
    if (props.kind === "drones-inline" || props.kind === "drones-full") {
      return Boolean(props.base?.drones_max && (props.base.drones_full_ts ?? 0) > 0);
    }
    return props.slots.some((s) => s.state === "recruiting" && s.finish_ts > 0);
  })();

  const nowMs = useLiveSecondClock(needsTick);
  const nowSec = Math.floor(nowMs / 1000);

  if (props.kind === "recruit-slot") {
    const { slot } = props;
    const isReady =
      slot.state === "ready" ||
      (slot.state === "recruiting" && slot.finish_ts > 0 && slot.finish_ts <= nowSec);
    const remaining =
      slot.state === "recruiting" && slot.finish_ts > nowSec
        ? slot.finish_ts - nowSec
        : 0;
    return (
      <span
        className={cn(
          "tabular-nums-ui text-[11.5px] font-medium",
          isReady
            ? "text-[var(--tone-success)]"
            : slot.state === "recruiting"
            ? "text-[var(--ak-prts)]"
            : "text-[var(--text-muted)]"
        )}
      >
        {slot.state === "locked"
          ? "Locked"
          : isReady
          ? "Ready to hire"
          : slot.state === "recruiting"
          ? formatDurationSec(remaining)
          : "Idle"}
      </span>
    );
  }

  if (props.kind === "training") {
    const isReady =
      props.state === "ready" ||
      (props.finishTs > 0 && props.finishTs <= nowSec);
    return (
      <span
        className={cn(
          "tabular-nums-ui inline-flex items-center gap-1 text-[11.5px] font-medium",
          isReady ? "text-[var(--tone-success)]" : "text-[var(--ak-prts)]"
        )}
      >
        <Clock aria-hidden="true" className="h-3 w-3" />
        {isReady
          ? "Mastery ready"
          : props.finishTs > 0
          ? formatDurationSec(props.finishTs - nowSec)
          : "In progress"}
      </span>
    );
  }

  if (props.kind === "drones-inline") {
    const drones = computeLiveDrones(props.base, nowSec);
    return <>{drones ? `${drones.current}/${drones.max}` : "—"}</>;
  }

  if (props.kind === "drones-full") {
    const drones = computeLiveDrones(props.base, nowSec);
    if (!drones) return null;
    return (
      <div className="tabular-nums-ui flex items-center gap-2 text-[11.5px] text-[var(--text-muted)]">
        <span>
          Drones{" "}
          <strong className="font-medium text-[var(--text-primary)]">
            {drones.current}/{drones.max}
          </strong>
        </span>
        {drones.fullEta > 0 && (
          <span className="text-[var(--text-muted)]">
            · Full in {formatDurationSec(drones.fullEta)}
          </span>
        )}
      </div>
    );
  }

  // recruit-summary
  let topOp = false;
  let seniorOp = false;
  let readyCount = 0;
  let activeCount = 0;
  for (const s of props.slots) {
    if (s.has_top_operator) topOp = true;
    if (s.has_senior_operator) seniorOp = true;
    const isReady =
      s.state === "ready" ||
      (s.state === "recruiting" && s.finish_ts > 0 && s.finish_ts <= nowSec);
    if (isReady) readyCount += 1;
    else if (s.state === "recruiting") activeCount += 1;
  }

  return (
    <div
      className={cn(
        "tabular-nums-ui mt-0.5 text-[13px] font-medium truncate",
        topOp
          ? "text-[var(--ak-6star)]"
          : seniorOp
          ? "text-[var(--ak-5star)]"
          : readyCount > 0
          ? "text-[var(--tone-success)]"
          : "text-[var(--text-primary)]"
      )}
    >
      {topOp
        ? "Top Operator waiting"
        : seniorOp
        ? "Senior Operator waiting"
        : readyCount > 0
        ? `${readyCount} ready to hire`
        : `${activeCount}/${props.slots.length} active`}
    </div>
  );
}

export function ArknightsProfileView({
  profile,
}: {
  profile: ArknightsProfile;
}) {
  const [activeTab, setActiveTab] = useState<AkTab>("overview");
  const [selectedInstId, setSelectedInstId] = useState<string | null>(null);

  // Roster filters
  const [classFilter, setClassFilter] = useState<string>("All");
  const [rosterSearch, setRosterSearch] = useState("");
  const [onlySixStar, setOnlySixStar] = useState(false);
  const [onlyE2, setOnlyE2] = useState(false);
  const [onlyM3, setOnlyM3] = useState(false);
  const [onlyMod, setOnlyMod] = useState(false);
  const [rosterSort, setRosterSort] = useState<RosterSort>("investment");
  const [rosterPage, setRosterPage] = useState(0);

  // Depot filters
  const [depotSearch, setDepotSearch] = useState("");
  const [depotCategory, setDepotCategory] = useState<DepotCategory>("all");
  const [depotPage, setDepotPage] = useState(0);

  const recruitSlots = profile.recruit_slots ?? [];
  const depotItems = profile.depot ?? [];
  const baseRooms = profile.base?.rooms ?? [];
  const training = profile.base?.training ?? null;

  const operatorIds = useMemo(() => {
    const set = new Set<string>();
    for (const o of profile.operators) set.add(o.inst_id);
    for (const o of profile.support_units) set.add(o.inst_id);
    if (profile.secretary) set.add(profile.secretary.inst_id);
    return set;
  }, [profile.operators, profile.support_units, profile.secretary]);

  // Snapshot recruitment badge for tab label (live ticking is isolated inside LiveArknightsEta)
  const baseBadge = useMemo(() => {
    const nowSec = Math.floor(Date.now() / 1000);
    let topOp = false;
    let seniorOp = false;
    let readyCount = 0;
    for (const s of recruitSlots) {
      if (s.has_top_operator) topOp = true;
      if (s.has_senior_operator) seniorOp = true;
      const isReady =
        s.state === "ready" ||
        (s.state === "recruiting" && s.finish_ts > 0 && s.finish_ts <= nowSec);
      if (isReady) readyCount += 1;
    }
    if (topOp) return "Top Op";
    if (seniorOp) return "Senior Op";
    if (readyCount > 0) return `${readyCount} ready`;
    return undefined;
  }, [recruitSlots]);

  const orderedIsThemes = useMemo(
    () =>
      [...profile.integrated_strategies].sort(
        (a, b) =>
          getIsThemeOrder(b.theme_id, b.name) -
          getIsThemeOrder(a.theme_id, a.name)
      ),
    [profile.integrated_strategies]
  );

  // Filtered & sorted full roster
  const filteredOps = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    const list = profile.operators.filter((op) => {
      if (
        classFilter !== "All" &&
        op.profession.toLowerCase() !== classFilter.toLowerCase()
      ) {
        return false;
      }
      if (onlySixStar && op.rarity < 6) return false;
      if (onlyE2 && op.evolve_phase < 2) return false;
      if (onlyM3 && !op.skills.some((s) => s.specialize_level >= 3)) return false;
      if (onlyMod && !op.current_equip) return false;
      if (
        q &&
        !op.name.toLowerCase().includes(q) &&
        !op.profession.toLowerCase().includes(q) &&
        !(op.sub_profession || "").toLowerCase().includes(q)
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
          b.evolve_phase - a.evolve_phase ||
          b.level - a.level
        );
      }
      const aM = a.skills.reduce((s, sk) => s + sk.specialize_level, 0);
      const bM = b.skills.reduce((s, sk) => s + sk.specialize_level, 0);
      return (
        b.evolve_phase - a.evolve_phase ||
        b.rarity - a.rarity ||
        b.level - a.level ||
        bM - aM ||
        (b.equip_level ?? 0) - (a.equip_level ?? 0)
      );
    });
    return sorted;
  }, [
    profile.operators,
    classFilter,
    onlySixStar,
    onlyE2,
    onlyM3,
    onlyMod,
    rosterSearch,
    rosterSort,
  ]);

  const rosterPageCount = Math.max(
    1,
    Math.ceil(filteredOps.length / ROSTER_PAGE_SIZE)
  );
  const safeRosterPage = Math.min(rosterPage, rosterPageCount - 1);
  const pagedOps = filteredOps.slice(
    safeRosterPage * ROSTER_PAGE_SIZE,
    (safeRosterPage + 1) * ROSTER_PAGE_SIZE
  );

  // Filtered depot
  const filteredDepot = useMemo(() => {
    const q = depotSearch.trim().toLowerCase();
    return depotItems.filter((item) => {
      if (depotCategory !== "all" && item.category !== depotCategory) return false;
      if (q && !item.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [depotItems, depotCategory, depotSearch]);

  const depotPageCount = Math.max(
    1,
    Math.ceil(filteredDepot.length / DEPOT_PAGE_SIZE)
  );
  const safeDepotPage = Math.min(depotPage, depotPageCount - 1);
  const pagedDepot = filteredDepot.slice(
    safeDepotPage * DEPOT_PAGE_SIZE,
    (safeDepotPage + 1) * DEPOT_PAGE_SIZE
  );

  const selectedOp: ArknightsOperator | null = useMemo(() => {
    if (!selectedInstId) return null;
    return (
      profile.support_units.find((o) => o.inst_id === selectedInstId) ??
      profile.operators.find((o) => o.inst_id === selectedInstId) ??
      (profile.secretary?.inst_id === selectedInstId ? profile.secretary : null)
    );
  }, [selectedInstId, profile]);

  const selectedPal = selectedOp
    ? getArknightsRarityPalette(selectedOp.rarity)
    : getArknightsRarityPalette(6);

  const anniPct =
    profile.weekly_orundum_max > 0
      ? Math.min(
          100,
          Math.round(
            (profile.weekly_orundum_current / profile.weekly_orundum_max) * 100
          )
        )
      : 0;
  const anniDone =
    profile.weekly_orundum_max > 0 &&
    profile.weekly_orundum_current >= profile.weekly_orundum_max;

  const headerStats = [
    { label: "Operators", value: profile.operator_count },
    { label: "Elite 2", value: profile.e2_count, accent: "var(--ak-6star)" },
    { label: "M3 skills", value: profile.m3_skill_count },
    { label: "Medals", value: profile.medals.total_unlocked },
    { label: "Orundum", value: profile.orundum },
    { label: "Originite Prime", value: profile.originite_prime },
  ];

  const hasBaseOrRecruit = Boolean(profile.base) || recruitSlots.length > 0;
  const hasDepot = depotItems.length > 0;

  const tabOptions = useMemo(() => {
    const opts: { id: AkTab; label: string; badge?: string }[] = [
      { id: "overview", label: "Summary" },
    ];
    if (hasBaseOrRecruit) {
      opts.push({ id: "base", label: "Base & Recruit", badge: baseBadge });
    }
    if (profile.operators.length > 0) {
      opts.push({
        id: "roster",
        label: `Roster (${profile.operators.length})`,
      });
    }
    if (hasDepot) {
      opts.push({
        id: "depot",
        label: `Depot (${depotItems.length})`,
      });
    }
    return opts;
  }, [hasBaseOrRecruit, baseBadge, profile.operators.length, hasDepot, depotItems.length]);

  const effectiveTab: AkTab = tabOptions.some((t) => t.id === activeTab)
    ? activeTab
    : "overview";
  const tabDir = useTabDirection(effectiveTab, AK_TAB_ORDER);

  const renderOperatorInspector = () => (
    <InspectorDrawer
      open={Boolean(selectedOp)}
      title={selectedOp?.name ?? ""}
      subtitle={
        selectedOp
          ? `${selectedOp.rarity}★ ${selectedOp.profession}${
              selectedOp.sub_profession
                ? ` · ${selectedOp.sub_profession
                    .split(/[_\s-]+/)
                    .filter(Boolean)
                    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                    .join(" ")}`
                : ""
            }`
          : undefined
      }
      avatarSrc={selectedOp?.avatar_url}
      avatarFallbackSrc={selectedOp?.portrait_url}
      accentColor={selectedPal.cssVar}
      badge={
        selectedOp && (
          <>
            <span
              className="tabular-nums-ui rounded px-1.5 py-0.5 text-[10.5px] font-semibold"
              style={{
                color: selectedPal.cssVar,
                backgroundColor: `color-mix(in srgb, ${selectedPal.cssVar} 14%, transparent)`,
              }}
            >
              E{selectedOp.evolve_phase} · Lv. {selectedOp.level}
            </span>
            <ProgressionPips
              count={selectedOp.potential_rank + 1}
              max={6}
              shape="bar"
              color={selectedPal.cssVar}
              label={`P${selectedOp.potential_rank + 1}`}
              compact
            />
          </>
        )
      }
      onClose={() => setSelectedInstId(null)}
    >
      {selectedOp && (
        <div className="flex flex-col lg:flex-row divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
          {/* Left: Portrait-proportioned Rhodes Island Art Bay (matches 1:2 operator card) */}
          <div
            className="w-full lg:w-[164px] shrink-0 relative flex flex-col justify-between overflow-hidden bg-[#131215] min-h-[240px]"
            style={{
              background: `radial-gradient(180px 180px at 50% 24%, color-mix(in srgb, ${selectedPal.bright} 18%, transparent), #131215 76%)`,
            }}
          >
            <div
              aria-hidden="true"
              className="chrome-dither pointer-events-none absolute inset-0 opacity-35"
              style={{
                backgroundPosition: ditherPosition(
                  selectedOp.inst_id || selectedOp.char_id
                ),
              }}
            />
            <div className="relative z-10 flex-1 min-h-[202px] overflow-hidden">
              <PortraitFrame
                src={selectedOp.portrait_url || selectedOp.avatar_url}
                fallbackSrc={selectedOp.avatar_url}
                alt={selectedOp.name}
                variant="bust"
                focalPosition={selectedOp.portrait_url ? "50% 10%" : "50% 50%"}
                scrim={false}
                accentColor={selectedPal.bright}
                className="absolute inset-0 h-full w-full !bg-transparent"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-10 bg-gradient-to-t from-[#131215] via-[#131215]/55 to-transparent"
              />
            </div>
            <div className="relative z-10 border-t border-white/10 bg-[#131215]/92 px-3 py-2 space-y-1.5">
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="text-[#9e9890]">Trust</span>
                <span className="tabular-nums-ui font-semibold text-[#ece7df]">
                  {selectedOp.trust_pct}%
                </span>
              </div>
              <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.min(100, Math.round((selectedOp.trust_pct / 200) * 100))}%`,
                    backgroundColor: selectedPal.bright,
                  }}
                />
              </div>
            </div>
          </div>

          {/* Right: Skill Masteries + Module Stage + Outfit Bay */}
          <div className="flex-1 min-w-0 p-4 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                  Skill masteries
                </span>
                <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                  Base skill Rank {selectedOp.main_skill_lvl}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {selectedOp.skills.map((sk) => {
                  const isDefault = sk.index - 1 === selectedOp.default_skill_index;
                  const mastery = sk.specialize_level;
                  return (
                    <div
                      key={sk.skill_id}
                      className={cn(
                        "rounded-xl border p-3 space-y-2.5",
                        isDefault
                          ? "border-[var(--ak-prts)]/45 bg-[var(--ak-prts)]/8"
                          : "border-[var(--border-subtle)] bg-[var(--bg-recessed)]"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono-tech tabular-nums-ui font-medium text-[var(--text-muted)]">
                          SKILL {sk.index}
                        </span>
                        {isDefault && (
                          <span className="rounded bg-[var(--ak-prts)]/18 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wider text-[var(--ak-prts)]">
                            Active
                          </span>
                        )}
                      </div>
                      <div className="flex items-end justify-between gap-2">
                        <div
                          className="font-display tabular-nums-ui text-[18px] font-semibold leading-none"
                          style={{
                            color:
                              mastery >= 3
                                ? selectedPal.cssVar
                                : mastery > 0
                                ? "var(--ak-prts)"
                                : "var(--text-primary)",
                          }}
                        >
                          {mastery > 0
                            ? `M${mastery}`
                            : `Lv. ${selectedOp.main_skill_lvl}`}
                        </div>
                        {/* 3-tier visual mastery pips */}
                        <div className="flex items-center gap-1" aria-label={`Mastery ${mastery} of 3`}>
                          {[1, 2, 3].map((pip) => {
                            const lit = mastery >= pip;
                            return (
                              <span
                                key={pip}
                                aria-hidden="true"
                                className="h-2 w-2 rotate-45 rounded-[1.5px]"
                                style={
                                  lit
                                    ? {
                                        backgroundColor:
                                          mastery >= 3
                                            ? selectedPal.cssVar
                                            : "var(--ak-prts)",
                                      }
                                    : {
                                        backgroundColor: "var(--bg-elevated)",
                                        border: "1px solid var(--border-strong)",
                                      }
                                }
                              />
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Module + Outfit + Promotion Dossier Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 border-t border-[var(--border-subtle)] pt-3.5">
              {/* Operator Module Card */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[10.5px]">
                  <span className="font-medium text-[var(--text-muted)]">Operator module</span>
                  {selectedOp.current_equip && (
                    <span className="font-mono-tech tabular-nums-ui font-semibold text-[var(--ak-prts)]">
                      {selectedOp.module_code || "MOD"} · STG.{selectedOp.equip_level ?? 1}
                    </span>
                  )}
                </div>
                {selectedOp.current_equip ? (
                  <>
                    <div className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                      {selectedOp.module_name || "Equipped module"}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {[1, 2, 3].map((stg) => {
                        const lit = (selectedOp.equip_level ?? 1) >= stg;
                        return (
                          <span
                            key={stg}
                            className="h-1 flex-1 rounded-full"
                            style={{
                              backgroundColor: lit
                                ? "var(--ak-prts)"
                                : "var(--bg-elevated)",
                            }}
                          />
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <div className="text-[12px] text-[var(--text-muted)]">
                    No module equipped
                  </div>
                )}
              </div>

              {/* Outfit & Promotion Card */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[10.5px]">
                  <span className="font-medium text-[var(--text-muted)]">Attire &amp; rank</span>
                  <span
                    className="tabular-nums-ui font-semibold"
                    style={{ color: selectedPal.cssVar }}
                  >
                    Elite {selectedOp.evolve_phase} · Lv. {selectedOp.level}
                  </span>
                </div>
                <div className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                  {selectedOp.skin_name || "Default Rhodes Island attire"}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] truncate">
                  {selectedOp.skin_group || `Potential ${selectedOp.potential_rank + 1}/6`}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </InspectorDrawer>
  );

  const renderRecruitSlotCard = (slot: ArknightsRecruitSlot) => {
    const isTop = slot.has_top_operator;
    const isSenior = !isTop && slot.has_senior_operator;

    return (
      <div
        key={slot.slot_id}
        className={cn(
          "bg-[var(--bg-surface)] p-3.5 space-y-2.5",
          isTop
            ? "bg-[color-mix(in_srgb,var(--ak-6star)_8%,var(--bg-surface))]"
            : isSenior
            ? "bg-[color-mix(in_srgb,var(--ak-5star)_6%,var(--bg-surface))]"
            : ""
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="tabular-nums-ui text-[11px] font-medium text-[var(--text-muted)]">
              Slot {slot.slot_id}
            </span>
            {isTop && (
              <span className="rounded bg-[var(--ak-6star)]/18 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--ak-6star)]">
                Top Operator
              </span>
            )}
            {isSenior && (
              <span className="rounded bg-[var(--ak-5star)]/16 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--ak-5star)]">
                Senior Operator
              </span>
            )}
          </div>
          <LiveArknightsEta kind="recruit-slot" slot={slot} />
        </div>

        {slot.tags.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {slot.tags.map((t) => {
              const highlightTop = t.tier === "top";
              const highlightSenior = t.tier === "senior";
              const highlightRare = t.tier === "robot" || t.tier === "rare";
              return (
                <span
                  key={t.id}
                  className={cn(
                    "rounded-md px-2 py-0.5 text-[11px]",
                    highlightTop
                      ? "bg-[var(--ak-6star)]/20 font-semibold text-[var(--ak-6star)]"
                      : highlightSenior
                      ? "bg-[var(--ak-5star)]/18 font-semibold text-[var(--ak-5star)]"
                      : highlightRare
                      ? "bg-[var(--ak-prts)]/15 font-medium text-[var(--ak-prts)]"
                      : t.selected
                      ? "bg-[var(--bg-hover)] font-medium text-[var(--text-primary)]"
                      : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                  )}
                >
                  {t.name}
                </span>
              );
            })}
          </div>
        ) : (
          <div className="text-[11px] text-[var(--text-muted)]">
            {slot.state === "locked" ? "Upgrade HR Office to unlock" : "No tags rolled"}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="mt-4 space-y-5">
      {/* 1. Rhodes Island Personnel Dossier Header */}
      <DossierHeaderShell
        name={`Dr. ${profile.nickname}`}
        uid={profile.uid}
        avatarUrl={profile.avatar_url || profile.secretary?.avatar_url}
        avatarFallbackSrc={profile.secretary?.avatar_url}
        avatarFallback="DR"
        accentColor="var(--ak-prts)"
        backdropUrl={profile.banner_url || profile.secretary?.portrait_url}
        backdropFallbackUrl={profile.secretary?.portrait_url}
        backdropFit="portrait"
        badges={
          <>
            <span className="tabular-nums-ui rounded-md bg-[var(--ak-prts)]/16 px-2 py-0.5 text-[11px] font-medium text-[var(--ak-prts)]">
              Lv. {profile.level}
            </span>
            {profile.main_stage_progress && (
              <span className="font-mono-tech rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                Stage {profile.main_stage_progress}
              </span>
            )}
            {profile.cached_while_playing && (
              <span className="rounded-md bg-[var(--tone-warning)]/14 px-2 py-0.5 text-[10.5px] text-[var(--tone-warning)]">
                Cached while playing
              </span>
            )}
          </>
        }
        meta={[
          { label: "Server", value: profile.server_name },
          ...(profile.days_active > 0
            ? [{ label: "Enlisted", value: `${profile.days_active}d` }]
            : []),
          ...(profile.secretary
            ? [{ label: "Assistant", value: profile.secretary.name }]
            : []),
        ]}
        signature={profile.resume || undefined}
        stats={headerStats}
      />

      {/* Profile Sub-navigation */}
      {tabOptions.length > 1 && (
        <SegmentedControl
          variant="underline"
          accentColor="var(--ak-prts)"
          value={effectiveTab}
          options={tabOptions}
          onChange={(next) => {
            setActiveTab(next);
            setSelectedInstId(null);
          }}
        />
      )}

      <ProfileTabPanel tabKey={effectiveTab} direction={tabDir} className="space-y-6">
        {effectiveTab === "overview" && (
          <>
            {/* Live Rhodes Island Pulse Strip */}
            {hasBaseOrRecruit && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab("base");
                  setSelectedInstId(null);
                }}
                className="surface-strip btn-press group w-full rounded-xl overflow-hidden text-left transition-colors hover:border-[var(--border-strong)]"
              >
                <div className="flex items-stretch">
                  <div className="grid flex-1 grid-cols-2 sm:grid-cols-4 gap-px bg-[var(--border-hairline)]">
                    <div className="bg-[var(--bg-sidebar)] px-3.5 py-2.5">
                      <div className="text-[10.5px] text-[var(--text-muted)]">
                        Recruitment
                      </div>
                      <LiveArknightsEta kind="recruit-summary" slots={recruitSlots} />
                    </div>

                    <div className="bg-[var(--bg-sidebar)] px-3.5 py-2.5">
                      <div className="text-[10.5px] text-[var(--text-muted)]">
                        RIIC Drones
                      </div>
                      <div className="tabular-nums-ui mt-0.5 text-[13px] font-medium text-[var(--text-primary)]">
                        <LiveArknightsEta kind="drones-inline" base={profile.base} />
                      </div>
                    </div>

                    <div className="bg-[var(--bg-sidebar)] px-3.5 py-2.5">
                      <div className="text-[10.5px] text-[var(--text-muted)]">
                        Mastery training
                      </div>
                      <div className="tabular-nums-ui mt-0.5 text-[13px] font-medium text-[var(--text-primary)] truncate">
                        {training && training.state !== "idle" && training.trainee_name
                          ? `${training.trainee_name} S${training.skill_index} M${training.target_mastery}`
                          : "Idle"}
                      </div>
                    </div>

                    <div className="bg-[var(--bg-sidebar)] px-3.5 py-2.5">
                      <div className="text-[10.5px] text-[var(--text-muted)]">
                        Base morale
                      </div>
                      <div
                        className={cn(
                          "tabular-nums-ui mt-0.5 text-[13px] font-medium",
                          (profile.base?.tired_count ?? 0) > 0
                            ? "text-[var(--tone-warning)]"
                            : "text-[var(--tone-success)]"
                        )}
                      >
                        {(profile.base?.tired_count ?? 0) > 0
                          ? `${profile.base!.tired_count} fatigued`
                          : "All rested"}
                      </div>
                    </div>
                  </div>
                  <span
                    aria-hidden="true"
                    className="hidden sm:flex items-center justify-center border-l border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-2.5 text-[var(--text-muted)] group-hover:text-[var(--text-primary)]"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </button>
            )}

            {/* Support Unit Triad */}
            {profile.support_units.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
                    Support units
                  </h3>
                  {profile.operators.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("roster");
                        setSelectedInstId(null);
                      }}
                      className="btn-press text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      View all {profile.operators.length}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {profile.support_units.map((op) => {
                    const pal = getArknightsRarityPalette(op.rarity);
                    const isSelected = selectedInstId === op.inst_id;
                    const activeSkill = op.skills[op.default_skill_index] ?? op.skills[0];
                    return (
                      <button
                        key={op.inst_id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() =>
                          setSelectedInstId((cur) =>
                            cur === op.inst_id ? null : op.inst_id
                          )
                        }
                        style={getInteractiveCardStyle(pal.cssVar, isSelected)}
                        className="surface-card group relative flex flex-col overflow-hidden rounded-xl text-left"
                      >
                        <div className="flex flex-1 items-stretch min-h-[144px]">
                          {/* Dedicated vertical 1:2 portrait frame tailored to Arknights 180×360 half-body portraits */}
                          <div
                            className="relative w-[96px] shrink-0 overflow-hidden border-r border-[var(--border-hairline)] bg-[#131215]"
                            style={{
                              background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${pal.bright} 18%, transparent), #131215 76%)`,
                            }}
                          >
                            <div
                              aria-hidden="true"
                              className="chrome-dither pointer-events-none absolute inset-0 opacity-35"
                              style={{
                                backgroundPosition: ditherPosition(
                                  op.inst_id || op.char_id
                                ),
                              }}
                            />
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[2px]"
                              style={{ backgroundColor: pal.bright }}
                            />
                            <PortraitFrame
                              src={op.portrait_url || op.avatar_url}
                              fallbackSrc={op.avatar_url}
                              alt={op.name}
                              variant="bust"
                              focalPosition={op.portrait_url ? "50% 10%" : "50% 50%"}
                              scrim={false}
                              accentColor={pal.bright}
                              hoverScale
                              className="relative z-10 h-full w-full !bg-transparent"
                            />
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-8 bg-gradient-to-t from-[#131215]/75 to-transparent"
                            />
                            <span className="tabular-nums-ui absolute bottom-1.5 left-1.5 z-20 rounded bg-[#131215]/84 px-1.5 py-0.5 text-[10px] font-semibold text-[#ece7df] ring-1 ring-white/10">
                              <span style={{ color: pal.bright }}>E{op.evolve_phase}</span>{" "}
                              Lv.{op.level}
                            </span>
                          </div>

                          <div className="flex flex-1 min-w-0 flex-col justify-between p-3.5">
                            <div>
                              <div className="flex items-center justify-between gap-2 text-[10.5px]">
                                <span className="text-[var(--text-muted)] truncate">
                                  {op.profession}
                                </span>
                                <span
                                  className="tabular-nums-ui shrink-0 text-[10px]"
                                  style={{ color: pal.cssVar }}
                                >
                                  {"★".repeat(Math.min(6, Math.max(1, op.rarity)))}
                                </span>
                              </div>
                              <div className="font-display mt-1 text-[17px] font-semibold leading-tight text-[var(--text-primary)] truncate">
                                {op.name}
                              </div>
                            </div>

                            <div className="mt-3 space-y-2">
                              <ProgressionPips
                                count={op.potential_rank + 1}
                                max={6}
                                shape="bar"
                                color={pal.cssVar}
                                label={`P${op.potential_rank + 1}`}
                                compact
                              />
                              <div className="tabular-nums-ui flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[var(--text-muted)]">
                                <span className="font-medium text-[var(--text-secondary)]">
                                  {activeSkill
                                    ? `S${activeSkill.index} ${
                                        activeSkill.specialize_level > 0
                                          ? `M${activeSkill.specialize_level}`
                                          : `Lv. ${op.main_skill_lvl}`
                                      }`
                                    : `Skill Lv. ${op.main_skill_lvl}`}
                                </span>
                                {op.equip_level != null && op.equip_level > 0 && (
                                  <span className="font-medium text-[10.5px] text-[var(--ak-prts)] truncate">
                                    {op.module_code || "MOD"} Stg. {op.equip_level}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                        <div className="tabular-nums-ui flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-3.5 py-1.5 text-[10.5px] text-[var(--text-muted)]">
                          <span className="truncate">
                            {op.skin_name || "Default outfit"}
                          </span>
                          <span className="shrink-0">Trust {op.trust_pct}%</span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {renderOperatorInspector()}
              </section>
            )}

            {/* Operations & Records */}
            <section className="space-y-3">
              <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
                Operations &amp; records
              </h3>

              <div className="surface-card rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[var(--border-hairline)]">
                {/* Weekly Annihilation */}
                <div className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
                      Weekly Annihilation
                    </span>
                    <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                      {anniPct}%
                    </span>
                  </div>
                  <div
                    className="font-display tabular-nums-ui text-[22px] font-semibold leading-none"
                    style={{
                      color: anniDone ? "var(--tone-success)" : "var(--ak-prts)",
                    }}
                  >
                    {profile.weekly_orundum_current.toLocaleString()}{" "}
                    <span className="text-[13px] font-normal text-[var(--text-muted)]">
                      / {profile.weekly_orundum_max.toLocaleString()}
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label="Weekly Annihilation Orundum"
                    aria-valuenow={profile.weekly_orundum_current}
                    aria-valuemin={0}
                    aria-valuemax={profile.weekly_orundum_max}
                    className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]"
                  >
                    <div
                      className="h-full rounded-full transition-[width] duration-300"
                      style={{
                        width: `${anniPct}%`,
                        backgroundColor: anniDone
                          ? "var(--tone-success)"
                          : "var(--ak-prts)",
                      }}
                    />
                  </div>
                </div>

                {/* Medals & Progression */}
                <div className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-primary)]">
                      <Award aria-hidden="true" className="h-3.5 w-3.5 text-[var(--ak-5star)]" />
                      <span>Medals &amp; stages</span>
                    </span>
                    {profile.medals.trimmed_count > 0 && (
                      <span className="tabular-nums-ui text-[11px] text-[var(--ak-5star)]">
                        {profile.medals.trimmed_count} trimmed
                      </span>
                    )}
                  </div>
                  <div className="font-display tabular-nums-ui text-[22px] font-semibold leading-none text-[var(--text-primary)]">
                    {profile.medals.total_unlocked.toLocaleString()}
                  </div>
                  <div className="tabular-nums-ui flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                    <span>{profile.stages_cleared.toLocaleString()} stages</span>
                    <span>{profile.skin_count} outfits</span>
                    {profile.sss_tower && (
                      <span>
                        SSS {profile.sss_tower.towers_cleared}/{profile.sss_tower.total_towers}
                      </span>
                    )}
                  </div>
                </div>

                {/* Currencies & Certificates */}
                <div className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-primary)]">
                      <Building2 aria-hidden="true" className="h-3.5 w-3.5 text-[var(--ak-6star)]" />
                      <span>Resources</span>
                    </span>
                    {profile.base && (
                      <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                        CC Lv. {profile.base.control_center_level}
                      </span>
                    )}
                  </div>
                  <div className="tabular-nums-ui grid grid-cols-2 gap-x-3 gap-y-1 text-[11.5px] text-[var(--text-muted)]">
                    <span>
                      LMD{" "}
                      <strong className="font-medium text-[var(--text-primary)]">
                        {formatCompactCount(profile.lmd)}
                      </strong>
                    </span>
                    <span>
                      Yellow certs{" "}
                      <strong className="font-medium text-[var(--ak-5star)]">
                        {profile.yellow_certs}
                      </strong>
                    </span>
                    <span>
                      HH tickets{" "}
                      <strong className="font-medium text-[var(--text-secondary)]">
                        {profile.headhunting_tickets}
                        {profile.ten_roll_tickets > 0
                          ? ` (+${profile.ten_roll_tickets}×10)`
                          : ""}
                      </strong>
                    </span>
                    <span>
                      Max trust{" "}
                      <strong className="font-medium text-[var(--text-secondary)]">
                        {profile.max_trust_count}
                      </strong>
                    </span>
                  </div>
                </div>
              </div>

              {/* Integrated Strategies Official Banner Art Showcase */}
              {orderedIsThemes.length > 0 && (() => {
                const hasFeatured = orderedIsThemes.length % 2 === 1;
                const featuredTheme = hasFeatured ? orderedIsThemes[0] : null;
                const gridThemes = hasFeatured ? orderedIsThemes.slice(1) : orderedIsThemes;

                return (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
                        Integrated Strategies
                      </span>
                      <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                        {orderedIsThemes.length} {orderedIsThemes.length === 1 ? "theme" : "themes"}
                      </span>
                    </div>

                    <div className="space-y-3">
                      {featuredTheme && (
                        <IsBannerCard
                          key={featuredTheme.theme_id}
                          theme={featuredTheme}
                          featured
                        />
                      )}

                      {gridThemes.length > 0 && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {gridThemes.map((theme) => (
                            <IsBannerCard key={theme.theme_id} theme={theme} />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Reclamation Algorithm & Contingency Contract */}
              {(profile.sandbox || (profile.crisis_v2 && profile.crisis_v2.seasons.length > 0)) && (
                <div className="surface-card rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
                  {profile.sandbox && (
                    <div
                      className={cn(
                        "p-4 space-y-2",
                        profile.crisis_v2?.seasons.length ? "lg:col-span-5" : "lg:col-span-12"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                          Reclamation Algorithm
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)] truncate">
                          {profile.sandbox.name}
                        </span>
                      </div>
                      <div className="tabular-nums-ui grid grid-cols-2 gap-x-4 gap-y-1 text-[11.5px] text-[var(--text-muted)]">
                        <span>
                          Days survived{" "}
                          <strong className="font-medium text-[var(--text-primary)]">
                            {profile.sandbox.days_survived}
                          </strong>
                        </span>
                        <span>
                          HQ level{" "}
                          <strong className="font-medium text-[var(--text-primary)]">
                            Lv. {profile.sandbox.base_level}
                          </strong>
                        </span>
                        <span>
                          Tech nodes{" "}
                          <strong className="font-medium text-[var(--text-primary)]">
                            {profile.sandbox.tech_unlocked}
                          </strong>
                        </span>
                        <span>
                          Trophies{" "}
                          <strong className="font-medium text-[var(--ak-5star)]">
                            {profile.sandbox.trophies_unlocked}
                          </strong>
                        </span>
                      </div>
                    </div>
                  )}

                  {profile.crisis_v2 && profile.crisis_v2.seasons.length > 0 && (
                    <div
                      className={cn(
                        "p-4 space-y-2",
                        profile.sandbox ? "lg:col-span-7" : "lg:col-span-12"
                      )}
                    >
                      <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                        Contingency Contract
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-1 text-[11.5px]">
                        {profile.crisis_v2.seasons.map((cc) => (
                          <div
                            key={cc.season_id}
                            className="flex items-baseline justify-between gap-2 py-1"
                          >
                            <span className="text-[var(--text-secondary)] truncate">
                              {cc.name}
                            </span>
                            <span className="tabular-nums-ui shrink-0 font-medium text-[var(--ak-6star)]">
                              {cc.max_score.toLocaleString()} pts
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          </>
        )}

        {effectiveTab === "base" && (
          <>
            {/* Live Recruitment Slots */}
            {recruitSlots.length > 0 && (
              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-secondary)]">
                    <Radio aria-hidden="true" className="h-3.5 w-3.5 text-[var(--ak-prts)]" />
                    <span>Recruitment slots</span>
                  </h3>
                  {profile.base?.hire_refresh_count != null && (
                    <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                      {profile.base.hire_refresh_count} tag refresh
                      {profile.base.hire_refresh_count === 1 ? "" : "es"} available
                    </span>
                  )}
                </div>

                <div className="surface-card rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 gap-px bg-[var(--border-hairline)]">
                  {recruitSlots.map((slot) => renderRecruitSlotCard(slot))}
                </div>
              </section>
            )}

            {/* Mastery Training Room */}
            {training && (
              training.state === "idle" || !training.trainee_name ? (
                <section className="surface-strip flex items-center justify-between rounded-xl px-4 py-2.5 text-[12px]">
                  <span className="flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                    <GraduationCap
                      aria-hidden="true"
                      className="h-3.5 w-3.5 text-[var(--ak-6star)]"
                    />
                    <span>Training room</span>
                  </span>
                  <span className="text-[var(--text-muted)]">Idle</span>
                </section>
              ) : (
                <section className="surface-card rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]">
                      <GraduationCap
                        aria-hidden="true"
                        className="h-3.5 w-3.5 text-[var(--ak-6star)]"
                      />
                      <span>Training room</span>
                    </span>
                    <LiveArknightsEta
                      kind="training"
                      state={training.state}
                      finishTs={training.finish_ts}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <PortraitFrame
                        src={training.trainee_avatar_url}
                        alt={training.trainee_name}
                        variant="avatar"
                        isCroppedFace
                        accentColor={getArknightsRarityPalette(training.trainee_rarity).cssVar}
                        className="h-10 w-10 shrink-0 rounded-lg"
                      />
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                          {training.trainee_name}
                        </div>
                        <div className="tabular-nums-ui text-[11.5px] text-[var(--ak-6star)]">
                          Skill {training.skill_index} → M{training.target_mastery}
                          {training.speed > 1.001 && (
                            <span className="ml-2 text-[var(--text-muted)]">
                              (+{Math.round((training.speed - 1) * 100)}% speed)
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {training.trainer_name && (
                      <div className="flex items-center gap-2 text-[11.5px] text-[var(--text-muted)]">
                        <span>Trainer:</span>
                        {training.trainer_avatar_url && (
                          <SafeIcon
                            src={training.trainer_avatar_url}
                            alt=""
                            fallbackText={training.trainer_name}
                            fit="cover"
                            className="h-6 w-6 rounded-md bg-[var(--bg-icon-well)]"
                          />
                        )}
                        <span className="font-medium text-[var(--text-secondary)]">
                          {training.trainer_name}
                        </span>
                      </div>
                    )}
                  </div>
                </section>
              )
            )}

            {/* RIIC Base Facilities & Drones */}
            {profile.base && (
              <section className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-secondary)]">
                    <Building2 aria-hidden="true" className="h-3.5 w-3.5 text-[var(--ak-6star)]" />
                    <span>RIIC facilities</span>
                  </h3>
                  <LiveArknightsEta kind="drones-full" base={profile.base} />
                </div>

                {renderOperatorInspector()}

                {baseRooms.length > 0 ? (
                  <div className="surface-card rounded-xl overflow-hidden divide-y divide-[var(--border-hairline)]">
                    {baseRooms.map((room) => (
                      <div
                        key={room.slot_id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-4 py-3"
                      >
                        <div className="min-w-0 sm:w-[210px] shrink-0">
                          <div className="flex items-baseline gap-2">
                            <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                              {room.label}
                            </span>
                            <span className="tabular-nums-ui text-[10.5px] text-[var(--text-muted)]">
                              Lv. {room.level}
                            </span>
                          </div>
                          {room.detail && (
                            <div className="text-[11px] text-[var(--text-muted)] truncate">
                              {room.detail}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 flex-1">
                          {room.operators.length > 0 ? (
                            room.operators.map((op) => {
                              const fatigued = op.morale_pct <= 15;
                              const low = op.morale_pct > 15 && op.morale_pct <= 40;
                              const canInspect = operatorIds.has(op.inst_id);
                              const isSelected = selectedInstId === op.inst_id;
                              const chipInner = (
                                <>
                                  <SafeIcon
                                    src={op.avatar_url}
                                    alt=""
                                    fallbackText={op.name}
                                    fit="cover"
                                    className="h-5 w-5 rounded-[4px] bg-[var(--bg-icon-well)]"
                                  />
                                  <span className="text-[var(--text-primary)] max-w-[110px] truncate">
                                    {op.name}
                                  </span>
                                  <span
                                    className={cn(
                                      "tabular-nums-ui text-[10px] font-medium",
                                      fatigued
                                        ? "text-[var(--tone-error)]"
                                        : low
                                        ? "text-[var(--tone-warning)]"
                                        : "text-[var(--tone-success)]"
                                    )}
                                  >
                                    {op.morale_pct}%
                                  </span>
                                </>
                              );
                              return canInspect ? (
                                <button
                                  key={op.inst_id}
                                  type="button"
                                  aria-pressed={isSelected}
                                  onClick={() =>
                                    setSelectedInstId((cur) =>
                                      cur === op.inst_id ? null : op.inst_id
                                    )
                                  }
                                  style={
                                    isSelected
                                      ? getSelectedCardStyle("var(--ak-prts)", { subtle: true })
                                      : undefined
                                  }
                                  className="btn-press inline-flex items-center gap-1.5 rounded-lg border border-transparent bg-[var(--bg-recessed)] px-2 py-1 text-[11px] transition-[border-color,background-color,box-shadow] duration-150 hover:bg-[var(--bg-elevated)]"
                                >
                                  {chipInner}
                                </button>
                              ) : (
                                <span
                                  key={op.inst_id}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-recessed)] px-2 py-1 text-[11px]"
                                >
                                  {chipInner}
                                </span>
                              );
                            })
                          ) : (
                            <span className="text-[11px] text-[var(--text-muted)]">
                              Unassigned
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="surface-strip rounded-xl px-4 py-5 text-[12px] text-[var(--text-muted)]">
                    No facility room details available in this snapshot.
                  </div>
                )}
              </section>
            )}
          </>
        )}

        {effectiveTab === "roster" && (
          <section className="space-y-3">
            {/* Search, toggles & sort */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="relative flex-1 min-w-[180px] max-w-[260px]">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-subtle)]"
                />
                <input
                  type="text"
                  value={rosterSearch}
                  onChange={(e) => {
                    setRosterSearch(e.target.value);
                    setRosterPage(0);
                  }}
                  placeholder="Search operators…"
                  aria-label="Search Arknights operators"
                  className="h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] pl-8 pr-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] focus:border-[var(--border-strong)]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  {
                    label: "6★",
                    active: onlySixStar,
                    toggle: () => {
                      setOnlySixStar((v) => !v);
                      setRosterPage(0);
                    },
                  },
                  {
                    label: "E2",
                    active: onlyE2,
                    toggle: () => {
                      setOnlyE2((v) => !v);
                      setRosterPage(0);
                    },
                  },
                  {
                    label: "M3",
                    active: onlyM3,
                    toggle: () => {
                      setOnlyM3((v) => !v);
                      setRosterPage(0);
                    },
                  },
                  {
                    label: "Module",
                    active: onlyMod,
                    toggle: () => {
                      setOnlyMod((v) => !v);
                      setRosterPage(0);
                    },
                  },
                ].map((f) => (
                  <button
                    key={f.label}
                    type="button"
                    aria-pressed={f.active}
                    onClick={f.toggle}
                    className={cn(
                      "btn-press rounded-md px-2 py-1 text-[11px] transition-colors",
                      f.active
                        ? "bg-[var(--ak-prts)]/18 font-medium text-[var(--ak-prts)]"
                        : "bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    {f.label}
                  </button>
                ))}

                <div className="hidden sm:block h-4 w-px bg-[var(--border-hairline)] mx-0.5" />

                <SegmentedControl
                  value={rosterSort}
                  options={[
                    { id: "investment", label: "Built" },
                    { id: "rarity", label: "Rarity" },
                    { id: "name", label: "A–Z" },
                  ]}
                  onChange={(next) => {
                    setRosterSort(next);
                    setRosterPage(0);
                  }}
                />
              </div>
            </div>

            {/* Class filter strip */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {AK_CLASSES.map((cls) => (
                  <button
                    key={cls}
                    type="button"
                    aria-pressed={classFilter === cls}
                    onClick={() => {
                      setClassFilter(cls);
                      setRosterPage(0);
                    }}
                    className={cn(
                      "btn-press rounded-md px-2 py-0.5 text-[11px]",
                      classFilter === cls
                        ? "bg-[var(--bg-hover)] font-medium text-[var(--text-primary)]"
                        : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    {cls}
                  </button>
                ))}
              </div>
              <span className="tabular-nums-ui flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                <Users aria-hidden="true" className="h-3 w-3" />
                {filteredOps.length} of {profile.operators.length}
              </span>
            </div>

            {renderOperatorInspector()}

            {pagedOps.length > 0 ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
                  {pagedOps.map((op) => {
                    const pal = getArknightsRarityPalette(op.rarity);
                    const isSelected = selectedInstId === op.inst_id;
                    const maxMastery = op.skills.reduce(
                      (m, sk) => Math.max(m, sk.specialize_level),
                      0
                    );
                    const potRank = op.potential_rank + 1;
                    return (
                      <button
                        key={op.inst_id}
                        type="button"
                        aria-pressed={isSelected}
                        title={
                          op.module_code
                            ? `${op.name} · ${op.module_code} Stg. ${op.equip_level ?? 1}`
                            : op.name
                        }
                        onClick={() =>
                          setSelectedInstId((cur) =>
                            cur === op.inst_id ? null : op.inst_id
                          )
                        }
                        style={getInteractiveCardStyle(pal.cssVar, isSelected)}
                        className="surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl text-left"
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
                              backgroundPosition: ditherPosition(
                                op.inst_id || op.char_id
                              ),
                            }}
                          />
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[2px]"
                            style={{ backgroundColor: pal.bright }}
                          />
                          <PortraitFrame
                            src={op.portrait_url || op.avatar_url}
                            fallbackSrc={op.avatar_url}
                            alt={op.name}
                            variant="bust"
                            focalPosition={op.portrait_url ? "50% 10%" : "50% 50%"}
                            scrim={false}
                            accentColor={pal.bright}
                            hoverScale
                            className="relative z-10 h-full w-full !bg-transparent"
                          />
                          <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex items-center justify-between gap-1">
                            <span
                              className="tabular-nums-ui rounded-[5px] bg-[#131215]/88 px-1.5 py-0.5 text-[10px] font-semibold leading-none ring-1 ring-white/10"
                              style={{ color: pal.bright }}
                            >
                              {op.rarity}★
                            </span>
                            <span
                              className={cn(
                                "font-mono-tech tabular-nums-ui rounded-[5px] bg-[#131215]/88 px-1.5 py-0.5 text-[10px] font-semibold leading-none ring-1 ring-white/10",
                                potRank <= 1 && "text-[#ece7df]"
                              )}
                              style={potRank > 1 ? { color: pal.bright } : undefined}
                            >
                              P{potRank}
                            </span>
                          </div>
                        </div>

                        <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-2.5 py-2 space-y-1">
                          <div className="flex items-center justify-between gap-1.5 min-w-0">
                            <span
                              title={op.name}
                              className="text-[12px] font-semibold text-[var(--text-primary)] truncate"
                            >
                              {op.name}
                            </span>
                            {maxMastery > 0 ? (
                              <span
                                className="font-mono-tech tabular-nums-ui shrink-0 text-[10.5px] font-bold leading-none"
                                style={{
                                  color:
                                    maxMastery >= 3
                                      ? pal.cssVar
                                      : "var(--ak-prts)",
                                }}
                              >
                                M{maxMastery}
                              </span>
                            ) : op.module_code ? (
                              <span className="font-mono-tech shrink-0 text-[10px] font-semibold leading-none text-[var(--ak-prts)]">
                                {op.module_code}
                              </span>
                            ) : null}
                          </div>
                          <div className="flex items-center justify-between gap-1.5 text-[10.5px] min-w-0">
                            <span className="truncate text-[var(--text-muted)]">
                              {op.profession}
                            </span>
                            <span className="tabular-nums-ui shrink-0 text-[var(--text-secondary)]">
                              E{op.evolve_phase} Lv.{op.level}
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
                        filteredOps.length
                      )}{" "}
                      of {filteredOps.length}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={safeRosterPage === 0}
                        onClick={() => setRosterPage((p) => Math.max(0, p - 1))}
                        className="btn-press inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[11px] disabled:opacity-40 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      >
                        <ChevronLeft aria-hidden="true" className="h-3.5 w-3.5" />
                        <span>Prev</span>
                      </button>
                      <span className="tabular-nums-ui px-1.5 text-[11px]">
                        {safeRosterPage + 1} / {rosterPageCount}
                      </span>
                      <button
                        type="button"
                        disabled={safeRosterPage >= rosterPageCount - 1}
                        onClick={() =>
                          setRosterPage((p) => Math.min(rosterPageCount - 1, p + 1))
                        }
                        className="btn-press inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[11px] disabled:opacity-40 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      >
                        <span>Next</span>
                        <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="surface-strip flex items-center justify-between rounded-xl px-4 py-5 text-[12px] text-[var(--text-muted)]">
                <span>No operators match the active filters.</span>
                <button
                  type="button"
                  onClick={() => {
                    setClassFilter("All");
                    setRosterSearch("");
                    setOnlySixStar(false);
                    setOnlyE2(false);
                    setOnlyM3(false);
                    setOnlyMod(false);
                    setRosterPage(0);
                  }}
                  className="btn-press inline-flex items-center gap-1 text-[var(--text-primary)] hover:underline"
                >
                  <Shield aria-hidden="true" className="h-3 w-3" />
                  <span>Reset filters</span>
                </button>
              </div>
            )}
          </section>
        )}

        {effectiveTab === "depot" && (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="relative flex-1 min-w-[180px] max-w-[260px]">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-subtle)]"
                />
                <input
                  type="text"
                  value={depotSearch}
                  onChange={(e) => {
                    setDepotSearch(e.target.value);
                    setDepotPage(0);
                  }}
                  placeholder="Search warehouse materials…"
                  aria-label="Search Arknights depot"
                  className="h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] pl-8 pr-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] focus:border-[var(--border-strong)]"
                />
              </div>

              <SegmentedControl
                value={depotCategory}
                options={[
                  { id: "all", label: "All" },
                  { id: "upgrade", label: "Materials" },
                  { id: "chips_books", label: "Chips & Books" },
                  { id: "consumable", label: "Consumables" },
                  { id: "other", label: "Other" },
                ]}
                onChange={(next) => {
                  setDepotCategory(next);
                  setDepotPage(0);
                }}
              />
            </div>

            {pagedDepot.length > 0 ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
                  {pagedDepot.map((item: ArknightsDepotItem) => (
                    <div
                      key={item.item_id}
                      title={`${item.name}: ${item.count.toLocaleString()}`}
                      className="surface-card relative flex items-center gap-2.5 overflow-hidden rounded-lg px-2.5 py-2"
                    >
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-0 top-0 h-[1.5px]"
                        style={{ backgroundColor: depotRarityAccent(item.rarity) }}
                      />
                      <SafeIcon
                        src={item.icon_url}
                        alt=""
                        fallbackText={item.name}
                        className="h-8 w-8 shrink-0 rounded-md bg-[var(--bg-icon-well)] p-0.5"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[11.5px] font-medium text-[var(--text-primary)] truncate">
                          {item.name}
                        </div>
                        <div className="tabular-nums-ui text-[11px] font-semibold text-[var(--text-secondary)]">
                          ×{formatCompactCount(item.count)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {depotPageCount > 1 && (
                  <div className="flex items-center justify-between pt-1 text-[11.5px] text-[var(--text-muted)]">
                    <span className="tabular-nums-ui flex items-center gap-1.5">
                      <Package aria-hidden="true" className="h-3.5 w-3.5" />
                      {safeDepotPage * DEPOT_PAGE_SIZE + 1}–
                      {Math.min(
                        (safeDepotPage + 1) * DEPOT_PAGE_SIZE,
                        filteredDepot.length
                      )}{" "}
                      of {filteredDepot.length} items
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={safeDepotPage === 0}
                        onClick={() => setDepotPage((p) => Math.max(0, p - 1))}
                        className="btn-press inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[11px] disabled:opacity-40 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      >
                        <ChevronLeft aria-hidden="true" className="h-3.5 w-3.5" />
                        <span>Prev</span>
                      </button>
                      <span className="tabular-nums-ui px-1.5 text-[11px]">
                        {safeDepotPage + 1} / {depotPageCount}
                      </span>
                      <button
                        type="button"
                        disabled={safeDepotPage >= depotPageCount - 1}
                        onClick={() =>
                          setDepotPage((p) => Math.min(depotPageCount - 1, p + 1))
                        }
                        className="btn-press inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[11px] disabled:opacity-40 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      >
                        <span>Next</span>
                        <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="surface-strip flex items-center justify-between rounded-xl px-4 py-5 text-[12px] text-[var(--text-muted)]">
                <span>No depot items match your search.</span>
                <button
                  type="button"
                  onClick={() => {
                    setDepotSearch("");
                    setDepotCategory("all");
                    setDepotPage(0);
                  }}
                  className="btn-press text-[var(--text-primary)] hover:underline"
                >
                  Reset filters
                </button>
              </div>
            )}
          </section>
        )}
      </ProfileTabPanel>
    </div>
  );
}
