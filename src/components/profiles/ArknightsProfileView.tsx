import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  ArrowUpRight,
  Award,
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  GraduationCap,
  Maximize2,
  Package,
  Radio,
  Search,
  Shield,
} from "../icons";
import { cn } from "../../lib/utils";
import { halcyonToast } from "../../lib/halcyonToast";
import { useLiveSecondClock } from "../../lib/liveStores";
import {
  deckSpring,
  gentleEase,
  instantTransition,
  pillSpring,
  snappySpring,
} from "../../lib/motion";
import { useVisualPrefs } from "../../lib/preferences";
import type {
  ArknightsDepotItem,
  ArknightsOperator,
  ArknightsProfile,
  ArknightsRecruitSlot,
} from "../../lib/tauri";
import { MaskedUid } from "../AccountConnectPrimitives";
import { DotMatrixBar } from "../DotMatrixBar";
import type { SelectOption } from "../HalcyonSelect";
import { ImageLightbox } from "../ImageLightbox";
import { SegmentedControl } from "../SegmentedControl";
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
  getArknightsRarityPalette,
  getInteractiveCardStyle,
  hashProfileDitherOffset,
  useTabDirection,
  type ProfileTabOption,
  type RosterFilterGroup,
} from "./ProfilePrimitives";

const AK_CLASSES = [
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

type RosterSort = "level" | "rarity" | "potential" | "mastery" | "name";
type DepotCategory = "all" | "upgrade" | "chips_books" | "consumable" | "other";

const AK_SORT_OPTIONS: SelectOption[] = [
  { value: "level", label: "Level" },
  { value: "rarity", label: "Rarity" },
  { value: "potential", label: "Potential" },
  { value: "mastery", label: "Mastery" },
  { value: "name", label: "A–Z" },
];

const EMPTY_RECRUIT_SLOTS: ArknightsRecruitSlot[] = [];
const EMPTY_DEPOT: ArknightsDepotItem[] = [];

const AK_INVESTMENT_OPTIONS = [
  { id: "6star", label: "6★", accent: "var(--ak-6star)" },
  { id: "e2", label: "E2", accent: "var(--ak-5star)" },
  { id: "m3", label: "M3", accent: "var(--ak-prts)" },
  { id: "mod", label: "Module", accent: "var(--ak-prts)" },
];

const ROSTER_PAGE_SIZE = 30;
const DEPOT_PAGE_SIZE = 60;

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

function formatSubProfession(raw?: string | null): string {
  if (!raw) return "";
  return raw
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function formatGainDate(gainTime: number): string | null {
  if (!gainTime || gainTime < 1_000_000_000) return null;
  const dt = new Date(gainTime * 1000);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

function buildArknightsDiscordSummary(op: ArknightsOperator): string {
  const subProf = formatSubProfession(op.sub_profession);
  const roleLabel = subProf
    ? `${op.rarity}★ ${op.profession} · ${subProf}`
    : `${op.rarity}★ ${op.profession}`;
  const parts: string[] = [
    `${op.name} (${roleLabel})`,
    `E${op.evolve_phase} Lv.${op.level}`,
    `P${op.potential_rank + 1}`,
    `Trust ${op.trust_pct}%`,
  ];
  if (op.skills.length > 0) {
    const skillsStr = op.skills
      .map((sk) => {
        const rank =
          sk.specialize_level > 0
            ? `M${sk.specialize_level}`
            : `Lv.${op.main_skill_lvl}`;
        const active = sk.index - 1 === op.default_skill_index ? "*" : "";
        return `S${sk.index} ${rank}${active}`;
      })
      .join(" / ");
    parts.push(`Skills: ${skillsStr}`);
  }
  if (op.current_equip) {
    parts.push(
      `Mod: ${op.module_code || "MOD"} Stg.${op.equip_level ?? 1}${
        op.module_name ? ` (${op.module_name})` : ""
      }`
    );
  }
  return parts.join(" · ");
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
  const { enableAnimations } = useVisualPrefs();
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
      <div className="surface-card group relative overflow-hidden rounded-2xl">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Unobstructed native 1560x500 banner art (zero vertical crop, zero text collision) */}
          <div
            className="relative lg:col-span-8 aspect-[1560/500] overflow-hidden bg-[#131215] border-b lg:border-b-0 lg:border-r border-white/[0.06]"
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
                className={cn(
                  "h-full w-full object-cover object-center",
                  enableAnimations &&
                    "transition-transform duration-300 ease-out group-hover:scale-[1.02]"
                )}
              />
            )}
          </div>

          {/* Matte Rhodes Island telemetry bay */}
          <div className="lg:col-span-4 relative flex flex-col justify-between gap-3 bg-[var(--bg-surface)] p-4 overflow-hidden">
            <ProfileDitherOverlay
              className="right-0 bottom-0 h-20 w-36 max-w-[60%] opacity-[0.18]"
              style={{
                maskImage: CORNER_DITHER_BR_MASK,
                WebkitMaskImage: CORNER_DITHER_BR_MASK,
                backgroundPosition: hashProfileDitherOffset(
                  `is:${theme.theme_id}`
                ),
              }}
            />
            <div className="relative z-10 flex items-baseline justify-between gap-2">
              <span
                className="tabular-nums-ui shrink-0 text-[11px] font-semibold tracking-wide"
                style={{ color: accent }}
              >
                {code ?? "IS"}
              </span>
              <span className="font-display tabular-nums-ui text-[20px] font-semibold leading-none text-[var(--text-primary)]">
                <DossierMetricValue value={`Lv. ${theme.reward_level}`} />
              </span>
            </div>

            <div
              title={theme.name}
              className="relative z-10 font-display text-[18px] font-semibold leading-snug text-[var(--text-primary)]"
            >
              {title}
            </div>

            <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-2.5 text-[11.5px]">
              <span>
                <strong className="tabular-nums-ui font-semibold text-[var(--text-primary)]">
                  <DossierMetricValue value={theme.relics_unlocked} />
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
    <div className="surface-card group flex flex-col overflow-hidden rounded-2xl">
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
            className={cn(
              "h-full w-full object-cover object-center",
              enableAnimations &&
                "transition-transform duration-300 ease-out group-hover:scale-[1.02]"
            )}
          />
        )}
      </div>

      {/* Matte telemetry footer below banner */}
      <div className="flex flex-1 flex-col justify-between gap-2 border-t border-white/[0.06] bg-[var(--bg-surface)] px-3.5 py-3">
        <div className="flex items-baseline justify-between gap-2.5">
          <div className="flex min-w-0 items-baseline gap-2">
            <span
              className="tabular-nums-ui shrink-0 text-[10.5px] font-semibold tracking-wide"
              style={{ color: accent }}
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
            <DossierMetricValue value={`Lv. ${theme.reward_level}`} />
          </span>
        </div>

        <div className="flex items-center justify-between gap-3 text-[11.5px]">
          <span>
            <strong className="tabular-nums-ui font-semibold text-[var(--text-primary)]">
              <DossierMetricValue value={theme.relics_unlocked} />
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
 * Subscribes to the shared visibility-aware clock so the parent profile view never re-renders per second.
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
      return Boolean(
        props.base?.drones_max && (props.base.drones_full_ts ?? 0) > 0
      );
    }
    return props.slots.some((s) => s.state === "recruiting" && s.finish_ts > 0);
  })();

  const nowMs = useLiveSecondClock(needsTick);
  const nowSec = Math.floor(nowMs / 1000);

  if (props.kind === "recruit-slot") {
    const { slot } = props;
    const isReady =
      slot.state === "ready" ||
      (slot.state === "recruiting" &&
        slot.finish_ts > 0 &&
        slot.finish_ts <= nowSec);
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

const AK_SPLASH_CDN_BASE =
  "https://raw.githubusercontent.com/yuanyan3060/ArknightsGameResource/main/skin/";

function resolveArknightsSplashCandidates(op: ArknightsOperator): string[] {
  const raw: string[] = [];
  const skinId = (op.skin_id ?? "").trim();
  const charId = (op.char_id ?? "").trim();

  // Candidate 1: Equipped outfit skin or explicit skin_id full splash
  if (skinId) {
    if (skinId.includes("@")) {
      raw.push(
        `${AK_SPLASH_CDN_BASE}${skinId
          .replace(/@/g, "_")
          .replace(/#/g, "%23")}b.png`
      );
    } else if (skinId.includes("#")) {
      raw.push(`${AK_SPLASH_CDN_BASE}${skinId.replace(/#/g, "_")}b.png`);
    }
  }

  // Candidate 2: E2 / E1 full splash derived from char_id + evolve_phase
  if (charId) {
    raw.push(
      `${AK_SPLASH_CDN_BASE}${charId}_${op.evolve_phase >= 2 ? 2 : 1}b.png`
    );
    // Candidate 3: E1 full splash fallback if E2 missed
    raw.push(`${AK_SPLASH_CDN_BASE}${charId}_1b.png`);
  }

  // Final fallbacks: portrait_url then avatar_url
  if (op.portrait_url?.trim()) raw.push(op.portrait_url.trim());
  if (op.avatar_url?.trim()) raw.push(op.avatar_url.trim());

  const seen = new Set<string>();
  const out: string[] = [];
  for (const url of raw) {
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push(url);
  }
  return out;
}

function ArknightsSplashStage({
  op,
  accentBright,
  variant = "studio",
  onOpenLightbox,
}: {
  op: ArknightsOperator;
  accentBright: string;
  variant?: "spotlight" | "studio";
  onOpenLightbox: (src: string) => void;
}) {
  const { enableAnimations } = useVisualPrefs();
  const candidates = useMemo(
    () => resolveArknightsSplashCandidates(op),
    [op.char_id, op.skin_id, op.evolve_phase, op.portrait_url, op.avatar_url]
  );

  const [candidateIdx, setCandidateIdx] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const activeSrc = candidates[candidateIdx] ?? null;
  const isFullSplash = Boolean(
    activeSrc && activeSrc.startsWith(AK_SPLASH_CDN_BASE)
  );

  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setLoaded(true);
    }
  }, [activeSrc]);

  const handleLoad = useCallback(
    (e: React.SyntheticEvent<HTMLImageElement>) => {
      if (e.currentTarget.naturalWidth > 0) {
        setLoaded(true);
      } else {
        setLoaded(false);
        setCandidateIdx((idx) => idx + 1);
      }
    },
    []
  );

  const handleError = useCallback(() => {
    setLoaded(false);
    setCandidateIdx((idx) => idx + 1);
  }, []);

  const initials = (op.name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

  return (
    <button
      type="button"
      disabled={!activeSrc}
      onClick={() => {
        if (activeSrc) onOpenLightbox(activeSrc);
      }}
      aria-label={`View full-resolution splash illustration for ${op.name}`}
      className={cn(
        "group/splash relative flex h-full w-full items-center justify-center overflow-hidden text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-white/25",
        activeSrc ? "cursor-zoom-in" : "cursor-default"
      )}
    >
      {/* Subtle studio shimmer while high-res transparent splash decodes */}
      {activeSrc && (
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-6 flex items-center justify-center transition-opacity duration-300",
            loaded ? "opacity-0" : "opacity-100"
          )}
        >
          <div className="skeleton-box h-full w-full max-w-[260px] rounded-2xl opacity-25" />
        </div>
      )}

      {activeSrc ? (
        <img
          ref={imgRef}
          key={activeSrc}
          src={activeSrc}
          alt={
            op.skin_name
              ? `${op.name} — ${op.skin_name}`
              : `${op.name} full illustration`
          }
          decoding="async"
          draggable={false}
          onLoad={handleLoad}
          onError={handleError}
          className={cn(
            "relative z-10 h-full w-full select-none",
            isFullSplash
              ? cn(
                  "object-cover",
                  variant === "spotlight"
                    ? "object-[50%_24%] scale-[1.52]"
                    : "object-[50%_22%] scale-[1.42]"
                )
              : "object-cover object-[50%_18%]",
            enableAnimations
              ? variant === "spotlight"
                ? isFullSplash
                  ? "transition-[opacity,transform] duration-300 ease-out group-hover/splash:scale-[1.57]"
                  : "transition-[opacity,transform] duration-300 ease-out group-hover/splash:scale-[1.04]"
                : isFullSplash
                ? "transition-[opacity,transform] duration-300 ease-out group-hover/splash:scale-[1.46]"
                : "transition-[opacity,transform] duration-300 ease-out group-hover/splash:scale-[1.03]"
              : "transition-opacity duration-150",
            loaded ? "opacity-100" : "opacity-0"
          )}
        />
      ) : (
        <div
          className="relative z-10 flex h-full w-full items-center justify-center font-display text-[22px] font-semibold tracking-tight opacity-60"
          style={{ color: accentBright }}
        >
          {initials}
        </div>
      )}

      {/* Quiet hover/focus expand affordance */}
      {activeSrc && loaded && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-3 z-30 inline-flex items-center gap-1 rounded-md bg-[#131215]/80 px-2 py-1 text-[10.5px] font-medium text-[#ece7df]/90 opacity-0 transition-opacity duration-150 group-hover/splash:opacity-100 group-focus-visible/splash:opacity-100"
        >
          <Maximize2 className="h-3 w-3" />
          <span>Full art</span>
        </span>
      )}
    </button>
  );
}

export function ArknightsProfileView({
  profile,
}: {
  profile: ArknightsProfile;
}) {
  const { enableAnimations, showDitherTextures } = useVisualPrefs();
  const [activeTab, setActiveTab] = useState<AkTab>("overview");

  // Full-Bleed Operator Artbook Build Studio state
  const [studioInstId, setStudioInstId] = useState<string | null>(null);
  const [returnTab, setReturnTab] = useState<AkTab>("overview");
  const [studioDir, setStudioDir] = useState<1 | -1>(1);

  // Live Spotlight state (Summary Band 1)
  const [spotlightInstId, setSpotlightInstId] = useState<string | null>(null);
  const [spotlightDir, setSpotlightDir] = useState<1 | -1>(1);
  const [spotlightCopied, setSpotlightCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  // Header banner candidate fallback state
  const [bannerCandidateIdx, setBannerCandidateIdx] = useState(0);

  // Lightbox state
  const [splashLightbox, setSplashLightbox] = useState<{
    src: string;
    label: string;
    subtitle: string;
  } | null>(null);
  const lightboxOpenRef = useRef(false);
  lightboxOpenRef.current = Boolean(splashLightbox);

  // Roster filters (multi-select)
  const [selectedClasses, setSelectedClasses] = useState<string[]>([]);
  const [selectedInvestment, setSelectedInvestment] = useState<string[]>([]);
  const [rosterSearch, setRosterSearch] = useState("");
  const deferredRosterSearch = useDeferredValue(rosterSearch);
  const [rosterSort, setRosterSort] = useState<RosterSort>("level");
  const [rosterPage, setRosterPage] = useState(0);

  // Depot filters
  const [depotSearch, setDepotSearch] = useState("");
  const [depotCategory, setDepotCategory] = useState<DepotCategory>("all");
  const [depotPage, setDepotPage] = useState(0);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const headerBannerCandidates = useMemo(() => {
    const urls: { src: string; isPortrait: boolean }[] = [];
    const seen = new Set<string>();
    const add = (src: string | null | undefined, isPortrait: boolean) => {
      const clean = (src ?? "").trim();
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      urls.push({ src: clean, isPortrait });
    };
    add(profile.banner_url, false);
    if (profile.secretary) {
      for (const candidate of resolveArknightsSplashCandidates(profile.secretary)) {
        add(candidate, true);
      }
      add(profile.secretary.portrait_url, true);
    }
    return urls;
  }, [profile.banner_url, profile.secretary]);

  useEffect(() => {
    setBannerCandidateIdx(0);
  }, [headerBannerCandidates]);

  const activeHeaderBanner = headerBannerCandidates[bannerCandidateIdx] ?? null;

  const toggleClass = useCallback((cls: string) => {
    setSelectedClasses((prev) =>
      prev.includes(cls) ? prev.filter((c) => c !== cls) : [...prev, cls]
    );
    setRosterPage(0);
  }, []);

  const toggleInvestment = useCallback((key: string) => {
    setSelectedInvestment((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
    setRosterPage(0);
  }, []);

  const clearRosterFilters = useCallback(() => {
    setSelectedClasses([]);
    setSelectedInvestment([]);
    setRosterSearch("");
    setRosterPage(0);
  }, []);

  const jumpToFilteredRoster = useCallback((investmentKey: string) => {
    setStudioInstId(null);
    setActiveTab("roster");
    setRosterSearch("");
    setSelectedClasses([]);
    setSelectedInvestment([investmentKey]);
    setRosterPage(0);
  }, []);

  const recruitSlots = profile.recruit_slots ?? EMPTY_RECRUIT_SLOTS;
  const depotItems = profile.depot ?? EMPTY_DEPOT;
  const baseRooms = profile.base?.rooms ?? [];
  const training = profile.base?.training ?? null;

  const operatorIds = useMemo(() => {
    const set = new Set<string>();
    for (const o of profile.operators) set.add(o.inst_id);
    for (const o of profile.support_units) set.add(o.inst_id);
    if (profile.secretary) set.add(profile.secretary.inst_id);
    return set;
  }, [profile.operators, profile.support_units, profile.secretary]);

  // Unified Assistant (Secretary) + Support Units showcase (deduplicated if secretary is also a support unit)
  const showcaseEntries = useMemo(() => {
    const list: {
      op: ArknightsOperator;
      role: "Assistant" | "Assistant · Support" | "Support";
    }[] = [];
    const sec = profile.secretary;
    if (sec) {
      const alsoSupport = profile.support_units.some(
        (u) => u.inst_id === sec.inst_id
      );
      list.push({
        op: sec,
        role: alsoSupport ? "Assistant · Support" : "Assistant",
      });
    }
    for (const u of profile.support_units) {
      if (sec && u.inst_id === sec.inst_id) continue;
      list.push({ op: u, role: "Support" });
    }
    return list;
  }, [profile.secretary, profile.support_units]);

  // Active Spotlight Operator (defaults to Assistant / first showcase unit)
  const spotlightEntry = useMemo(() => {
    if (showcaseEntries.length === 0) return null;
    if (spotlightInstId) {
      const match = showcaseEntries.find(
        (e) => e.op.inst_id === spotlightInstId
      );
      if (match) return match;
    }
    return showcaseEntries[0];
  }, [showcaseEntries, spotlightInstId]);

  const spotlightOp = spotlightEntry?.op ?? null;
  const spotlightRole = spotlightEntry?.role ?? "Assistant";
  const spotlightPal = useMemo(
    () =>
      spotlightOp
        ? getArknightsRarityPalette(spotlightOp.rarity)
        : getArknightsRarityPalette(6),
    [spotlightOp]
  );

  const selectSpotlight = useCallback(
    (nextInstId: string) => {
      const currentId = spotlightInstId ?? showcaseEntries[0]?.op.inst_id;
      if (nextInstId === currentId) return;
      const curIdx = showcaseEntries.findIndex(
        (e) => e.op.inst_id === currentId
      );
      const nextIdx = showcaseEntries.findIndex(
        (e) => e.op.inst_id === nextInstId
      );
      setSpotlightDir(nextIdx >= curIdx ? 1 : -1);
      setSpotlightInstId(nextInstId);
    },
    [showcaseEntries, spotlightInstId]
  );

  const spotlightBuildSummary = useMemo(
    () => (spotlightOp ? buildArknightsDiscordSummary(spotlightOp) : null),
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

  // Resources & Mastery Snapshot Strip (Band 2 below Spotlight — holds Orundum & Originite Prime so Header stays razor-clean!)
  const resourceMasteryCells = useMemo(() => {
    const ops = profile.operators;
    const hasOps = ops.length > 0;
    const sixStarCount = ops.filter((o) => o.rarity >= 6).length;
    const e2Count = hasOps
      ? ops.filter((o) => o.evolve_phase >= 2).length
      : profile.e2_count;
    const m3Total = hasOps
      ? ops.reduce(
          (sum, o) =>
            sum + o.skills.filter((s) => s.specialize_level >= 3).length,
          0
        )
      : profile.m3_skill_count;
    const modulesUnlocked = ops.reduce(
      (sum, o) =>
        sum +
        (o.module_count && o.module_count > 0
          ? o.module_count
          : o.current_equip
          ? 1
          : 0),
      0
    );

    return [
      {
        label: "Orundum",
        value: profile.orundum,
        accent: "var(--ak-prts)",
        filterKey: null as string | null,
      },
      {
        label: "Originite Prime",
        value: profile.originite_prime,
        accent: "var(--ak-5star)",
        filterKey: null as string | null,
      },
      {
        label: "6★ Operators",
        value: sixStarCount,
        accent: "var(--ak-6star)",
        filterKey: hasOps ? "6star" : null,
      },
      {
        label: "Elite 2",
        value: e2Count,
        accent: "var(--ak-5star)",
        filterKey: hasOps ? "e2" : null,
      },
      {
        label: "M3 Skills",
        value: m3Total,
        accent: "var(--ak-prts)",
        filterKey: hasOps ? "m3" : null,
      },
      {
        label: "Modules",
        value: modulesUnlocked,
        accent: "var(--text-primary)",
        filterKey: hasOps ? "mod" : null,
      },
    ];
  }, [
    profile.operators,
    profile.orundum,
    profile.originite_prime,
    profile.e2_count,
    profile.m3_skill_count,
  ]);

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

  const operatorMasteryMap = useMemo(() => {
    const map = new Map<string, { totalMastery: number; maxMastery: number }>();
    for (const op of profile.operators) {
      let totalMastery = 0;
      let maxMastery = 0;
      for (const sk of op.skills) {
        totalMastery += sk.specialize_level;
        if (sk.specialize_level > maxMastery) {
          maxMastery = sk.specialize_level;
        }
      }
      map.set(op.inst_id, { totalMastery, maxMastery });
    }
    return map;
  }, [profile.operators]);

  // Filtered & sorted full roster (memoized for instant responsiveness across 386+ operators)
  const filteredOps = useMemo(() => {
    const q = deferredRosterSearch.trim().toLowerCase();
    const classSet = new Set(selectedClasses.map((c) => c.toLowerCase()));
    const onlySixStar = selectedInvestment.includes("6star");
    const onlyE2 = selectedInvestment.includes("e2");
    const onlyM3 = selectedInvestment.includes("m3");
    const onlyMod = selectedInvestment.includes("mod");

    const list = profile.operators.filter((op) => {
      if (classSet.size > 0 && !classSet.has(op.profession.toLowerCase())) {
        return false;
      }
      if (onlySixStar && op.rarity < 6) return false;
      if (onlyE2 && op.evolve_phase < 2) return false;
      if (onlyM3 && (operatorMasteryMap.get(op.inst_id)?.maxMastery ?? 0) < 3) {
        return false;
      }
      if (onlyMod && !op.current_equip) return false;
      if (
        q &&
        !op.name.toLowerCase().includes(q) &&
        !op.profession.toLowerCase().includes(q) &&
        !(op.sub_profession || "").toLowerCase().includes(q) &&
        !(op.module_code || "").toLowerCase().includes(q) &&
        !(op.module_name || "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (rosterSort === "name") return a.name.localeCompare(b.name);
      const aStats = operatorMasteryMap.get(a.inst_id);
      const bStats = operatorMasteryMap.get(b.inst_id);
      const aM = aStats?.totalMastery ?? 0;
      const bM = bStats?.totalMastery ?? 0;
      if (rosterSort === "rarity") {
        return (
          b.rarity - a.rarity ||
          b.evolve_phase - a.evolve_phase ||
          b.level - a.level ||
          bM - aM ||
          a.name.localeCompare(b.name)
        );
      }
      if (rosterSort === "potential") {
        return (
          b.potential_rank - a.potential_rank ||
          b.rarity - a.rarity ||
          b.evolve_phase - a.evolve_phase ||
          b.level - a.level ||
          a.name.localeCompare(b.name)
        );
      }
      if (rosterSort === "mastery") {
        const aMax = aStats?.maxMastery ?? 0;
        const bMax = bStats?.maxMastery ?? 0;
        return (
          bM - aM ||
          bMax - aMax ||
          (b.equip_level ?? 0) - (a.equip_level ?? 0) ||
          b.evolve_phase - a.evolve_phase ||
          b.level - a.level ||
          a.name.localeCompare(b.name)
        );
      }
      // "level" (default): Elite promotion + level, then rarity & investment
      return (
        b.evolve_phase - a.evolve_phase ||
        b.level - a.level ||
        b.rarity - a.rarity ||
        bM - aM ||
        (b.equip_level ?? 0) - (a.equip_level ?? 0) ||
        a.name.localeCompare(b.name)
      );
    });
    return sorted;
  }, [
    profile.operators,
    operatorMasteryMap,
    selectedClasses,
    selectedInvestment,
    deferredRosterSearch,
    rosterSort,
  ]);

  const rosterFilterGroups = useMemo<RosterFilterGroup[]>(
    () => [
      {
        id: "class",
        label: "Class",
        options: AK_CLASSES.map((cls) => ({ id: cls, label: cls })),
        selected: selectedClasses,
        onToggle: toggleClass,
        onClear: () => {
          setSelectedClasses([]);
          setRosterPage(0);
        },
      },
      {
        id: "investment",
        label: "Investment",
        options: AK_INVESTMENT_OPTIONS,
        selected: selectedInvestment,
        onToggle: toggleInvestment,
        onClear: () => {
          setSelectedInvestment([]);
          setRosterPage(0);
        },
      },
    ],
    [selectedClasses, selectedInvestment, toggleClass, toggleInvestment]
  );

  const rosterPageCount = Math.max(
    1,
    Math.ceil(filteredOps.length / ROSTER_PAGE_SIZE)
  );
  const safeRosterPage = Math.min(rosterPage, rosterPageCount - 1);
  const pagedOps = useMemo(
    () =>
      filteredOps.slice(
        safeRosterPage * ROSTER_PAGE_SIZE,
        (safeRosterPage + 1) * ROSTER_PAGE_SIZE
      ),
    [filteredOps, safeRosterPage]
  );

  // Filtered depot
  const filteredDepot = useMemo(() => {
    const q = depotSearch.trim().toLowerCase();
    return depotItems.filter((item) => {
      if (depotCategory !== "all" && item.category !== depotCategory) {
        return false;
      }
      if (q && !item.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [depotItems, depotCategory, depotSearch]);

  const depotPageCount = Math.max(
    1,
    Math.ceil(filteredDepot.length / DEPOT_PAGE_SIZE)
  );
  const safeDepotPage = Math.min(depotPage, depotPageCount - 1);
  const pagedDepot = useMemo(
    () =>
      filteredDepot.slice(
        safeDepotPage * DEPOT_PAGE_SIZE,
        (safeDepotPage + 1) * DEPOT_PAGE_SIZE
      ),
    [filteredDepot, safeDepotPage]
  );

  /* ===========================
     OPERATOR ARTBOOK BUILD STUDIO STATE
  =========================== */

  const openStudio = useCallback((instId: string, fromTab: AkTab) => {
    setReturnTab(fromTab);
    setStudioDir(1);
    setStudioInstId(instId);
  }, []);

  const closeStudio = useCallback(() => {
    if (lightboxOpenRef.current) return;
    setStudioInstId(null);
    setActiveTab(returnTab);
  }, [returnTab]);

  useEffect(() => {
    if (!studioInstId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (
        e.defaultPrevented ||
        lightboxOpenRef.current ||
        document.querySelector('[role="dialog"]')
      ) {
        return;
      }
      e.preventDefault();
      closeStudio();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [studioInstId, closeStudio]);

  const studioOp: ArknightsOperator | null = useMemo(() => {
    if (!studioInstId) return null;
    return (
      (profile.secretary?.inst_id === studioInstId ? profile.secretary : null) ??
      profile.support_units.find((o) => o.inst_id === studioInstId) ??
      profile.operators.find((o) => o.inst_id === studioInstId) ??
      null
    );
  }, [studioInstId, profile]);

  const studioPal = useMemo(
    () =>
      studioOp
        ? getArknightsRarityPalette(studioOp.rarity)
        : getArknightsRarityPalette(6),
    [studioOp]
  );

  const studioNavList = useMemo<ArknightsOperator[]>(() => {
    if (!studioInstId) return [];
    if (
      returnTab === "roster" &&
      filteredOps.some((o) => o.inst_id === studioInstId)
    ) {
      return filteredOps;
    }
    if (
      returnTab === "overview" &&
      showcaseEntries.some((e) => e.op.inst_id === studioInstId)
    ) {
      return showcaseEntries.map((e) => e.op);
    }
    if (filteredOps.some((o) => o.inst_id === studioInstId)) {
      return filteredOps;
    }
    return profile.operators;
  }, [studioInstId, returnTab, filteredOps, showcaseEntries, profile.operators]);

  const studioNavIndex = useMemo(
    () =>
      studioInstId
        ? studioNavList.findIndex((o) => o.inst_id === studioInstId)
        : -1,
    [studioNavList, studioInstId]
  );

  const navigateStudio = useCallback(
    (delta: -1 | 1) => {
      if (studioNavList.length <= 1 || studioNavIndex < 0) return;
      const nextIdx =
        (studioNavIndex + delta + studioNavList.length) % studioNavList.length;
      const nextOp = studioNavList[nextIdx];
      if (!nextOp) return;
      setStudioDir(delta);
      setStudioInstId(nextOp.inst_id);
      if (returnTab === "roster" && studioNavList === filteredOps) {
        setRosterPage(Math.floor(nextIdx / ROSTER_PAGE_SIZE));
      } else if (
        returnTab === "overview" &&
        showcaseEntries.some((e) => e.op.inst_id === nextOp.inst_id)
      ) {
        setSpotlightDir(delta);
        setSpotlightInstId(nextOp.inst_id);
      }
    },
    [studioNavList, studioNavIndex, returnTab, filteredOps, showcaseEntries]
  );

  const handlePrevStudioOp = useCallback(
    () => navigateStudio(-1),
    [navigateStudio]
  );
  const handleNextStudioOp = useCallback(
    () => navigateStudio(1),
    [navigateStudio]
  );

  const studioBuildSummary = useMemo(
    () => (studioOp ? buildArknightsDiscordSummary(studioOp) : null),
    [studioOp]
  );

  const handleOpenSplashLightbox = useCallback(
    (src: string, op: ArknightsOperator) => {
      const skinName = op.skin_name?.trim();
      const skinGroup = op.skin_group?.trim();
      const artTitle =
        skinName ||
        (op.evolve_phase >= 2
          ? "Elite 2 Illustration"
          : "Default Illustration");
      // Avoid passing a 4-digit year string to ImageLightbox's timestamp prop
      // (which parses 4-digit years as capture timestamps).
      const hasFourDigitYear = Boolean(skinGroup && /\b\d{4}\b/.test(skinGroup));
      const label =
        skinGroup && hasFourDigitYear
          ? `${op.name} — ${artTitle} · ${skinGroup}`
          : `${op.name} — ${artTitle}`;
      const subtitle =
        skinGroup && !hasFourDigitYear
          ? skinGroup
          : `E${op.evolve_phase} · Lv. ${op.level}`;
      setSplashLightbox({ src, label, subtitle });
    },
    []
  );

  useEffect(() => {
    setSplashLightbox(null);
  }, [studioInstId]);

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

  // Razor-clean 4-metric inline header readout (Orundum & Originite Prime live cleanly in Band 2 Summary strip)
  const headerMetrics = useMemo(
    () => [
      { label: "Operators", value: profile.operator_count },
      { label: "Elite 2", value: profile.e2_count, accent: "var(--ak-6star)" },
      { label: "M3 skills", value: profile.m3_skill_count },
      { label: "Medals", value: profile.medals.total_unlocked },
    ],
    [
      profile.operator_count,
      profile.e2_count,
      profile.m3_skill_count,
      profile.medals.total_unlocked,
    ]
  );

  const hasBaseOrRecruit = Boolean(profile.base) || recruitSlots.length > 0;
  const hasDepot = depotItems.length > 0;

  const tabOptions = useMemo<ProfileTabOption<AkTab>[]>(() => {
    const opts: ProfileTabOption<AkTab>[] = [
      { id: "overview", label: "Summary" },
    ];
    if (hasBaseOrRecruit) {
      opts.push({ id: "base", label: "Base & Recruit", badge: baseBadge });
    }
    if (profile.operators.length > 0) {
      opts.push({
        id: "roster",
        label: "Roster",
        count: profile.operators.length,
      });
    }
    if (hasDepot) {
      opts.push({
        id: "depot",
        label: "Depot",
        count: depotItems.length,
      });
    }
    return opts;
  }, [
    hasBaseOrRecruit,
    baseBadge,
    profile.operators.length,
    hasDepot,
    depotItems.length,
  ]);

  const effectiveTab: AkTab = tabOptions.some((t) => t.id === activeTab)
    ? activeTab
    : "overview";
  const tabDir = useTabDirection(effectiveTab, AK_TAB_ORDER);

  /* ===========================
     FULL-BLEED OPERATOR ARTBOOK BUILD STUDIO
  =========================== */

  const renderOperatorBuildStudio = () => {
    if (!studioOp) return null;

    const subProf = formatSubProfession(studioOp.sub_profession);
    const trustPctClamped = Math.min(
      100,
      Math.round((studioOp.trust_pct / 200) * 100)
    );
    const m3Count = studioOp.skills.filter((s) => s.specialize_level >= 3).length;
    const totalMasteryRanks = studioOp.skills.reduce(
      (sum, s) => sum + s.specialize_level,
      0
    );
    const activeSkill =
      studioOp.skills[studioOp.default_skill_index] ?? studioOp.skills[0];
    const gainDateLabel = formatGainDate(studioOp.gain_time);
    const isAssistant = profile.secretary?.inst_id === studioOp.inst_id;
    const isSupport = profile.support_units.some(
      (u) => u.inst_id === studioOp.inst_id
    );
    const studioRoleNote =
      isAssistant && isSupport
        ? "Assistant · Support"
        : isAssistant
        ? "Assistant"
        : isSupport
        ? "Support"
        : null;

    const backLabel =
      returnTab === "roster"
        ? "Back to Roster"
        : returnTab === "base"
        ? "Back to Base & Recruit"
        : "Back to Summary";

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
              <span>{backLabel}</span>
            </button>

            <span
              aria-hidden="true"
              className="h-4 w-px shrink-0 bg-white/[0.09]"
            />

            <h2 className="font-display text-[20px] font-semibold tracking-[-0.02em] leading-none text-[var(--text-primary)] truncate">
              {studioOp.name}
            </h2>

            <div className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--text-muted)]">
              <span
                className="tabular-nums-ui font-semibold"
                style={{ color: studioPal.cssVar }}
              >
                {studioOp.rarity}★
              </span>
              <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                ·
              </span>
              <span className="text-[var(--text-secondary)]">
                {studioOp.profession}
                {subProf ? ` · ${subProf}` : ""}
              </span>
              <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                ·
              </span>
              <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                <span style={{ color: studioPal.cssVar }}>
                  E{studioOp.evolve_phase}
                </span>{" "}
                Lv. {studioOp.level}
              </span>
              <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                ·
              </span>
              <ProgressionPips
                count={studioOp.potential_rank + 1}
                max={6}
                shape="bar"
                color={studioPal.cssVar}
                label={`P${studioOp.potential_rank + 1}`}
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

        {/* Full-Stage Operator Artbook Canvas — Zero-Void, Single-Viewport 1180x760 Fit */}
        <div className="mt-4 surface-card-lifted rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[416px] lg:h-[438px]">
          {/* Left (5) — Full-Body High-Res E2 / Skin Illustration Stage */}
          <div
            className="relative min-h-[300px] lg:min-h-0 lg:col-span-5 overflow-hidden bg-[var(--bg-notes-card)] transition-[background] duration-300"
            style={{
              background: `radial-gradient(circle at 46% 36%, color-mix(in srgb, ${studioPal.bright} 22%, transparent), var(--bg-notes-card) 76%)`,
            }}
          >
            <AnimatePresence initial={false} custom={studioDir}>
              <motion.div
                key={`${studioOp.inst_id}:${studioOp.skin_id}:${studioOp.evolve_phase}`}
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
                <ArknightsSplashStage
                  op={studioOp}
                  accentBright={studioPal.bright}
                  variant="studio"
                  onOpenLightbox={(src) =>
                    handleOpenSplashLightbox(src, studioOp)
                  }
                />
              </motion.div>
            </AnimatePresence>

            {/* Soft right-edge dissolve into right tactical column */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-20 hidden lg:block"
              style={{
                background:
                  "linear-gradient(to right, transparent 66%, color-mix(in srgb, var(--bg-notes-card) 68%, transparent) 88%, var(--bg-notes-card) 100%)",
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
            {/* Quiet translucent bottom-left artbook plate watermark */}
            <div className="pointer-events-none absolute bottom-3.5 left-4 z-30 flex flex-col gap-0.5 select-none [text-shadow:0_1px_6px_rgba(12,11,14,0.95)]">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]/85">
                <span>
                  {studioOp.profession}
                  {subProf ? ` · ${subProf}` : ""}
                </span>
                {studioRoleNote && (
                  <>
                    <span
                      aria-hidden="true"
                      className="text-[var(--text-subtle)]/65"
                    >
                      ·
                    </span>
                    <span className="text-[var(--ak-prts)]">
                      {studioRoleNote}
                    </span>
                  </>
                )}
              </div>
              {studioOp.rarity > 0 && (
                <div
                  aria-label={`${studioOp.rarity} star`}
                  className="text-[11px] leading-none tracking-[0.14em]"
                  style={{ color: studioPal.bright }}
                >
                  {"★".repeat(Math.min(6, Math.max(1, studioOp.rarity)))}
                </div>
              )}
            </div>
          </div>

          {/* Right (7) — Zero-Void Hairline Tactical Sheet */}
          <motion.div
            key={`ak-studio-sheet-${studioOp.inst_id}`}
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
              "lg:col-span-7 relative z-10 flex flex-col divide-y divide-white/[0.06] overflow-hidden border-t lg:border-t-0 lg:border-l border-white/[0.06]",
              showDitherTextures && "surface-dot-grid"
            )}
          >
            <ProfileDitherOverlay
              className="right-0 top-0 h-28 w-52 max-w-[46%] opacity-[0.22]"
              style={{
                maskImage: CORNER_DITHER_TR_MASK,
                WebkitMaskImage: CORNER_DITHER_TR_MASK,
                backgroundPosition: hashProfileDitherOffset(
                  `ak-studio:${studioOp.inst_id}`
                ),
              }}
            />

            {/* Band A — Top Readout Strip: Promotion, Potential, Trust, Base Skill Rank */}
            <div className="relative z-10 px-5 py-3 space-y-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-[11px] font-medium text-[var(--text-subtle)]">
                  Operator dossier
                </span>
                <span className="tabular-nums-ui text-[11.5px] text-[var(--text-muted)]">
                  {studioOp.profession}
                  {subProf ? ` · ${subProf}` : ""}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-3 sm:divide-x sm:divide-white/[0.06]">
                {/* Promotion & Level */}
                <div className="min-w-0 sm:pr-3">
                  <div className="text-[10.5px] font-medium text-[var(--text-subtle)]">
                    Promotion
                  </div>
                  <div className="mt-1 font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)] whitespace-nowrap">
                    <span style={{ color: studioPal.cssVar }}>
                      E{studioOp.evolve_phase}
                    </span>{" "}
                    <span className="text-[15px] font-medium text-[var(--text-secondary)]">
                      Lv. {studioOp.level}
                    </span>
                  </div>
                  <div className="mt-1.5 text-[10.5px] text-[var(--text-muted)]">
                    Elite {studioOp.evolve_phase} rank
                  </div>
                </div>

                {/* Potential */}
                <div className="min-w-0 sm:px-3.5">
                  <div className="text-[10.5px] font-medium text-[var(--text-subtle)]">
                    Potential
                  </div>
                  <div className="mt-1 font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
                    P{studioOp.potential_rank + 1}
                    <span className="ml-0.5 text-[12px] font-normal text-[var(--text-subtle)]">
                      /6
                    </span>
                  </div>
                  <div className="mt-2">
                    <ProgressionPips
                      count={studioOp.potential_rank + 1}
                      max={6}
                      shape="bar"
                      color={studioPal.cssVar}
                      compact
                    />
                  </div>
                </div>

                {/* Trust */}
                <div className="min-w-0 sm:px-3.5">
                  <div className="text-[10.5px] font-medium text-[var(--text-subtle)]">
                    Trust
                  </div>
                  <div className="mt-1 font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
                    <DossierMetricValue value={`${studioOp.trust_pct}%`} />
                  </div>
                  <div className="mt-2.5 h-[3px] w-full overflow-hidden rounded-full bg-white/[0.07]">
                    <div
                      className="h-full rounded-full transition-[width] duration-300 ease-[var(--ease-out)]"
                      style={{
                        width: `${trustPctClamped}%`,
                        backgroundColor: studioPal.bright,
                      }}
                    />
                  </div>
                </div>

                {/* Base Skill Rank */}
                <div className="min-w-0 sm:pl-3.5">
                  <div className="text-[10.5px] font-medium text-[var(--text-subtle)]">
                    Base skill
                  </div>
                  <div className="mt-1 font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)] whitespace-nowrap">
                    Rank {studioOp.main_skill_lvl}
                  </div>
                  <div className="mt-1.5 tabular-nums-ui text-[10.5px] text-[var(--text-muted)]">
                    {m3Count > 0
                      ? `${m3Count} skill${m3Count === 1 ? "" : "s"} M3`
                      : totalMasteryRanks > 0
                      ? `${totalMasteryRanks} mastery ranks`
                      : "Standard rank"}
                  </div>
                </div>
              </div>
            </div>

            {/* Band B — Hairline 3-Column Skill Masteries Board (Zero Boxy Sub-Cards) */}
            <div className="relative z-10 flex flex-col">
              <div className="flex items-center justify-between gap-2 px-5 pt-3 pb-2">
                <span className="text-[11px] font-medium text-[var(--text-subtle)]">
                  Skill masteries
                </span>
                {activeSkill && (
                  <span className="tabular-nums-ui inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 rounded-full bg-[var(--ak-prts)]"
                    />
                    <span>
                      Equipped: Skill {activeSkill.index}
                      {activeSkill.specialize_level > 0
                        ? ` · M${activeSkill.specialize_level}`
                        : ` · Lv. ${studioOp.main_skill_lvl}`}
                    </span>
                  </span>
                )}
              </div>

              {studioOp.skills.length > 0 ? (
                <div
                  className={cn(
                    "grid border-t border-white/[0.05] divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06]",
                    studioOp.skills.length === 1
                      ? "grid-cols-1"
                      : studioOp.skills.length === 2
                      ? "grid-cols-1 sm:grid-cols-2"
                      : "grid-cols-1 sm:grid-cols-3"
                  )}
                >
                  {studioOp.skills.map((sk) => {
                    const isDefault =
                      sk.index - 1 === studioOp.default_skill_index;
                    const mastery = sk.specialize_level;
                    return (
                      <div
                        key={sk.skill_id}
                        className="flex flex-col justify-between gap-2.5 px-5 py-3 transition-colors"
                        style={
                          isDefault
                            ? {
                                backgroundColor:
                                  "color-mix(in srgb, var(--ak-prts) 5.5%, transparent)",
                              }
                            : undefined
                        }
                      >
                        <div className="flex items-center justify-between gap-2 text-[11.5px]">
                          <span className="tabular-nums-ui font-medium text-[var(--text-muted)]">
                            Skill {sk.index}
                          </span>
                          {isDefault && (
                            <span className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-[var(--ak-prts)]">
                              <span
                                aria-hidden="true"
                                className="h-1.5 w-1.5 rounded-full bg-[var(--ak-prts)]"
                              />
                              Active
                            </span>
                          )}
                        </div>

                        <div className="flex items-end justify-between gap-3">
                          <div
                            className="font-display tabular-nums-ui text-[26px] font-semibold leading-none tracking-[-0.02em]"
                            style={{
                              color:
                                mastery >= 3
                                  ? studioPal.cssVar
                                  : mastery > 0
                                  ? "var(--ak-prts)"
                                  : "var(--text-primary)",
                            }}
                          >
                            {mastery > 0
                              ? `M${mastery}`
                              : `Lv. ${studioOp.main_skill_lvl}`}
                          </div>

                          {/* 3-tier crisp mastery diamond pips */}
                          <div
                            className="flex items-center gap-1.5 pb-0.5"
                            aria-label={`Mastery ${mastery} of 3`}
                          >
                            {[1, 2, 3].map((pip) => {
                              const lit = mastery >= pip;
                              return (
                                <span
                                  key={pip}
                                  aria-hidden="true"
                                  className="h-2.5 w-2.5 rotate-45 rounded-[2px]"
                                  style={
                                    lit
                                      ? {
                                          backgroundColor:
                                            mastery >= 3
                                              ? studioPal.cssVar
                                              : "var(--ak-prts)",
                                          boxShadow:
                                            mastery >= 3
                                              ? `0 0 8px color-mix(in srgb, ${studioPal.cssVar} 65%, transparent)`
                                              : undefined,
                                        }
                                      : {
                                          backgroundColor: "transparent",
                                          border:
                                            "1px solid var(--border-strong)",
                                        }
                                  }
                                />
                              );
                            })}
                          </div>
                        </div>

                        <div className="tabular-nums-ui text-[10.5px] text-[var(--text-subtle)]">
                          {mastery >= 3
                            ? "Max specialization"
                            : mastery > 0
                            ? `Mastery ${mastery} / 3`
                            : `Base Rank ${studioOp.main_skill_lvl}`}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="flex items-center px-5 py-3 text-[12px] text-[var(--text-muted)]">
                  No active combat skills recorded for this operator.
                </div>
              )}
            </div>

            {/* Band C — Hairline 2-Column Bottom Row: Operator Module & Attire & Dossier */}
            <div className="relative z-10 flex-1 grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06]">
              {/* Operator Module */}
              <div className="px-5 py-3 flex flex-col justify-center gap-2">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-medium text-[var(--text-subtle)]">
                    Operator module
                  </span>
                  {studioOp.current_equip && (
                    <span className="tabular-nums-ui font-semibold text-[var(--ak-prts)]">
                      {studioOp.module_code || "MOD"} · Stg.{" "}
                      {studioOp.equip_level ?? 1}
                    </span>
                  )}
                </div>

                {studioOp.current_equip ? (
                  <>
                    <div
                      title={studioOp.module_name || "Equipped module"}
                      className="font-display text-[15px] font-semibold leading-snug text-[var(--text-primary)] truncate"
                    >
                      {studioOp.module_name || "Equipped module"}
                    </div>

                    <div className="space-y-1.5">
                      <div
                        className="flex items-center gap-1.5"
                        aria-label={`Module stage ${studioOp.equip_level ?? 1} of 3`}
                      >
                        {[1, 2, 3].map((stg) => {
                          const lit = (studioOp.equip_level ?? 1) >= stg;
                          return (
                            <span
                              key={stg}
                              className="h-[3px] flex-1 rounded-full"
                              style={{
                                backgroundColor: lit
                                  ? "var(--ak-prts)"
                                  : "rgba(255,255,255,0.08)",
                              }}
                            />
                          );
                        })}
                      </div>
                      <div className="tabular-nums-ui flex items-center justify-between text-[10.5px] text-[var(--text-subtle)]">
                        <span>Stage {studioOp.equip_level ?? 1} / 3</span>
                        {studioOp.module_count && studioOp.module_count > 1 && (
                          <span>{studioOp.module_count} unlocked</span>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="space-y-1">
                    <div className="text-[13px] font-medium text-[var(--text-muted)]">
                      No module equipped
                    </div>
                    <div className="text-[10.5px] text-[var(--text-subtle)]">
                      {studioOp.evolve_phase >= 2
                        ? "Ready for module unlock"
                        : "Requires Elite 2 promotion"}
                    </div>
                  </div>
                )}
              </div>

              {/* Attire & Dossier */}
              <div className="relative px-5 py-3 flex flex-col justify-center gap-2 overflow-hidden">
                <AsciiHalftoneAccent
                  variant="corner"
                  className="absolute right-4 bottom-3 hidden sm:block text-right opacity-75"
                />
                <div className="relative z-10 flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-medium text-[var(--text-subtle)]">
                    Attire &amp; dossier
                  </span>
                  <span
                    className="tabular-nums-ui font-semibold"
                    style={{ color: studioPal.cssVar }}
                  >
                    Elite {studioOp.evolve_phase} · Lv. {studioOp.level}
                  </span>
                </div>

                <div
                  title={studioOp.skin_name || "Default Rhodes Island attire"}
                  className="relative z-10 font-display text-[15px] font-semibold leading-snug text-[var(--text-primary)] truncate"
                >
                  {studioOp.skin_name || "Default Rhodes Island attire"}
                </div>

                <div className="relative z-10 tabular-nums-ui flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                  <span className="truncate">
                    {studioOp.skin_group || "Standard issue"}
                  </span>
                  {gainDateLabel && (
                    <>
                      <span
                        aria-hidden="true"
                        className="text-[var(--text-subtle)]/60"
                      >
                        ·
                      </span>
                      <span className="shrink-0">Enlisted {gainDateLabel}</span>
                    </>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      </section>
    );
  };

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
              <span className="text-[10.5px] font-semibold text-[var(--ak-6star)]">
                · Top Operator
              </span>
            )}
            {isSenior && (
              <span className="text-[10.5px] font-semibold text-[var(--ak-5star)]">
                · Senior Operator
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
            {slot.state === "locked"
              ? "Upgrade HR Office to unlock"
              : "No tags rolled"}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="mt-2 space-y-4">
      {/* 1. Compact Single-Row Framed Rhodes Island Namecard Header */}
      <header className="surface-card-lifted relative overflow-hidden rounded-2xl border border-white/[0.07] px-5 py-3.5">
        {/* Soft left atmospheric PRTS tint + whisper dither grain */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(380px 140px at 14% 50%, color-mix(in srgb, var(--ak-prts) 12%, transparent), transparent 74%)",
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
              `ak-hdr:${profile.uid || profile.nickname}`
            ),
          }}
        />

        {/* Right-side faded Assistant / Namecard art flush to edges (-inset-y-px -right-px prevents 1px fractional DPI sliver) */}
        {activeHeaderBanner && (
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
            <img
              key={activeHeaderBanner.src}
              src={activeHeaderBanner.src}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setBannerCandidateIdx((i) => i + 1)}
              className={cn(
                "h-full w-full object-cover opacity-[0.40]",
                activeHeaderBanner.isPortrait
                  ? "object-[50%_20%]"
                  : "object-center"
              )}
            />
            {/* Deep right-side readability scrim behind the metadata rail and 4 compact stat numbers */}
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
          {/* Left Doctor Identity */}
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <PortraitFrame
              src={profile.avatar_url || profile.secretary?.avatar_url}
              fallbackSrc={profile.secretary?.avatar_url}
              alt={`Dr. ${profile.nickname}`}
              fallbackText="DR"
              variant="avatar"
              shape="rounded"
              isCroppedFace
              accentColor="var(--ak-prts)"
              className="h-[52px] w-[52px] shrink-0 rounded-xl border border-white/[0.12] bg-[#161519]"
            />

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                <h1 className="font-display text-[24px] font-semibold tracking-[-0.02em] leading-tight text-[var(--text-primary)] truncate">
                  Dr. {profile.nickname}
                </h1>
                {profile.cached_while_playing && (
                  <span className="shrink-0 text-[11px] font-medium text-[var(--tone-warning)]">
                    Cached while playing
                  </span>
                )}
              </div>

              {/* Clean inline dot-separated metadata rail */}
              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-[var(--text-muted)] [text-shadow:0_1px_6px_rgba(12,11,14,0.85)]">
                <span className="tabular-nums-ui font-medium text-[var(--ak-prts)] whitespace-nowrap">
                  Lv. {profile.level}
                </span>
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
                {profile.main_stage_progress && (
                  <span className="whitespace-nowrap inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="text-[var(--text-subtle)]/65"
                    >
                      ·
                    </span>
                    <span className="tabular-nums-ui text-[var(--text-secondary)]">
                      Stage {profile.main_stage_progress}
                    </span>
                  </span>
                )}
                {profile.days_active > 0 && (
                  <span className="whitespace-nowrap inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="text-[var(--text-subtle)]/65"
                    >
                      ·
                    </span>
                    <span className="tabular-nums-ui">
                      Enlisted {profile.days_active}d
                    </span>
                  </span>
                )}
                {profile.secretary && (
                  <span className="whitespace-nowrap inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="text-[var(--text-subtle)]/65"
                    >
                      ·
                    </span>
                    <span className="text-[var(--text-secondary)]">
                      Assistant {profile.secretary.name}
                    </span>
                  </span>
                )}
                {profile.uid && (
                  <span className="whitespace-nowrap inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="text-[var(--text-subtle)]/65"
                    >
                      ·
                    </span>
                    <MaskedUid
                      uid={profile.uid}
                      prefix="UID"
                      copyLabel="Arknights UID"
                    />
                  </span>
                )}
              </div>

              {profile.resume?.trim() && (
                <p className="mt-1 max-w-2xl truncate text-[12px] italic text-[var(--text-muted)]/90">
                  “{profile.resume.trim()}”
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

      {/* Full-Bleed Operator Artbook Build Studio OR Tabbed Profile Body */}
      <AnimatePresence mode="wait" initial={false}>
        {studioOp ? (
          <motion.div
            key="ak-build-studio"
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
            key="ak-tabbed-body"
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
            {/* Gliding Spring Underline Tabs */}
            {tabOptions.length > 1 && (
              <ProfileTabs
                accentColor="var(--ak-prts)"
                value={effectiveTab}
                options={tabOptions}
                onChange={(next) => {
                  setActiveTab(next);
                  setStudioInstId(null);
                }}
              />
            )}

            <ProfileTabPanel
              tabKey={effectiveTab}
              direction={tabDir}
              className="space-y-4"
            >
              {/* 2. SUMMARY TAB — Full-Width Live Rhodes Island Operator Spotlight + 4-Across Selector + Records */}
              {effectiveTab === "overview" && (
                <div className="space-y-5">
                  {/* BAND 1 — Full-Width Interactive LIVE OPERATOR SPOTLIGHT + 4-Across Selector */}
                  {spotlightOp ? (
                    <div>
                      <section
                        aria-label="Live Rhodes Island operator spotlight"
                        className="surface-card relative rounded-2xl overflow-hidden transition-[background-image] duration-300"
                        style={{
                          backgroundImage: `radial-gradient(560px 360px at 20% 34%, color-mix(in srgb, ${spotlightPal.bright} 16%, transparent), transparent 74%)`,
                        }}
                      >
                        <div className="grid grid-cols-1 md:grid-cols-12 min-h-[304px]">
                          {/* Left Art Stage — Overlapped Simultaneous Directional Slide (Zero Blank Flash!) */}
                          <div className="relative min-h-[250px] md:min-h-[316px] md:col-span-5 overflow-hidden bg-[#131215]/40">
                            <AnimatePresence
                              initial={false}
                              custom={spotlightDir}
                            >
                              <motion.div
                                key={`${spotlightOp.inst_id}:${spotlightOp.skin_id}:${spotlightOp.evolve_phase}`}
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
                                <ArknightsSplashStage
                                  op={spotlightOp}
                                  accentBright={spotlightPal.bright}
                                  variant="spotlight"
                                  onOpenLightbox={(src) =>
                                    handleOpenSplashLightbox(src, spotlightOp)
                                  }
                                />
                              </motion.div>
                            </AnimatePresence>

                            {/* Smooth right-edge gradient dissolve into --bg-surface */}
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 z-20 hidden md:block"
                              style={{
                                background:
                                  "linear-gradient(to right, transparent 62%, color-mix(in srgb, var(--bg-surface) 56%, transparent) 84%, var(--bg-surface) 100%)",
                              }}
                            />
                            {/* Soft bottom fade */}
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-16"
                              style={{
                                background:
                                  "linear-gradient(to top, var(--bg-surface) 0%, color-mix(in srgb, var(--bg-surface) 58%, transparent) 44%, transparent 100%)",
                              }}
                            />
                          </div>

                          {/* Right Tactical Column */}
                          {(() => {
                            const subProf = formatSubProfession(
                              spotlightOp.sub_profession
                            );
                            const activeSkill =
                              spotlightOp.skills[
                                spotlightOp.default_skill_index
                              ] ?? spotlightOp.skills[0];
                            const trustPctClamped = Math.min(
                              100,
                              Math.round((spotlightOp.trust_pct / 200) * 100)
                            );
                            const isAssistantRole =
                              spotlightRole.startsWith("Assistant");

                            return (
                              <motion.div
                                key={`ak-spotlight-sheet-${spotlightOp.inst_id}`}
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
                                  "md:col-span-7 relative z-20 px-6 py-4 flex flex-col justify-between gap-3.5 overflow-hidden",
                                  showDitherTextures && "surface-dot-grid"
                                )}
                              >
                                <ProfileDitherOverlay
                                  className="right-0 top-0 h-28 w-52 max-w-[50%] opacity-[0.22]"
                                  style={{
                                    maskImage: CORNER_DITHER_TR_MASK,
                                    WebkitMaskImage: CORNER_DITHER_TR_MASK,
                                    backgroundPosition: hashProfileDitherOffset(
                                      `ak-spot:${spotlightOp.inst_id}`
                                    ),
                                  }}
                                />
                                <AsciiHalftoneAccent
                                  variant="corner"
                                  className="absolute right-6 bottom-[54px] hidden sm:block text-right opacity-85"
                                />

                                {/* Header: Name + Role + Class/Subclass + Rarity + E2/Lv/Potential */}
                                <div className="relative z-10 space-y-1.5">
                                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                                    <div className="flex items-baseline gap-2.5 min-w-0">
                                      <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em] leading-tight text-[var(--text-primary)] truncate">
                                        {spotlightOp.name}
                                      </h2>
                                      <span
                                        aria-label={`${spotlightOp.rarity} star`}
                                        className="tabular-nums-ui shrink-0 text-[11px] tracking-[0.08em]"
                                        style={{ color: spotlightPal.cssVar }}
                                      >
                                        {"★".repeat(
                                          Math.min(
                                            6,
                                            Math.max(1, spotlightOp.rarity)
                                          )
                                        )}
                                      </span>
                                    </div>
                                    <span
                                      className={cn(
                                        "shrink-0 text-[11px] font-medium",
                                        isAssistantRole
                                          ? "text-[var(--ak-prts)]"
                                          : "text-[var(--text-subtle)]"
                                      )}
                                    >
                                      {spotlightRole}
                                    </span>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--text-muted)]">
                                    <span className="font-medium text-[var(--text-secondary)]">
                                      {spotlightOp.profession}
                                      {subProf ? ` · ${subProf}` : ""}
                                    </span>
                                    <span
                                      aria-hidden="true"
                                      className="text-[var(--text-subtle)]/65"
                                    >
                                      ·
                                    </span>
                                    <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                                      <span
                                        className="font-semibold"
                                        style={{ color: spotlightPal.cssVar }}
                                      >
                                        E{spotlightOp.evolve_phase}
                                      </span>{" "}
                                      Lv. {spotlightOp.level}
                                    </span>
                                    <span
                                      aria-hidden="true"
                                      className="text-[var(--text-subtle)]/65"
                                    >
                                      ·
                                    </span>
                                    <ProgressionPips
                                      count={spotlightOp.potential_rank + 1}
                                      max={6}
                                      shape="bar"
                                      color={spotlightPal.cssVar}
                                      label={`P${spotlightOp.potential_rank + 1}`}
                                      compact
                                    />
                                  </div>
                                </div>

                                {/* 3-Column Tactical Readout Rail: Active Skill & Masteries | Module | Trust */}
                                <div className="relative z-10 grid grid-cols-1 sm:grid-cols-3 gap-y-3 sm:divide-x sm:divide-white/[0.06]">
                                  {/* Active Skill + Compact All-3-Skills Row */}
                                  <div className="min-w-0 sm:pr-3.5">
                                    <div className="text-[10.5px] font-medium text-[var(--text-subtle)]">
                                      Active skill
                                    </div>
                                    <div className="mt-1 font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em] whitespace-nowrap">
                                      {activeSkill ? (
                                        <span
                                          style={{
                                            color:
                                              activeSkill.specialize_level >= 3
                                                ? spotlightPal.cssVar
                                                : activeSkill.specialize_level >
                                                  0
                                                ? "var(--ak-prts)"
                                                : "var(--text-primary)",
                                          }}
                                        >
                                          S{activeSkill.index}{" "}
                                          {activeSkill.specialize_level > 0
                                            ? `M${activeSkill.specialize_level}`
                                            : `Lv.${spotlightOp.main_skill_lvl}`}
                                        </span>
                                      ) : (
                                        <span className="text-[var(--text-primary)]">
                                          Lv. {spotlightOp.main_skill_lvl}
                                        </span>
                                      )}
                                    </div>
                                    {spotlightOp.skills.length > 0 && (
                                      <div className="mt-1.5 tabular-nums-ui flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] text-[var(--text-muted)]">
                                        {spotlightOp.skills.map((sk, idx) => {
                                          const isDef =
                                            sk.index - 1 ===
                                            spotlightOp.default_skill_index;
                                          return (
                                            <span
                                              key={sk.skill_id}
                                              className="inline-flex items-baseline gap-1"
                                            >
                                              {idx > 0 && (
                                                <span
                                                  aria-hidden="true"
                                                  className="text-[var(--text-subtle)]/50"
                                                >
                                                  /
                                                </span>
                                              )}
                                              <span
                                                className={cn(
                                                  isDef
                                                    ? "font-semibold text-[var(--text-primary)]"
                                                    : sk.specialize_level >= 3
                                                    ? "font-medium text-[var(--text-secondary)]"
                                                    : ""
                                                )}
                                              >
                                                S{sk.index}{" "}
                                                {sk.specialize_level > 0
                                                  ? `M${sk.specialize_level}`
                                                  : `L${spotlightOp.main_skill_lvl}`}
                                              </span>
                                            </span>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>

                                  {/* Module */}
                                  <div className="min-w-0 sm:px-3.5">
                                    <div className="text-[10.5px] font-medium text-[var(--text-subtle)]">
                                      Module
                                    </div>
                                    <div
                                      className={cn(
                                        "mt-1 font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em] truncate",
                                        spotlightOp.current_equip
                                          ? "text-[var(--ak-prts)]"
                                          : "text-[var(--text-muted)]"
                                      )}
                                    >
                                      {spotlightOp.current_equip
                                        ? `${spotlightOp.module_code || "MOD"} Stg. ${spotlightOp.equip_level ?? 1}`
                                        : "None"}
                                    </div>
                                    <div
                                      title={
                                        spotlightOp.module_name || undefined
                                      }
                                      className="mt-1.5 text-[10.5px] text-[var(--text-muted)] truncate"
                                    >
                                      {spotlightOp.current_equip
                                        ? spotlightOp.module_name ||
                                          "Equipped module"
                                        : "No module equipped"}
                                    </div>
                                  </div>

                                  {/* Trust */}
                                  <div className="min-w-0 sm:pl-3.5">
                                    <div className="text-[10.5px] font-medium text-[var(--text-subtle)]">
                                      Trust
                                    </div>
                                    <div className="mt-1 font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
                                      <DossierMetricValue
                                        value={`${spotlightOp.trust_pct}%`}
                                      />
                                    </div>
                                    <div className="mt-2 h-[3px] w-full max-w-[120px] overflow-hidden rounded-full bg-white/[0.07]">
                                      <div
                                        className="h-full rounded-full transition-[width] duration-300 ease-[var(--ease-out)]"
                                        style={{
                                          width: `${trustPctClamped}%`,
                                          backgroundColor: spotlightPal.bright,
                                        }}
                                      />
                                    </div>
                                  </div>
                                </div>

                                {/* Compact Attire Line */}
                                <div className="relative z-10 border-t border-white/[0.06] pt-2.5 flex flex-wrap items-baseline justify-between gap-2 text-[11.5px]">
                                  <div className="flex items-baseline gap-2 min-w-0">
                                    <span className="shrink-0 text-[var(--text-subtle)]">
                                      Attire
                                    </span>
                                    <span
                                      title={
                                        spotlightOp.skin_name ||
                                        "Default Rhodes Island attire"
                                      }
                                      className="truncate font-medium text-[var(--text-secondary)]"
                                    >
                                      {spotlightOp.skin_name ||
                                        "Default Rhodes Island attire"}
                                    </span>
                                    {spotlightOp.skin_group && (
                                      <span className="hidden sm:inline truncate text-[11px] text-[var(--text-muted)]">
                                        · {spotlightOp.skin_group}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                {/* Action Footer */}
                                <div className="relative z-10 border-t border-white/[0.06] pt-3 flex flex-wrap items-center justify-between gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openStudio(
                                        spotlightOp.inst_id,
                                        "overview"
                                      )
                                    }
                                    className="btn-tactile btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)]"
                                  >
                                    <span>Inspect full build</span>
                                    <ArrowUpRight
                                      aria-hidden="true"
                                      className="h-3.5 w-3.5"
                                    />
                                  </button>

                                  <div className="flex items-center gap-1.5">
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
                                          {spotlightCopied
                                            ? "Copied"
                                            : "Copy build"}
                                        </span>
                                      </button>
                                    )}
                                    {profile.operators.length > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setActiveTab("roster");
                                          setStudioInstId(null);
                                        }}
                                        className="btn-press inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-[11.5px] font-medium text-[var(--text-subtle)] transition-colors hover:bg-white/[0.05] hover:text-[var(--text-primary)]"
                                      >
                                        <span>
                                          All {profile.operators.length}
                                        </span>
                                        <ChevronRight
                                          aria-hidden="true"
                                          className="h-3 w-3"
                                        />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </motion.div>
                            );
                          })()}
                        </div>
                      </section>

                      {/* 4-Across Assistant & Support Selector with Hollow z-20 Glowing Focus Ring */}
                      {showcaseEntries.length > 1 && (
                        <div
                          role="listbox"
                          aria-label="Assistant and support operators"
                          className={cn(
                            "mt-3 grid gap-2.5",
                            showcaseEntries.length === 2
                              ? "grid-cols-2"
                              : showcaseEntries.length === 3
                              ? "grid-cols-1 sm:grid-cols-3"
                              : "grid-cols-2 sm:grid-cols-4"
                          )}
                        >
                          {showcaseEntries.map(({ op, role }) => {
                            const pal = getArknightsRarityPalette(op.rarity);
                            const isActive = op.inst_id === spotlightOp.inst_id;
                            const isAssistant = role.startsWith("Assistant");
                            const activeSk =
                              op.skills[op.default_skill_index] ?? op.skills[0];

                            return (
                              <motion.button
                                key={op.inst_id}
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
                                title={`${op.name} · E${op.evolve_phase} Lv.${op.level} · P${op.potential_rank + 1}`}
                                onClick={() => selectSpotlight(op.inst_id)}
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
                                    layoutId="ak-spotlight-active-frame"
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
                                    src={op.avatar_url || op.portrait_url}
                                    fallbackSrc={op.portrait_url}
                                    alt={op.name}
                                    variant="avatar"
                                    isCroppedFace
                                    accentColor={pal.cssVar}
                                    className="h-full w-full rounded-lg border-0 transition-transform duration-200 group-hover:scale-[1.05]"
                                  />
                                </div>
                                <div className="relative z-10 min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-1.5">
                                    <span className="truncate text-[12.5px] font-medium leading-tight text-[var(--text-primary)]">
                                      {op.name}
                                    </span>
                                    <span
                                      className={cn(
                                        "shrink-0 text-[9.5px] font-medium",
                                        isAssistant
                                          ? "text-[var(--ak-prts)]"
                                          : "text-[var(--text-subtle)]"
                                      )}
                                    >
                                      {isAssistant ? "Assistant" : "Support"}
                                    </span>
                                  </div>
                                  <div className="mt-1 flex items-baseline gap-1.5 tabular-nums-ui whitespace-nowrap text-[11px] leading-none">
                                    <span
                                      className="font-semibold"
                                      style={{ color: pal.cssVar }}
                                    >
                                      E{op.evolve_phase}
                                    </span>
                                    <span className="text-[var(--text-secondary)]">
                                      Lv.{op.level}
                                    </span>
                                    <span
                                      aria-hidden="true"
                                      className="text-[var(--text-subtle)]/50"
                                    >
                                      ·
                                    </span>
                                    <span
                                      className="font-medium truncate"
                                      style={{
                                        color:
                                          activeSk &&
                                          activeSk.specialize_level >= 3
                                            ? pal.cssVar
                                            : activeSk &&
                                              activeSk.specialize_level > 0
                                            ? "var(--ak-prts)"
                                            : "var(--text-subtle)",
                                      }}
                                    >
                                      {activeSk
                                        ? `S${activeSk.index} ${
                                            activeSk.specialize_level > 0
                                              ? `M${activeSk.specialize_level}`
                                              : `L${op.main_skill_lvl}`
                                          }`
                                        : `P${op.potential_rank + 1}`}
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
                      No assistant or support operators available for this
                      account.
                    </div>
                  )}

                  {/* BAND 2 — De-Boxed Resources & Mastery Hairline Strip (Orundum, Originite Prime, 6★, E2, M3, Modules) */}
                  <section
                    aria-label="Resources and operator mastery"
                    className="surface-card rounded-2xl overflow-hidden grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06]"
                  >
                    {resourceMasteryCells.map((cell) => {
                      const inner = (
                        <>
                          <div className="text-[10.5px] font-medium text-[var(--text-subtle)] truncate">
                            {cell.label}
                          </div>
                          <div
                            className="font-display tabular-nums-ui mt-1 text-[18px] font-semibold leading-tight tracking-[-0.02em] truncate"
                            style={{ color: cell.accent }}
                          >
                            <DossierMetricValue value={cell.value} />
                          </div>
                        </>
                      );
                      return cell.filterKey ? (
                        <button
                          key={cell.label}
                          type="button"
                          onClick={() => jumpToFilteredRoster(cell.filterKey!)}
                          title={`Filter roster by ${cell.label}`}
                          className="btn-press px-4 py-3 min-w-0 text-left transition-colors hover:bg-white/[0.03]"
                        >
                          {inner}
                        </button>
                      ) : (
                        <div key={cell.label} className="px-4 py-3 min-w-0">
                          {inner}
                        </div>
                      );
                    })}
                  </section>

                  {/* BAND 3 — Live Rhodes Island Pulse Strip */}
                  {hasBaseOrRecruit && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("base");
                        setStudioInstId(null);
                      }}
                      className="surface-card btn-press group w-full rounded-2xl overflow-hidden text-left transition-colors hover:border-white/[0.14]"
                    >
                      <div className="flex items-stretch">
                        <div className="grid flex-1 grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06]">
                          <div className="px-4 py-3">
                            <div className="text-[10.5px] font-medium text-[var(--text-subtle)]">
                              Recruitment
                            </div>
                            <LiveArknightsEta
                              kind="recruit-summary"
                              slots={recruitSlots}
                            />
                          </div>

                          <div className="px-4 py-3">
                            <div className="text-[10.5px] font-medium text-[var(--text-subtle)]">
                              RIIC Drones
                            </div>
                            <div className="tabular-nums-ui mt-0.5 text-[13px] font-medium text-[var(--text-primary)]">
                              <LiveArknightsEta
                                kind="drones-inline"
                                base={profile.base}
                              />
                            </div>
                          </div>

                          <div className="px-4 py-3">
                            <div className="text-[10.5px] font-medium text-[var(--text-subtle)]">
                              Mastery training
                            </div>
                            <div className="tabular-nums-ui mt-0.5 text-[13px] font-medium text-[var(--text-primary)] truncate">
                              {training &&
                              training.state !== "idle" &&
                              training.trainee_name
                                ? `${training.trainee_name} S${training.skill_index} M${training.target_mastery}`
                                : "Idle"}
                            </div>
                          </div>

                          <div className="px-4 py-3">
                            <div className="text-[10.5px] font-medium text-[var(--text-subtle)]">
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
                          className="hidden sm:flex items-center justify-center border-l border-white/[0.06] px-3 text-[var(--text-muted)] transition-colors group-hover:text-[var(--text-primary)]"
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </button>
                  )}

                  {/* BAND 4 — Operations & Records */}
                  <section className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                        Operations &amp; records
                      </h3>
                      <AsciiHalftoneAccent variant="rail" />
                    </div>

                    <div
                      className={cn(
                        "surface-card relative rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-white/[0.06]",
                        showDitherTextures && "surface-dot-grid"
                      )}
                    >
                      {/* Weekly Annihilation */}
                      <div className="relative overflow-hidden p-4 space-y-2.5">
                        <ProfileDitherOverlay
                          className="right-0 bottom-0 h-20 w-36 max-w-[60%] opacity-[0.16]"
                          style={{
                            maskImage: CORNER_DITHER_BR_MASK,
                            WebkitMaskImage: CORNER_DITHER_BR_MASK,
                            backgroundPosition:
                              hashProfileDitherOffset("ak:annihilation"),
                          }}
                        />
                        <div className="relative z-10 flex items-center justify-between gap-2">
                          <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
                            Weekly Annihilation
                          </span>
                          <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                            <DossierMetricValue value={`${anniPct}%`} />
                          </span>
                        </div>
                        <div
                          className="relative z-10 font-display tabular-nums-ui text-[22px] font-semibold leading-none tracking-[-0.02em]"
                          style={{
                            color: anniDone
                              ? "var(--tone-success)"
                              : "var(--ak-prts)",
                          }}
                        >
                          <DossierMetricValue
                            value={`${profile.weekly_orundum_current} / ${profile.weekly_orundum_max}`}
                            mutedDenominator
                          />
                        </div>
                        <div className="relative z-10">
                          <DotMatrixBar
                            percent={anniPct}
                            color={
                              anniDone
                                ? "var(--tone-success)"
                                : "var(--ak-prts)"
                            }
                            size="xs"
                            simpleHeightClass="h-1"
                            ariaLabel="Weekly Annihilation Orundum"
                          />
                        </div>
                      </div>

                      {/* Medals & Progression */}
                      <div className="relative overflow-hidden p-4 space-y-2">
                        <ProfileDitherOverlay
                          className="right-0 bottom-0 h-20 w-36 max-w-[60%] opacity-[0.16]"
                          style={{
                            maskImage: CORNER_DITHER_BR_MASK,
                            WebkitMaskImage: CORNER_DITHER_BR_MASK,
                            backgroundPosition:
                              hashProfileDitherOffset("ak:medals"),
                          }}
                        />
                        <div className="relative z-10 flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-primary)]">
                            <Award
                              aria-hidden="true"
                              className="h-3.5 w-3.5 text-[var(--ak-5star)]"
                            />
                            <span>Medals &amp; stages</span>
                          </span>
                          {profile.medals.trimmed_count > 0 && (
                            <span className="tabular-nums-ui text-[11px] text-[var(--ak-5star)]">
                              {profile.medals.trimmed_count} trimmed
                            </span>
                          )}
                        </div>
                        <div className="relative z-10 font-display tabular-nums-ui text-[22px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
                          <DossierMetricValue
                            value={profile.medals.total_unlocked}
                          />
                        </div>
                        <div className="relative z-10 tabular-nums-ui flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                          <span>
                            {profile.stages_cleared.toLocaleString()} stages
                          </span>
                          <span>{profile.skin_count} outfits</span>
                          {profile.sss_tower && (
                            <span>
                              SSS {profile.sss_tower.towers_cleared}/
                              {profile.sss_tower.total_towers}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Currencies & Certificates */}
                      <div className="relative overflow-hidden p-4 space-y-2">
                        <div className="relative z-10 flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-primary)]">
                            <Building2
                              aria-hidden="true"
                              className="h-3.5 w-3.5 text-[var(--ak-6star)]"
                            />
                            <span>Supplies</span>
                          </span>
                          {profile.base && (
                            <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                              CC Lv. {profile.base.control_center_level}
                            </span>
                          )}
                        </div>
                        <div className="relative z-10 tabular-nums-ui grid grid-cols-2 gap-x-3 gap-y-1 text-[11.5px] text-[var(--text-muted)]">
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

                    {/* Integrated Strategies Official 1560×500 Banner Art Showcase */}
                    {orderedIsThemes.length > 0 &&
                      (() => {
                        const hasFeatured = orderedIsThemes.length % 2 === 1;
                        const featuredTheme = hasFeatured
                          ? orderedIsThemes[0]
                          : null;
                        const gridThemes = hasFeatured
                          ? orderedIsThemes.slice(1)
                          : orderedIsThemes;

                        return (
                          <div className="space-y-2.5 pt-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                                Integrated Strategies
                              </span>
                              <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                                {orderedIsThemes.length}{" "}
                                {orderedIsThemes.length === 1
                                  ? "theme"
                                  : "themes"}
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
                                    <IsBannerCard
                                      key={theme.theme_id}
                                      theme={theme}
                                    />
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })()}

                    {/* Reclamation Algorithm & Contingency Contract */}
                    {(profile.sandbox ||
                      (profile.crisis_v2 &&
                        profile.crisis_v2.seasons.length > 0)) && (
                      <div className="surface-card rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.06]">
                        {profile.sandbox && (
                          <div
                            className={cn(
                              "p-4 space-y-2",
                              profile.crisis_v2?.seasons.length
                                ? "lg:col-span-5"
                                : "lg:col-span-12"
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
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

                        {profile.crisis_v2 &&
                          profile.crisis_v2.seasons.length > 0 && (
                            <div
                              className={cn(
                                "p-4 space-y-2",
                                profile.sandbox
                                  ? "lg:col-span-7"
                                  : "lg:col-span-12"
                              )}
                            >
                              <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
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
                </div>
              )}

              {/* 3. BASE & RECRUIT TAB */}
              {effectiveTab === "base" && (
                <div className="space-y-4">
                  {/* Live Recruitment Slots */}
                  {recruitSlots.length > 0 && (
                    <section className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text-primary)]">
                          <Radio
                            aria-hidden="true"
                            className="h-3.5 w-3.5 text-[var(--ak-prts)]"
                          />
                          <span>Recruitment slots</span>
                        </h3>
                        {profile.base?.hire_refresh_count != null && (
                          <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                            {profile.base.hire_refresh_count} tag refresh
                            {profile.base.hire_refresh_count === 1 ? "" : "es"}{" "}
                            available
                          </span>
                        )}
                      </div>

                      <div className="surface-card rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-2 gap-px bg-white/[0.06]">
                        {recruitSlots.map((slot) =>
                          renderRecruitSlotCard(slot)
                        )}
                      </div>
                    </section>
                  )}

                  {/* Mastery Training Room */}
                  {training &&
                    (training.state === "idle" || !training.trainee_name ? (
                      <section className="surface-strip flex items-center justify-between rounded-2xl px-4 py-2.5 text-[12px]">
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
                      <section className="surface-card rounded-2xl p-4 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-primary)]">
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
                              accentColor={
                                getArknightsRarityPalette(
                                  training.trainee_rarity
                                ).cssVar
                              }
                              className="h-10 w-10 shrink-0 rounded-lg"
                            />
                            <div className="min-w-0">
                              <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                                {training.trainee_name}
                              </div>
                              <div className="tabular-nums-ui text-[11.5px] text-[var(--ak-6star)]">
                                Skill {training.skill_index} → M
                                {training.target_mastery}
                                {training.speed > 1.001 && (
                                  <span className="ml-2 text-[var(--text-muted)]">
                                    (+{Math.round((training.speed - 1) * 100)}%
                                    speed)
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
                    ))}

                  {/* RIIC Base Facilities & Drones */}
                  {profile.base && (
                    <section className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text-primary)]">
                          <Building2
                            aria-hidden="true"
                            className="h-3.5 w-3.5 text-[var(--ak-6star)]"
                          />
                          <span>RIIC facilities</span>
                        </h3>
                        <LiveArknightsEta
                          kind="drones-full"
                          base={profile.base}
                        />
                      </div>

                      {baseRooms.length > 0 ? (
                        <div className="surface-card rounded-2xl overflow-hidden divide-y divide-white/[0.06]">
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
                                    const low =
                                      op.morale_pct > 15 && op.morale_pct <= 40;
                                    const canInspect = operatorIds.has(
                                      op.inst_id
                                    );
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
                                        onClick={() =>
                                          openStudio(op.inst_id, "base")
                                        }
                                        title={`Inspect ${op.name}`}
                                        className="btn-press inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-recessed)] px-2 py-1 text-[11px] transition-colors hover:bg-[var(--bg-elevated)]"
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
                        <div className="surface-strip rounded-2xl px-4 py-5 text-[12px] text-[var(--text-muted)]">
                          No facility room details available in this snapshot.
                        </div>
                      )}
                    </section>
                  )}
                </div>
              )}

              {/* 4. ROSTER TAB (386+ Operators — Memoized Instant Filtering & Full-Bleed Studio Launch) */}
              {effectiveTab === "roster" && (
                <section className="space-y-3">
                  <RosterToolbar
                    search={rosterSearch}
                    onSearchChange={(val) => {
                      setRosterSearch(val);
                      setRosterPage(0);
                    }}
                    searchPlaceholder="Search operators…"
                    sortValue={rosterSort}
                    sortOptions={AK_SORT_OPTIONS}
                    onSortChange={(next) => {
                      setRosterSort(next as RosterSort);
                      setRosterPage(0);
                    }}
                    filterGroups={rosterFilterGroups}
                    totalCount={profile.operators.length}
                    filteredCount={filteredOps.length}
                    itemLabel="operators"
                    onClearAll={clearRosterFilters}
                  />

                  {pagedOps.length > 0 ? (
                    <>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
                        {pagedOps.map((op) => {
                          const pal = getArknightsRarityPalette(op.rarity);
                          const maxMastery =
                            operatorMasteryMap.get(op.inst_id)?.maxMastery ?? 0;
                          const potRank = op.potential_rank + 1;
                          return (
                            <button
                              key={op.inst_id}
                              type="button"
                              title={
                                op.module_code
                                  ? `${op.name} · ${op.module_code} Stg. ${op.equip_level ?? 1}`
                                  : op.name
                              }
                              onClick={() => openStudio(op.inst_id, "roster")}
                              style={getInteractiveCardStyle(pal.cssVar, false)}
                              className="surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl text-left"
                            >
                              <div
                                className="relative aspect-[3/3.6] w-full overflow-hidden bg-[#131215]"
                                style={{
                                  background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${pal.bright} 20%, transparent), #131215 76%)`,
                                }}
                              >
                                <PortraitFrame
                                  src={op.portrait_url || op.avatar_url}
                                  fallbackSrc={op.avatar_url}
                                  alt={op.name}
                                  variant="bust"
                                  focalPosition={
                                    op.portrait_url ? "50% 10%" : "50% 50%"
                                  }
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
                                      "tabular-nums-ui rounded-[5px] bg-[#131215]/88 px-1.5 py-0.5 text-[10px] font-semibold leading-none ring-1 ring-white/10",
                                      potRank <= 1 && "text-[#ece7df]"
                                    )}
                                    style={
                                      potRank > 1
                                        ? { color: pal.bright }
                                        : undefined
                                    }
                                  >
                                    P{potRank}
                                  </span>
                                </div>
                              </div>

                              <div className="border-t border-white/[0.06] bg-[var(--bg-recessed)] px-2.5 py-2 space-y-1">
                                <div className="flex items-center justify-between gap-1.5 min-w-0">
                                  <span
                                    title={op.name}
                                    className="text-[12px] font-semibold text-[var(--text-primary)] truncate"
                                  >
                                    {op.name}
                                  </span>
                                  {(maxMastery > 0 || op.current_equip) && (
                                    <span className="tabular-nums-ui shrink-0 inline-flex items-center gap-1 text-[10px] font-semibold leading-none">
                                      {maxMastery > 0 && (
                                        <span
                                          style={{
                                            color:
                                              maxMastery >= 3
                                                ? pal.cssVar
                                                : "var(--ak-prts)",
                                          }}
                                        >
                                          M{maxMastery}
                                        </span>
                                      )}
                                      {maxMastery > 0 && op.current_equip && (
                                        <span
                                          aria-hidden="true"
                                          className="text-[var(--text-subtle)]/70 font-normal"
                                        >
                                          ·
                                        </span>
                                      )}
                                      {op.current_equip && (
                                        <span className="text-[var(--ak-prts)]">
                                          {op.module_code
                                            ? `${op.module_code}${
                                                op.equip_level
                                                  ? `·${op.equip_level}`
                                                  : ""
                                              }`
                                            : `Mod${op.equip_level ?? 1}`}
                                        </span>
                                      )}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center justify-between gap-1.5 text-[10.5px] min-w-0">
                                  <span className="truncate text-[var(--text-muted)]">
                                    {op.profession}
                                  </span>
                                  <span className="tabular-nums-ui shrink-0 text-[var(--text-secondary)]">
                                    <span
                                      className={cn(
                                        op.evolve_phase >= 2 && "font-semibold"
                                      )}
                                      style={
                                        op.evolve_phase >= 2
                                          ? { color: pal.cssVar }
                                          : undefined
                                      }
                                    >
                                      E{op.evolve_phase}
                                    </span>{" "}
                                    Lv.{op.level}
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
                              onClick={() =>
                                setRosterPage((p) => Math.max(0, p - 1))
                              }
                              className="btn-press inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[11px] disabled:opacity-40 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                            >
                              <ChevronLeft
                                aria-hidden="true"
                                className="h-3.5 w-3.5"
                              />
                              <span>Prev</span>
                            </button>
                            <span className="tabular-nums-ui px-1.5 text-[11px]">
                              {safeRosterPage + 1} / {rosterPageCount}
                            </span>
                            <button
                              type="button"
                              disabled={safeRosterPage >= rosterPageCount - 1}
                              onClick={() =>
                                setRosterPage((p) =>
                                  Math.min(rosterPageCount - 1, p + 1)
                                )
                              }
                              className="btn-press inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[11px] disabled:opacity-40 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                            >
                              <span>Next</span>
                              <ChevronRight
                                aria-hidden="true"
                                className="h-3.5 w-3.5"
                              />
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="surface-strip flex items-center justify-between rounded-2xl px-4 py-5 text-[12px] text-[var(--text-muted)]">
                      <span>No operators match the active filters.</span>
                      <button
                        type="button"
                        onClick={clearRosterFilters}
                        className="btn-press inline-flex items-center gap-1 text-[var(--text-primary)] hover:underline"
                      >
                        <Shield aria-hidden="true" className="h-3 w-3" />
                        <span>Clear filters</span>
                      </button>
                    </div>
                  )}
                </section>
              )}

              {/* 5. DEPOT TAB */}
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
                            className="surface-card relative flex items-center gap-2.5 overflow-hidden rounded-xl px-2.5 py-2"
                          >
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
                            <Package
                              aria-hidden="true"
                              className="h-3.5 w-3.5"
                            />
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
                              onClick={() =>
                                setDepotPage((p) => Math.max(0, p - 1))
                              }
                              className="btn-press inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[11px] disabled:opacity-40 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                            >
                              <ChevronLeft
                                aria-hidden="true"
                                className="h-3.5 w-3.5"
                              />
                              <span>Prev</span>
                            </button>
                            <span className="tabular-nums-ui px-1.5 text-[11px]">
                              {safeDepotPage + 1} / {depotPageCount}
                            </span>
                            <button
                              type="button"
                              disabled={safeDepotPage >= depotPageCount - 1}
                              onClick={() =>
                                setDepotPage((p) =>
                                  Math.min(depotPageCount - 1, p + 1)
                                )
                              }
                              className="btn-press inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[11px] disabled:opacity-40 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                            >
                              <span>Next</span>
                              <ChevronRight
                                aria-hidden="true"
                                className="h-3.5 w-3.5"
                              />
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="surface-strip flex items-center justify-between rounded-2xl px-4 py-5 text-[12px] text-[var(--text-muted)]">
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
          </motion.div>
        )}
      </AnimatePresence>

      {splashLightbox && (
        <ImageLightbox
          src={splashLightbox.src}
          label={splashLightbox.label}
          timestamp={splashLightbox.subtitle}
          onClose={() => setSplashLightbox(null)}
        />
      )}
    </div>
  );
}
