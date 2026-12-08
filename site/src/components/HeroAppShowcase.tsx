import { memo, useEffect, useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  AnimatedCheckmark,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpRightIcon,
  ChevronDownIcon,
  DotMatrixDitherBar,
  HalcyonMark,
  RefreshMicroIcon,
} from "./ui/Primitives";
import { SiteBrailleArt } from "./ui/SiteBrailleArt";

export type HeroAppViewId = "overview" | "profiles" | "routines" | "graphics";

interface HeroAppShowcaseProps {
  activeView: HeroAppViewId;
  onSelectView: (view: HeroAppViewId) => void;
}

const GAME_COLORS = {
  genshin: "#d6b46a",
  hsr: "#9b85d6",
  zzz: "#e08e52",
  endfield: "#b8b24c",
  wuwa: "#58a89d",
  arknights: "#579cd4",
  nikke: "#e07589",
  morimens: "#8fb5b0",
  fgo: "#86a0d4",
} as const;

const toneText = (hex: string) =>
  `color-mix(in srgb, ${hex} var(--tone-mix-accent, 78%), var(--text-primary))`;
const toneTint = (hex: string, pct = 12) => `color-mix(in srgb, ${hex} ${pct}%, transparent)`;

const MOBILE_STATUS_CHIP: Record<HeroAppViewId, string> = {
  overview: "Overview",
  profiles: "Genshin · Profile",
  routines: "Fast Dailies",
  graphics: "Graphics · 1440p",
};

const SIDEBAR_GAMES: Array<{
  id: string;
  label: string;
  color: string;
  preview?: boolean;
  targetView?: HeroAppViewId;
}> = [
  { id: "genshin", label: "Genshin Impact", color: GAME_COLORS.genshin, targetView: "profiles" },
  { id: "hsr", label: "Honkai: Star Rail", color: GAME_COLORS.hsr },
  { id: "zzz", label: "Zenless Zone Zero", color: GAME_COLORS.zzz },
  { id: "endfield", label: "Arknights: Endfield", color: GAME_COLORS.endfield },
  { id: "arknights", label: "Arknights", color: GAME_COLORS.arknights },
  { id: "nikke", label: "Goddess of Victory: NIKKE", color: GAME_COLORS.nikke },
  { id: "morimens", label: "Morimens", color: GAME_COLORS.morimens },
  { id: "wuwa", label: "Wuthering Waves", color: GAME_COLORS.wuwa },
  { id: "fgo", label: "Fate/Grand Order", color: GAME_COLORS.fgo, preview: true },
];

const OVERVIEW_CARDS = [
  {
    id: "genshin",
    name: "Genshin Impact",
    shortName: "Genshin",
    bot: "BetterGI",
    shortBot: "BetterGI",
    staminaLabel: "Original Resin",
    shortStaminaLabel: "Resin",
    current: "168",
    max: "/200",
    pct: 84,
    status: "4h 16m",
    footerLeft: "Transformer ready",
    footerAccent: true,
    color: GAME_COLORS.genshin,
    artSrc: "./assets/art-genshin.webp",
    artAnchor: "center" as const,
  },
  {
    id: "hsr",
    name: "Honkai: Star Rail",
    shortName: "Star Rail",
    bot: "March7thAssistant",
    shortBot: "March 7th",
    staminaLabel: "Trailblaze Power",
    shortStaminaLabel: "Power",
    current: "214",
    max: "/300",
    pct: 71,
    status: "8h 36m",
    footerLeft: "400/500 daily",
    footerAccent: false,
    color: GAME_COLORS.hsr,
    artSrc: "./assets/art-hsr.webp",
    artAnchor: "center" as const,
  },
  {
    id: "zzz",
    name: "Zenless Zone Zero",
    shortName: "ZZZ",
    bot: "OneDragon",
    shortBot: "OneDragon",
    staminaLabel: "Battery Charge",
    shortStaminaLabel: "Battery",
    current: "186",
    max: "/240",
    pct: 78,
    status: "5h 24m",
    footerLeft: "300/400 daily",
    footerAccent: false,
    color: GAME_COLORS.zzz,
    artSrc: "./assets/art-zzz.webp",
    artAnchor: "center" as const,
  },
] as const;

const STAMINA_ROWS = [
  {
    id: "genshin",
    name: "Genshin",
    value: "168/200",
    eta: "4h 16m",
    percent: 84,
    color: GAME_COLORS.genshin,
  },
  {
    id: "hsr",
    name: "Star Rail",
    value: "214/300",
    eta: "8h 36m",
    percent: 71.3,
    color: GAME_COLORS.hsr,
  },
  {
    id: "zzz",
    name: "ZZZ",
    value: "186/240",
    eta: "5h 24m",
    percent: 77.5,
    color: GAME_COLORS.zzz,
  },
  {
    id: "arknights",
    name: "Arknights",
    value: "122/135",
    eta: "1h 18m",
    percent: 90.4,
    color: GAME_COLORS.arknights,
  },
] as const;

const ENDGAME_ROWS = [
  {
    id: "phantasmal",
    title: "Phantasmal Dive",
    subtitle: "Season 9",
    timeLeft: "3d 21h left",
    progress: 0,
    score: "Season 9",
    color: GAME_COLORS.wuwa,
    pending: true,
  },
  {
    id: "skybound",
    title: "Hectic Skybound Rail",
    subtitle: "Endgame rail expedition",
    timeLeft: "3d 21h left",
    progress: 0,
    score: "Pending",
    color: GAME_COLORS.hsr,
    pending: true,
  },
  {
    id: "annihilation",
    title: "Weekly Annihilation",
    subtitle: "Orundum weekly cap",
    timeLeft: "4d 7h left",
    progress: 41,
    score: "740 / 1800",
    color: GAME_COLORS.arknights,
    pending: false,
  },
  {
    id: "shiyu",
    title: "Shiyu Defense",
    subtitle: "Not started",
    timeLeft: "7d 16h left",
    progress: 0,
    score: "0 / 7 S",
    color: GAME_COLORS.zzz,
    pending: true,
  },
  {
    id: "abyss",
    title: "Spiral Abyss",
    subtitle: "Floor 12-3",
    timeLeft: "12d 16h left",
    progress: 100,
    score: "36 / 36 ★",
    color: GAME_COLORS.genshin,
    pending: false,
  },
] as const;

const SERVER_RESETS = {
  Asia: { daily: "16:08:15", dailySub: "7:00 AM local", weekly: "3d 16h", weeklySub: "Mon 7:00 AM" },
  NA: { daily: "03:08:15", dailySub: "6:00 PM local", weekly: "4d 03h", weeklySub: "Tue 6:00 PM" },
  EU: { daily: "22:08:15", dailySub: "1:00 PM local", weekly: "3d 22h", weeklySub: "Mon 1:00 PM" },
} as const;

const GRAPHICS_DROPDOWNS = [
  { label: "Render scale", value: "1.3" },
  { label: "Anti-aliasing", value: "FSR 2" },
  { label: "Anisotropic", value: "16x" },
  { label: "Shadow quality", value: "High" },
  { label: "Visual effects", value: "High" },
  { label: "SFX quality", value: "High" },
  { label: "Environment detail", value: "Very High" },
  { label: "Motion blur", value: "Disabled" },
  { label: "Global illumination", value: "Extreme" },
] as const;

function CheckedInBadge() {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium text-[var(--tone-success)]">
      <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
        <circle cx="6" cy="6" r="4.8" stroke="currentColor" strokeWidth="1.2" />
        <path
          d="M3.9 6.1 5.35 7.5 8.15 4.6"
          stroke="currentColor"
          strokeWidth="1.25"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span>Checked in</span>
    </span>
  );
}

function MiniSwitch({
  checked,
  onToggle,
  ariaLabel,
}: {
  checked: boolean;
  onToggle: () => void;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={onToggle}
      className={`pressable relative inline-flex h-[18px] w-[32px] shrink-0 cursor-pointer items-center rounded-full border p-[2px] transition-colors duration-150 ${
        checked
          ? "border-transparent bg-[var(--switch-on-bg)]"
          : "border-[var(--border-hairline)] bg-[var(--bg-elevated)]"
      }`}
    >
      <span
        className={`block h-[12px] w-[12px] rounded-full transition-transform duration-150 ease-out ${
          checked
            ? "translate-x-[14px] bg-[var(--switch-thumb-on)]"
            : "translate-x-0 bg-[var(--text-muted)]"
        }`}
      />
    </button>
  );
}

function PlayTriangle({ size = 9 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 10 10" fill="currentColor" aria-hidden="true">
      <path d="M2.2 1.5 8.6 5 2.2 8.5V1.5Z" />
    </svg>
  );
}

function GamepadMini({ size = 11 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M4.2 5.2h7.6a2.4 2.4 0 0 1 2.35 2.84l-.48 2.42a1.75 1.75 0 0 1-2.96.9L9.4 10.1H6.6l-1.31 1.26a1.75 1.75 0 0 1-2.96-.9l-.48-2.42A2.4 2.4 0 0 1 4.2 5.2Z"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      <path d="M5.2 7.8h1.8M6.1 6.9v1.8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="10.8" cy="7.4" r="0.65" fill="currentColor" />
      <circle cx="11.9" cy="8.4" r="0.65" fill="currentColor" />
    </svg>
  );
}

function SidebarRow({
  active,
  reducedMotion,
  icon,
  label,
  trailing,
  onClick,
}: {
  active?: boolean;
  reducedMotion: boolean;
  icon: ReactNode;
  label: string;
  trailing?: ReactNode;
  onClick?: () => void;
}) {
  const baseClass = `relative flex w-full items-center gap-2 rounded-[7px] px-2 py-1.5 text-left text-[11.5px] transition-colors duration-150 ${
    active
      ? "font-medium text-[var(--text-primary)]"
      : onClick
        ? "cursor-pointer text-[var(--text-muted)] hover:bg-[var(--bg-hover)]/65 hover:text-[var(--text-primary)]"
        : "text-[var(--text-muted)]"
  }`;

  const content = (
    <>
      {active && (
        <motion.span
          layoutId="showcase-sidebar-active"
          transition={
            reducedMotion ? { duration: 0 } : { type: "spring", duration: 0.3, bounce: 0 }
          }
          className="pointer-events-none absolute inset-0 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)]"
        />
      )}
      <span className="relative z-10 flex shrink-0 items-center justify-center">{icon}</span>
      <span className="relative z-10 min-w-0 flex-1 truncate">{label}</span>
      {trailing && <span className="relative z-10 shrink-0">{trailing}</span>}
    </>
  );

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={baseClass}>
        {content}
      </button>
    );
  }
  return <div className={baseClass}>{content}</div>;
}

const REGION_ORDER: ReadonlyArray<keyof typeof SERVER_RESETS> = ["Asia", "NA", "EU"];

const OverviewView = memo(function OverviewView({
  onSelectView,
}: {
  onSelectView: (view: HeroAppViewId) => void;
}) {
  const [endgameFilter, setEndgameFilter] = useState<"all" | "pending">("all");
  const [region, setRegion] = useState<keyof typeof SERVER_RESETS>("Asia");

  const visibleEndgame =
    endgameFilter === "all" ? ENDGAME_ROWS : ENDGAME_ROWS.filter((r) => r.pending);
  const resetInfo = SERVER_RESETS[region];

  const cycleRegion = () => {
    setRegion((prev) => REGION_ORDER[(REGION_ORDER.indexOf(prev) + 1) % REGION_ORDER.length]);
  };

  return (
    <div className="flex h-full flex-col gap-2 overflow-hidden p-2.5 sm:gap-2.5 sm:p-3 lg:gap-2.5 lg:p-3">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[15.5px] leading-tight font-semibold tracking-[-0.025em] text-[var(--text-primary)] sm:text-[17px]">
            Overview
          </div>
          <div className="mt-0.5 truncate text-[10px] leading-tight text-[var(--text-muted)] tabular-nums sm:text-[10.5px]">
            Scheduled overnight
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span className="hidden items-center gap-1 rounded-[7px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-1 text-[10.5px] font-medium text-[var(--text-secondary)] sm:inline-flex">
            <span aria-hidden="true">+</span>
            <span>Add widget</span>
          </span>
          <span className="hidden items-center gap-1.5 rounded-[7px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-1 text-[10.5px] font-medium text-[var(--text-secondary)] md:inline-flex">
            <svg width="11" height="11" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <path
                d="M2 4h10M2 10h10M5 2.5v3M9 8.5v3"
                stroke="currentColor"
                strokeWidth="1.25"
                strokeLinecap="round"
              />
            </svg>
            <span>Edit layout</span>
          </span>
          <span className="inline-flex overflow-hidden rounded-[7px] bg-[var(--btn-primary-bg)] text-[10.5px] font-semibold text-[var(--btn-primary-text)]">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1">
              <PlayTriangle size={8} />
              <span className="sm:hidden">Run dailies</span>
              <span className="hidden sm:inline">Run Fast Dailies</span>
            </span>
            <span
              aria-hidden="true"
              className="inline-flex items-center border-l border-current/15 px-1.5 opacity-75"
            >
              <ChevronDownIcon size={10} />
            </span>
          </span>
        </div>
      </div>

      {/* Tier 1: Top Game Status Cards with Real Halcyon Braille Art (2 spacious cards on mobile -> 3 cards on sm+) */}
      <div className="grid shrink-0 grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-2.5">
        {OVERVIEW_CARDS.map((card, idx) => (
          <div
            key={card.id}
            className={`group relative ${
              idx === 2 ? "hidden sm:flex" : "flex"
            } min-h-[104px] flex-col justify-between overflow-hidden rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2.5 sm:min-h-[112px] sm:p-2.5 lg:min-h-[118px] lg:p-3`}
          >
            {/* Subtle game hue wash */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                backgroundImage: `radial-gradient(64% 85% at 100% 58%, ${toneTint(card.color, 11)} 0%, transparent 72%)`,
              }}
            />

            {/* Right-aligned real Halcyon image-sampled Braille stipple art */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-[72%] opacity-60 transition-opacity duration-200 group-hover:opacity-92 sm:w-[74%] sm:opacity-78"
              style={{
                maskImage:
                  "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.22) 28%, rgba(0,0,0,0.75) 56%, black 88%)",
                WebkitMaskImage:
                  "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.22) 28%, rgba(0,0,0,0.75) 56%, black 88%)",
              }}
            >
              <SiteBrailleArt src={card.artSrc} density="card" anchor={card.artAnchor} />
            </div>

            {/* Protective top-left & bottom scrim matching Halcyon's real Overview cards */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  "linear-gradient(to bottom, transparent 48%, color-mix(in srgb, var(--bg-surface) 74%, transparent) 78%, color-mix(in srgb, var(--bg-surface) 94%, transparent) 100%), radial-gradient(ellipse 72% 58% at 0% 0%, color-mix(in srgb, var(--bg-surface) 90%, transparent) 0%, color-mix(in srgb, var(--bg-surface) 54%, transparent) 54%, transparent 100%)",
              }}
            />

            <div className="relative z-10 flex h-full flex-col justify-between">
              <div className="flex items-start justify-between gap-1.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: card.color }}
                    />
                    <span className="truncate text-[12px] leading-tight font-semibold text-[var(--text-primary)]">
                      <span className="sm:hidden">{card.shortName}</span>
                      <span className="hidden sm:inline">{card.name}</span>
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[10.5px] leading-tight text-[var(--text-muted)] sm:text-[10px]">
                    <span className="sm:hidden">{card.shortBot}</span>
                    <span className="hidden sm:inline">{card.bot}</span>
                  </div>
                </div>

                <div className="hidden shrink-0 items-center gap-1 sm:flex">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/90 text-[var(--text-muted)]">
                    <GamepadMini size={10} />
                  </span>
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/90 text-[var(--text-primary)]">
                    <PlayTriangle size={7} />
                  </span>
                </div>
              </div>

              <div className="mt-1.5">
                <div className="flex items-center gap-1 text-[10.5px] leading-tight text-[var(--text-muted)] sm:text-[10px]">
                  <span className="truncate">
                    <span className="sm:hidden">{card.shortStaminaLabel}</span>
                    <span className="hidden sm:inline">{card.staminaLabel}</span>
                  </span>
                  <span>·</span>
                  <span className="shrink-0 font-medium" style={{ color: toneText(card.color) }}>
                    {card.status}
                  </span>
                </div>

                <div className="mt-0.5 flex items-baseline gap-0.5 tabular-nums">
                  <span
                    className="text-[17px] leading-none font-semibold tracking-[-0.02em] sm:text-[18px]"
                    style={{ color: toneText(card.color) }}
                  >
                    {card.current}
                  </span>
                  <span className="text-[10.5px] text-[var(--text-muted)]">
                    {card.max}
                  </span>
                </div>

                <div className="mt-1.5 h-[2px] w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${card.pct}%`, backgroundColor: card.color, opacity: 0.9 }}
                  />
                </div>

                <div className="mt-1 flex items-center justify-between gap-1.5 sm:mt-1.5">
                  <span
                    className="hidden truncate text-[10px] leading-tight tabular-nums sm:inline"
                    style={{
                      color: card.footerAccent ? toneText(card.color) : "var(--text-muted)",
                    }}
                  >
                    {card.footerLeft}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] leading-tight font-medium text-[var(--tone-success)] sm:hidden">
                    <span aria-hidden="true">✓</span>
                    <span>Checked in</span>
                  </span>
                  <span className="hidden sm:inline-flex">
                    <CheckedInBadge />
                  </span>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Tier 2: Balanced 2-Column Live Telemetry Bento (1-col mobile/sm, equal 50/50 md+) */}
      <div className="grid min-h-0 flex-1 grid-cols-1 items-stretch gap-2 md:grid-cols-2 lg:gap-2.5">
        {/* Stamina, resin & sanity */}
        <div className="flex min-h-0 flex-col rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2.5 sm:p-3">
          <div className="flex shrink-0 items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)] sm:text-[11.5px]">
              <svg
                width="13"
                height="13"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
                className="text-[var(--text-muted)]"
              >
                <rect
                  x="2"
                  y="4"
                  width="11"
                  height="8"
                  rx="2"
                  stroke="currentColor"
                  strokeWidth="1.25"
                />
                <path
                  d="M14.5 6.5v3M7.5 6 6.2 8.2h1.6L6.8 10"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>Stamina, resin &amp; sanity</span>
            </div>
          </div>

          <div className="mt-2.5 flex min-h-0 flex-1 flex-col justify-between gap-2.5 sm:mt-3">
            {STAMINA_ROWS.map((row) => (
              <div key={row.id} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[10.5px] leading-tight sm:text-[11px]">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: row.color }}
                    />
                    <span className="truncate font-medium text-[var(--text-primary)]">
                      {row.name}
                    </span>
                  </div>
                  <div className="shrink-0 whitespace-nowrap font-mono-tech text-[10px] tabular-nums sm:text-[10.5px]">
                    <span className="font-medium" style={{ color: toneText(row.color) }}>
                      {row.value}
                    </span>
                    <span className="ml-2 text-[var(--text-muted)]">{row.eta}</span>
                  </div>
                </div>
                <DotMatrixDitherBar
                  percent={row.percent}
                  color={row.color}
                  heightPx={9}
                  mode="matrix"
                  animated={false}
                  ariaLabel={`${row.name} stamina ${row.value}`}
                />
              </div>
            ))}
          </div>
        </div>

        {/* Endgame & resets (balanced right column on md+) */}
        <div className="hidden min-h-0 flex-col rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2.5 md:flex">
          <div className="flex shrink-0 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <svg
                width="13"
                height="13"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
                className="shrink-0 text-[var(--text-muted)]"
              >
                <path
                  d="M4.5 2.5h7v3.2a3.5 3.5 0 1 1-7 0V2.5ZM8 9.2v3.3M5.5 13h5M4.5 3.8H2.8a1.2 1.2 0 0 0 0 2.4h1.7M11.5 3.8h1.7a1.2 1.2 0 1 1 0 2.4h-1.7"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="truncate text-[11.5px] font-semibold text-[var(--text-primary)]">
                Endgame &amp; resets
              </span>
              <span className="hidden shrink-0 text-[10px] text-[var(--text-muted)] tabular-nums lg:inline">
                3/12 cleared
              </span>
            </div>

            <div className="inline-flex shrink-0 items-center rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-[2px] text-[10px]">
              {(["all", "pending"] as const).map((mode) => {
                const isSelected = endgameFilter === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setEndgameFilter(mode)}
                    className={`pressable cursor-pointer rounded-[4px] px-2 py-0.5 font-medium capitalize transition-colors duration-150 ${
                      isSelected
                        ? "bg-[var(--seg-active-bg)] text-[var(--text-primary)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {mode}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-1.5 flex min-h-0 flex-1 flex-col justify-between divide-y divide-[var(--border-subtle)]">
            {visibleEndgame.map((item, idx) => (
              <div
                key={item.id}
                className={`${
                  idx >= 4 ? "hidden lg:flex" : "flex"
                } min-h-0 flex-1 items-center justify-between gap-2 py-[3px] first:pt-0 last:pb-0`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="truncate text-[11px] leading-tight font-medium text-[var(--text-primary)]">
                      {item.title}
                    </span>
                  </div>
                  <div className="truncate pl-3 text-[9.5px] leading-tight text-[var(--text-muted)]">
                    {item.subtitle}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2 tabular-nums">
                  <span className="hidden whitespace-nowrap text-[9.5px] text-[var(--text-subtle)] lg:inline">
                    {item.timeLeft}
                  </span>
                  <span className="hidden h-[4px] w-6 shrink-0 overflow-hidden rounded-full bg-[var(--bg-recessed)] lg:block">
                    {item.progress > 0 && (
                      <span
                        className="block h-full rounded-full"
                        style={{
                          width: `${item.progress}%`,
                          backgroundColor: item.color,
                        }}
                      />
                    )}
                  </span>
                  <span className="min-w-[68px] shrink-0 whitespace-nowrap text-right font-mono-tech text-[10px] font-medium text-[var(--text-secondary)]">
                    {item.score}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Tier 3: Utility Strip (2-col on mobile/tablet -> 3-col balanced bento on desktop lg+) */}
      <div className="grid shrink-0 grid-cols-2 gap-1.5 sm:gap-2.5 lg:grid-cols-3">
        {/* Quick routines (desktop lg+ third column) */}
        <div className="hidden flex-col justify-between rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2.5 lg:flex">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[var(--text-primary)]">
              Quick routines
            </span>
            <button
              type="button"
              onClick={() => onSelectView("routines")}
              className="pressable inline-flex cursor-pointer items-center gap-0.5 text-[9.5px] text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
            >
              <span>Open builder</span>
              <ArrowUpRightIcon size={10} />
            </button>
          </div>
          <div className="mt-1.5 space-y-1">
            <div className="flex items-center justify-between gap-2 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-2 py-1">
              <div className="min-w-0">
                <div className="truncate text-[10.5px] leading-tight font-medium text-[var(--text-primary)]">
                  Fast Dailies
                </div>
                <div className="text-[9px] leading-tight text-[var(--text-muted)]">Manual</div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-[5px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--text-primary)]">
                <PlayTriangle size={7} />
                Run
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-2 py-1">
              <div className="min-w-0">
                <div className="truncate text-[10.5px] leading-tight font-medium text-[var(--text-primary)]">
                  Sunday Weeklies
                </div>
                <div className="text-[9px] leading-tight text-[var(--text-muted)] tabular-nums">
                  Overnight
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-[5px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--text-primary)]">
                <PlayTriangle size={7} />
                Run
              </span>
            </div>
          </div>
        </div>

        {/* Server resets (all viewports) */}
        <div className="flex flex-col justify-between rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2 sm:p-2.5">
          <div className="flex items-center justify-between gap-1.5">
            <span className="truncate text-[10.5px] font-semibold text-[var(--text-primary)] sm:text-[11px]">
              Server resets
            </span>

            {/* Compact region cycle button on mobile (< sm) */}
            <button
              type="button"
              onClick={cycleRegion}
              aria-label={`Switch server region (currently ${region})`}
              className="pressable inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-1.5 py-0.5 text-[9px] font-medium text-[var(--text-primary)] sm:hidden"
            >
              <span>{region}</span>
              <RefreshMicroIcon size={9} className="text-[var(--text-subtle)]" />
            </button>

            {/* Full region toggle on sm+ */}
            <div className="hidden shrink-0 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-[1.5px] text-[9.5px] sm:inline-flex">
              {REGION_ORDER.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRegion(r)}
                  className={`pressable cursor-pointer rounded-[4px] px-1.5 py-0.5 font-medium transition-colors duration-150 ${
                    region === r
                      ? "bg-[var(--seg-active-bg)] text-[var(--text-primary)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-1.5 divide-y divide-[var(--border-subtle)] rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-2 tabular-nums">
            <div className="flex items-center justify-between gap-1.5 py-1">
              <div className="min-w-0">
                <div className="truncate text-[9.5px] leading-tight text-[var(--text-secondary)] sm:text-[10px]">
                  Daily<span className="hidden sm:inline"> reset</span>
                </div>
                <div className="hidden text-[9px] leading-tight text-[var(--text-subtle)] sm:block">
                  {resetInfo.dailySub}
                </div>
              </div>
              <span className="shrink-0 whitespace-nowrap font-mono-tech text-[10.5px] font-semibold text-[var(--text-primary)] sm:text-[11.5px]">
                {resetInfo.daily}
              </span>
            </div>
            <div className="flex items-center justify-between gap-1.5 py-1">
              <div className="min-w-0">
                <div className="truncate text-[9.5px] leading-tight text-[var(--text-secondary)] sm:text-[10px]">
                  Weekly<span className="hidden sm:inline"> reset</span>
                </div>
                <div className="hidden text-[9px] leading-tight text-[var(--text-subtle)] sm:block">
                  {resetInfo.weeklySub}
                </div>
              </div>
              <span className="shrink-0 whitespace-nowrap font-mono-tech text-[10.5px] font-semibold text-[var(--text-primary)] sm:text-[11px]">
                {resetInfo.weekly}
              </span>
            </div>
          </div>
        </div>

        {/* Daily web check-ins (all viewports) */}
        <div className="flex flex-col justify-between rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2 sm:p-2.5">
          <div className="flex items-center justify-between gap-1.5">
            <span className="truncate text-[10.5px] font-semibold text-[var(--text-primary)] sm:text-[11px]">
              <span className="sm:hidden">Check-ins</span>
              <span className="hidden sm:inline">Daily web check-ins</span>
            </span>
            <span className="shrink-0 whitespace-nowrap text-[9px] font-medium text-[var(--tone-success)] tabular-nums sm:text-[9.5px]">
              <span className="sm:hidden">4/4 ✓</span>
              <span className="hidden sm:inline">✓ All claimed</span>
            </span>
          </div>
          <div className="mt-1.5 grid grid-cols-2 gap-1 sm:gap-1.5">
            {[
              { name: "Genshin", short: "GI", color: GAME_COLORS.genshin },
              { name: "Star Rail", short: "HSR", color: GAME_COLORS.hsr },
              { name: "ZZZ", short: "ZZZ", color: GAME_COLORS.zzz },
              { name: "Endfield", short: "END", color: GAME_COLORS.endfield },
            ].map((item) => (
              <div
                key={item.name}
                className="flex items-center justify-between gap-1 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-1.5 py-1 text-[9.5px] sm:rounded-[7px] sm:px-2 sm:py-1.5 sm:text-[10px]"
              >
                <span className="flex min-w-0 items-center gap-1">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="truncate font-medium text-[var(--text-primary)]">
                    <span className="sm:hidden">{item.short}</span>
                    <span className="hidden sm:inline">{item.name}</span>
                  </span>
                </span>
                <span className="shrink-0 whitespace-nowrap font-mono-tech text-[9px] text-[var(--tone-success)] tabular-nums sm:text-[9.5px]">
                  <span className="sm:hidden">✓</span>
                  <span className="hidden sm:inline">D3 ✓</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
});

const ProfilesView = memo(function ProfilesView({
  onSelectView,
}: {
  onSelectView: (view: HeroAppViewId) => void;
}) {
  const [copiedBuild, setCopiedBuild] = useState(false);

  const handleCopyDemo = () => {
    setCopiedBuild(true);
    window.setTimeout(() => setCopiedBuild(false), 1600);
  };

  return (
    <div className="flex h-full flex-col gap-2 overflow-hidden p-2.5 sm:gap-2 sm:p-3 lg:gap-2 lg:p-3">
      {/* Genshin Hero Banner matching Halcyon's real GameDetailView (left launchpad + unobstructed right Inteyvat Braille art) */}
      <div className="relative shrink-0 overflow-hidden rounded-[11px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-2 sm:px-3.5 sm:py-2.5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-[74%] opacity-82"
          style={{
            maskImage:
              "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 26%, black 58%)",
            WebkitMaskImage:
              "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 26%, black 58%)",
          }}
        >
          <SiteBrailleArt src="./assets/art-genshin.webp" density="banner" anchor="bottom-right" />
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "linear-gradient(90deg, var(--bg-surface) 0%, color-mix(in srgb, var(--bg-surface) 90%, transparent) 38%, transparent 74%)",
          }}
        />

        <div className="relative z-10 flex items-center justify-between gap-2 sm:block">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] sm:text-[10.5px]">
              <span
                className="h-2.5 w-[2px] rounded-full"
                style={{ backgroundColor: GAME_COLORS.genshin }}
              />
              <span className="font-medium text-[var(--text-secondary)]">BetterGI</span>
              <span className="text-[var(--text-subtle)]">·</span>
              <span className="inline-flex items-center gap-1 font-medium text-[var(--tone-success)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-success)]" />
                Online
              </span>
            </div>

            <div className="font-display mt-0.5 truncate text-[15px] leading-tight font-semibold tracking-[-0.025em] text-[var(--text-primary)] sm:text-[18px] lg:text-[19px]">
              Genshin Impact
            </div>
            <div className="mt-0.5 hidden text-[10.5px] text-[var(--text-muted)] sm:block">
              Commissions, resin, and expeditions
            </div>

            {/* Action buttons + left-aligned meta stats below (matches real Halcyon GameDetailView) */}
            <div className="mt-2 hidden items-center gap-2 sm:flex">
              <span className="inline-flex items-center gap-1.5 rounded-[7px] bg-[#d6b46a] px-2.5 py-1 text-[10.5px] font-semibold text-[#121318]">
                <GamepadMini size={11} />
                <span>Play</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-[7px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[10.5px] font-medium text-[var(--text-primary)]">
                <PlayTriangle size={8} />
                <span>Run dailies</span>
              </span>
              <span className="hidden items-center gap-1 px-1.5 py-1 font-mono-tech text-[10px] text-[var(--text-muted)] md:inline-flex">
                <span>&gt;_</span>
                <span>View logs</span>
              </span>
            </div>

            <div className="mt-2 hidden items-center gap-x-5 tabular-nums lg:flex">
              <div>
                <div className="text-[9px] text-[var(--text-subtle)]">Playtime</div>
                <div className="text-[10.5px] leading-tight font-semibold text-[var(--text-primary)]">
                  0m
                </div>
              </div>
              <div>
                <div className="text-[9px] text-[var(--text-subtle)]">Last played</div>
                <div className="text-[10.5px] leading-tight font-semibold text-[var(--text-primary)]">
                  Never
                </div>
              </div>
              <div>
                <div className="text-[9px] text-[var(--text-subtle)]">Daily reset</div>
                <div className="font-mono-tech text-[10.5px] leading-tight font-semibold text-[var(--text-primary)]">
                  16:08:05
                </div>
              </div>
            </div>
          </div>

          {/* Mobile compact actions (< sm) */}
          <div className="flex shrink-0 items-center gap-1.5 sm:hidden">
            <span className="inline-flex items-center gap-1 rounded-[7px] bg-[#d6b46a] px-2.5 py-1 text-[10px] font-semibold text-[#121318]">
              <GamepadMini size={10} />
              <span>Play</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-[7px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-1 text-[10px] font-medium text-[var(--text-primary)]">
              <PlayTriangle size={7} />
              <span>Run</span>
            </span>
          </div>
        </div>
      </div>

      {/* Sub-tabs (sm+) */}
      <div className="hidden shrink-0 items-center justify-between gap-2 sm:flex">
        <div className="inline-flex items-center gap-1 text-[11px]">
          <button
            type="button"
            onClick={() => onSelectView("overview")}
            className="pressable cursor-pointer rounded-[6px] px-2 py-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            Overview
          </button>
          <span className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-medium text-[var(--text-primary)]">
            Profile
          </span>
          <span className="rounded-[6px] px-2 py-0.5 text-[var(--text-muted)]">Config</span>
          <button
            type="button"
            onClick={() => onSelectView("graphics")}
            className="pressable cursor-pointer rounded-[6px] px-2 py-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            Game
          </button>
        </div>

        <span className="inline-flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
          <span>Synced just now ·</span>
          <RefreshMicroIcon size={10} />
          <span>Refresh</span>
        </span>
      </div>

      {/* Traveler Namecard with real Columbina avatar & namecard artwork */}
      <div className="relative shrink-0 overflow-hidden rounded-[11px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-2 sm:px-3.5 sm:py-2.5">
        <img
          src="./assets/namecard-columbina.webp"
          alt=""
          aria-hidden="true"
          loading="lazy"
          decoding="async"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[50%_38%] opacity-28"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "linear-gradient(90deg, var(--bg-surface) 0%, color-mix(in srgb, var(--bg-surface) 78%, transparent) 32%, color-mix(in srgb, var(--bg-surface) 58%, transparent) 66%, color-mix(in srgb, var(--bg-surface) 86%, transparent) 100%)",
          }}
        />
        <div className="relative z-10 flex flex-col justify-between gap-2 md:flex-row md:items-center">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-block h-8 w-8 shrink-0 overflow-hidden rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] sm:h-10 sm:w-10">
              <img
                src="./assets/avatar-columbina.webp"
                alt="Traveler avatar"
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover object-top"
              />
            </span>
            <div className="min-w-0">
              <div className="font-display text-[13.5px] leading-tight font-semibold tracking-[-0.015em] text-[var(--text-primary)] sm:text-[15px]">
                Traveler
              </div>
              <div className="mt-0.5 truncate text-[10px] text-[var(--text-muted)] tabular-nums sm:text-[10.5px]">
                <span className="font-semibold" style={{ color: toneText(GAME_COLORS.genshin) }}>
                  AR 60
                </span>
                <span> · WL 9 · Asia Server</span>
                <span className="hidden sm:inline"> · UID ···· 0000 · </span>
                <span className="hidden items-center gap-0.5 sm:inline-flex">
                  <span>Enka.Network</span>
                  <ArrowUpRightIcon size={10} className="opacity-75" />
                </span>
              </div>
              <div className="mt-0.5 hidden text-[9.5px] italic text-[var(--text-subtle)] lg:block">
                &ldquo;Ad Astra Abyssosque.&rdquo;
              </div>
            </div>
          </div>

          <div className="grid grid-cols-[repeat(3,minmax(0,1fr))_auto] gap-2 border-t border-[var(--border-subtle)] pt-1.5 tabular-nums sm:grid-cols-4 md:flex md:shrink-0 md:items-center md:gap-4 md:border-t-0 md:pt-0 lg:gap-5">
            {[
              { label: "Active days", shortLabel: "Days", val: "1,805" },
              { label: "Achievements", shortLabel: "Achv.", val: "1,534" },
              { label: "Characters", shortLabel: "Chars", val: "104" },
              { label: "Spiral Abyss", shortLabel: "Abyss", val: "12-3 · 36★" },
            ].map((stat) => (
              <div key={stat.label} className="min-w-0">
                <div className="truncate text-[9px] text-[var(--text-muted)] sm:text-[9.5px]">
                  <span className="sm:hidden">{stat.shortLabel}</span>
                  <span className="hidden sm:inline">{stat.label}</span>
                </div>
                <div className="whitespace-nowrap text-[12px] leading-tight font-semibold text-[var(--text-primary)] sm:text-[13px]">
                  {stat.val}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Summary sub-tabs (lg+) */}
      <div className="hidden shrink-0 items-center gap-4 border-b border-[var(--border-subtle)] text-[11px] lg:flex">
        <span
          className="border-b-2 pb-1 font-semibold text-[var(--text-primary)]"
          style={{ borderColor: GAME_COLORS.genshin }}
        >
          Summary
        </span>
        <span className="pb-1 text-[var(--text-muted)] tabular-nums">Characters (104)</span>
        <span className="pb-1 text-[var(--text-muted)]">World &amp; TCG</span>
      </div>

      {/* Real Halcyon Character Spotlight Card (edge-to-edge portrait plate + hairline build sheet) */}
      <div className="relative grid min-h-0 flex-1 grid-cols-[112px_1fr] overflow-hidden rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] sm:grid-cols-12">
        {/* Left: Full-bleed Arlecchino Portrait Plate with seamless right & bottom dissolve */}
        <div
          className="relative h-full overflow-hidden sm:col-span-4"
          style={{
            background: `radial-gradient(circle at 46% 32%, ${toneTint("#e27a7a", 22)}, var(--bg-surface) 78%)`,
          }}
        >
          <img
            src="./assets/char-arlecchino.webp"
            alt="Arlecchino portrait"
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover object-[48%_14%]"
          />
          {/* Soft right-edge dissolve into card surface (matches real GenshinProfileView) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "linear-gradient(to right, transparent 54%, color-mix(in srgb, var(--bg-surface) 64%, transparent) 84%, var(--bg-surface) 100%)",
            }}
          />
          {/* Soft bottom vignette */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-14"
            style={{
              background:
                "linear-gradient(to top, var(--bg-surface) 0%, color-mix(in srgb, var(--bg-surface) 58%, transparent) 45%, transparent 100%)",
            }}
          />
        </div>

        {/* Right: Exact Halcyon Spotlight Build Sheet */}
        <div className="relative z-10 flex min-w-0 flex-col justify-between px-2.5 py-2 sm:col-span-8 sm:px-4 sm:py-3 lg:px-5 lg:py-3">
          {/* Header: Name + Friendship + Pyro/Polearm/Lv.90/C6 diamond pips */}
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <div className="font-display truncate text-[15px] leading-tight font-semibold tracking-[-0.02em] text-[var(--text-primary)] sm:text-[18px] lg:text-[19px]">
                Arlecchino
              </div>
              <span className="hidden shrink-0 text-[10px] font-medium text-[var(--text-subtle)] tabular-nums sm:inline">
                Friendship 10
              </span>
            </div>

            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-[var(--text-muted)] tabular-nums sm:text-[11px]">
              <span className="inline-flex items-center gap-1 font-medium" style={{ color: toneText("#e27a7a") }}>
                <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12.6 2.6c.4 3.1-1.9 4.7-2.6 6.8-.5 1.5.2 2.9 1.3 3.7-.3-1.4.4-2.8 1.7-3.6.7 2.2 3.1 3.7 3.1 6.7a5.9 5.9 0 0 1-11.8 0c0-3.3 2.3-5.6 4.4-7.9 1.6-1.8 3.2-3.5 3.9-5.7Z" />
                </svg>
                <span>Pyro</span>
              </span>
              <span className="hidden text-[var(--text-subtle)] sm:inline">·</span>
              <span className="hidden sm:inline">Polearm</span>
              <span className="text-[var(--text-subtle)]">·</span>
              <span className="font-medium text-[var(--text-secondary)]">Lv. 90</span>
              <span className="text-[var(--text-subtle)]">·</span>
              <span className="inline-flex items-center gap-1">
                <span aria-hidden="true" className="hidden items-center gap-[2px] sm:inline-flex">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <span
                      key={i}
                      className="inline-block h-[5px] w-[5px] rotate-45 rounded-[1px]"
                      style={{ backgroundColor: toneText("#e27a7a") }}
                    />
                  ))}
                </span>
                <span className="font-semibold" style={{ color: toneText("#e27a7a") }}>
                  C6
                </span>
              </span>
            </div>
          </div>

          {/* Crit Ratio / CV + Borderless 4-Column Stat Strip with Hairline Dividers */}
          <div className="space-y-1.5">
            <div className="flex items-baseline gap-1.5 text-[10px] tabular-nums sm:text-[10.5px]">
              <span className="text-[var(--text-subtle)]">Crit Ratio</span>
              <span className="font-semibold text-[var(--text-secondary)]">1 : 2.8</span>
              <span className="font-semibold text-[var(--tone-success)]">· 165.7 CV</span>
            </div>

            <div className="grid grid-cols-2 gap-y-1.5 tabular-nums sm:grid-cols-4 sm:gap-y-0 sm:divide-x sm:divide-[var(--border-subtle)]">
              {[
                { label: "CRIT Rate", val: "76.4%", color: GAME_COLORS.genshin },
                { label: "CRIT DMG", val: "217.4%", color: GAME_COLORS.genshin },
                { label: "ATK", val: "2,299", color: null },
                { label: "Pyro DMG", val: "46.6%", color: "#e27a7a" },
              ].map((s, idx) => (
                <div
                  key={s.label}
                  className={`min-w-0 ${idx > 0 ? "sm:pl-3" : ""} ${idx < 3 ? "sm:pr-2" : ""}`}
                >
                  <div className="truncate text-[9.5px] font-medium text-[var(--text-subtle)] sm:text-[10px]">
                    {s.label}
                  </div>
                  <div
                    className="font-display mt-0.5 whitespace-nowrap text-[14.5px] leading-none font-semibold tracking-[-0.02em] sm:text-[17px] lg:text-[18.5px]"
                    style={{ color: s.color ? toneText(s.color) : "var(--text-primary)" }}
                  >
                    {s.val}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Weapon (with real Crimson Moon icon), 4pc Artifact Set & Talents */}
          <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-2">
            <div className="flex min-w-0 items-center gap-2">
              <img
                src="./assets/weapon-crimson-moon.webp"
                alt="Crimson Moon's Semblance"
                loading="lazy"
                decoding="async"
                className="h-7 w-7 shrink-0 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-recessed)] object-contain p-0.5 sm:h-8 sm:w-8"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-1.5 text-[10.5px] leading-tight sm:text-[11.5px]">
                  <span className="truncate font-medium text-[var(--text-primary)]">
                    Crimson Moon&apos;s Semblance
                  </span>
                  <span
                    className="hidden shrink-0 text-[10px] font-medium tabular-nums sm:inline"
                    style={{ color: toneText(GAME_COLORS.genshin) }}
                  >
                    Lv. 90 · R1 · 5★
                  </span>
                </div>
                <div className="mt-0.5 truncate text-[9.5px] leading-tight sm:text-[10.5px]">
                  <span className="font-semibold" style={{ color: toneText(GAME_COLORS.genshin) }}>
                    4pc
                  </span>{" "}
                  <span className="text-[var(--text-muted)]">Fragment of Harmonic Whimsy</span>
                </div>
              </div>
            </div>

            <div className="hidden items-baseline gap-2 text-[10.5px] tabular-nums sm:flex">
              <span className="text-[var(--text-subtle)]">Talents</span>
              <span className="inline-flex items-baseline gap-1.5">
                <span>
                  <span className="text-[var(--text-muted)]">Normal </span>
                  <span className="font-semibold" style={{ color: toneText(GAME_COLORS.genshin) }}>
                    13
                  </span>
                </span>
                <span className="text-[var(--text-subtle)]/50">/</span>
                <span>
                  <span className="text-[var(--text-muted)]">Skill </span>
                  <span className="font-semibold" style={{ color: toneText(GAME_COLORS.genshin) }}>
                    10
                  </span>
                </span>
                <span className="text-[var(--text-subtle)]/50">/</span>
                <span>
                  <span className="text-[var(--text-muted)]">Burst </span>
                  <span className="font-semibold" style={{ color: toneText(GAME_COLORS.genshin) }}>
                    13
                  </span>
                </span>
              </span>
            </div>
          </div>

          {/* Action Footer: Inspect full build + interactive Copy build */}
          <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2">
            <span className="inline-flex items-center gap-1 rounded-[7px] bg-[var(--btn-primary-bg)] px-2.5 py-1 text-[10.5px] font-semibold text-[var(--btn-primary-text)] sm:px-3">
              <span>Inspect full build</span>
              <ArrowUpRightIcon size={11} />
            </span>

            <button
              type="button"
              onClick={handleCopyDemo}
              className="pressable hidden cursor-pointer items-center gap-1.5 rounded-[7px] px-2 py-1 text-[10.5px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] sm:inline-flex"
            >
              {copiedBuild ? (
                <>
                  <AnimatedCheckmark size={11} className="text-[var(--tone-success)]" />
                  <span className="text-[var(--tone-success)]">Copied</span>
                </>
              ) : (
                <>
                  <svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <rect
                      x="5.5"
                      y="5.5"
                      width="8"
                      height="8"
                      rx="1.5"
                      stroke="currentColor"
                      strokeWidth="1.3"
                    />
                    <path
                      d="M3.5 10.5H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h6.5a1 1 0 0 1 1 1v.5"
                      stroke="currentColor"
                      strokeWidth="1.3"
                      strokeLinecap="round"
                    />
                  </svg>
                  <span>Copy build</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});

function NodeArrowH() {
  return (
    <div className="flex items-center justify-center text-[var(--text-subtle)]" aria-hidden="true">
      <svg width="24" height="14" viewBox="0 0 24 14" fill="none">
        <path d="M1 7h18" stroke="currentColor" strokeWidth="1.25" />
        <path d="m16 3.5 4 3.5-4 3.5" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

function NodeArrowV() {
  return (
    <div className="flex justify-center text-[var(--text-subtle)]" aria-hidden="true">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
        <path d="M7 1v9.5" stroke="currentColor" strokeWidth="1.25" />
        <path d="m4 8 3 3.5L10 8" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

const RoutinesView = memo(function RoutinesView() {
  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Routine Builder Top Bar */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <div className="hidden items-center rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-[2px] text-[10.5px] sm:inline-flex">
            <span className="rounded-[5px] bg-[var(--bg-elevated)] px-2 py-0.5 font-medium text-[var(--text-primary)]">
              Builder
            </span>
            <span className="px-2 py-0.5 text-[var(--text-muted)]">Schedule</span>
          </div>

          <span className="inline-flex min-w-0 items-center gap-1.5 rounded-[7px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[10.5px] font-medium text-[var(--text-primary)]">
            <svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ color: "var(--accent-planet)" }}>
              <path d="M9.2 1.8 3.6 9h4.1l-.9 5.2L12.4 7H8.3l.9-5.2Z" stroke="currentColor" strokeWidth="1.45" strokeLinejoin="round" />
            </svg>
            <span className="truncate">Fast Dailies</span>
            <span className="ml-0.5 inline-flex shrink-0 items-center gap-0.5 text-[9.5px] text-[var(--text-muted)] tabular-nums">
              <span>2</span>
              <ChevronDownIcon size={9} />
            </span>
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span className="hidden rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[10.5px] text-[var(--text-muted)] lg:inline-flex">
            Focus canvas
          </span>
          <span className="hidden rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[10.5px] text-[var(--text-muted)] md:inline-flex">
            Test path
          </span>
          <span className="hidden rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[10.5px] text-[var(--text-muted)] sm:inline-flex">
            Save
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-[7px] bg-[var(--btn-primary-bg)] px-2.5 py-1 text-[10.5px] font-semibold text-[var(--btn-primary-text)]">
            <PlayTriangle size={8} />
            <span className="sm:hidden">Run</span>
            <span className="hidden sm:inline">Run routine</span>
          </span>
        </div>
      </div>

      {/* Dot-grid Node Stage */}
      <div
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[length:18px_18px] p-2.5 sm:px-4 sm:py-3.5 lg:px-5 lg:py-4"
        style={{
          backgroundImage:
            "radial-gradient(var(--dot-grid, var(--border-hairline)) 1px, transparent 1px)",
        }}
      >
        {/* Desktop & Tablet 2-Row Faithful Graph (md+) */}
        <div className="hidden min-h-0 flex-1 flex-col justify-center pb-2 md:flex">
          {/* Row 1: Trigger -> Genshin -> Star Rail */}
          <div className="relative z-10 grid grid-cols-[0.95fr_24px_1.35fr_24px_1.35fr] items-center">
            {/* Trigger Node */}
            <div className="relative rounded-[11px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2.5 shadow-sm lg:p-3.5">
              <div className="flex items-center gap-1.5 border-b border-[var(--border-subtle)] pb-1.5 lg:pb-2">
                <span
                  className="inline-flex h-5 w-5 items-center justify-center rounded-[5px]"
                  style={{
                    backgroundColor: toneTint("#579cd4", 16),
                    color: toneText("#579cd4"),
                  }}
                >
                  <svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M9.2 1.8 3.6 9h4.1l-.9 5.2L12.4 7H8.3l.9-5.2Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                  </svg>
                </span>
                <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">
                  Trigger
                </span>
              </div>
              <div className="mt-1.5 text-[11px] font-medium text-[var(--text-primary)] lg:mt-2.5 lg:text-[11.5px]">
                Manual launch
              </div>
              <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                Click Run or Overview menu
              </div>
              <span
                aria-hidden="true"
                className="absolute top-1/2 -right-[4px] h-2 w-2 -translate-y-1/2 rounded-full border border-[var(--bg-canvas)] bg-[var(--accent-planet)]"
              />
            </div>

            <NodeArrowH />

            {/* Genshin Node */}
            <div className="relative rounded-[11px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2.5 shadow-sm lg:p-3.5">
              <span
                aria-hidden="true"
                className="absolute top-1/2 -left-[4px] h-2 w-2 -translate-y-1/2 rounded-full border border-[var(--bg-canvas)] bg-[var(--text-muted)]"
              />
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-1.5 lg:pb-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: GAME_COLORS.genshin }}
                  />
                  <span className="truncate text-[11.5px] font-semibold text-[var(--text-primary)]">
                    Genshin
                  </span>
                  <span className="truncate text-[10px] text-[var(--text-muted)]">BetterGI</span>
                </div>
                <span className="shrink-0 text-[10px] text-[var(--text-subtle)]">Config</span>
              </div>
              <div className="mt-1.5 text-[11px] font-medium text-[var(--text-primary)] lg:mt-2.5 lg:text-[11.5px]">
                Domain: Bot default domain
              </div>
              <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                Katheryne dailies · Expeditions · Auto Resin
              </div>
              <div className="mt-2 flex items-center justify-between border-t border-[var(--border-subtle)] pt-1.5 text-[9.5px] text-[var(--text-subtle)] lg:mt-2.5 lg:pt-2">
                <span>Auto-capture &amp; logs</span>
                <span>Close after</span>
              </div>
              <span
                aria-hidden="true"
                className="absolute top-1/2 -right-[4px] h-2 w-2 -translate-y-1/2 rounded-full border border-[var(--bg-canvas)]"
                style={{ backgroundColor: GAME_COLORS.genshin }}
              />
            </div>

            <NodeArrowH />

            {/* Star Rail Node */}
            <div className="relative rounded-[11px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2.5 shadow-sm lg:p-3.5">
              <span
                aria-hidden="true"
                className="absolute top-1/2 -left-[4px] h-2 w-2 -translate-y-1/2 rounded-full border border-[var(--bg-canvas)] bg-[var(--text-muted)]"
              />
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-1.5 lg:pb-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: GAME_COLORS.hsr }}
                  />
                  <span className="truncate text-[11.5px] font-semibold text-[var(--text-primary)]">
                    Star Rail
                  </span>
                  <span className="truncate text-[10px] text-[var(--text-muted)]">
                    March7thAssistant
                  </span>
                </div>
                <span className="shrink-0 text-[10px] text-[var(--text-subtle)]">Config</span>
              </div>
              <div className="mt-1.5 text-[11px] font-medium text-[var(--text-primary)] lg:mt-2.5 lg:text-[11.5px]">
                Farm: Cavern of Corrosion
              </div>
              <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">Daily training</div>
              <div className="mt-2 flex items-center justify-between border-t border-[var(--border-subtle)] pt-1.5 text-[9.5px] text-[var(--text-subtle)] lg:mt-2.5 lg:pt-2">
                <span>Auto-capture &amp; logs</span>
                <span>Close after</span>
              </div>
              <span
                aria-hidden="true"
                className="absolute -bottom-[4px] right-[18px] h-2 w-2 rounded-full border border-[var(--bg-canvas)]"
                style={{ backgroundColor: GAME_COLORS.hsr }}
              />
            </div>
          </div>

          {/* Serpentine return connector from Row 1 Star Rail bottom-right port to Row 2 ZZZ top input port */}
          <div
            aria-hidden="true"
            className="relative z-0 h-11 w-full text-[var(--text-subtle)] lg:h-14"
          >
            <div
              className="absolute inset-y-0"
              style={{ left: "calc(12% + 33px)", right: "23px" }}
            >
              <svg
                viewBox="0 0 1000 48"
                preserveAspectRatio="none"
                className="h-full w-full overflow-visible"
              >
                <path
                  d="M 1000 0 L 1000 18 Q 1000 24 986 24 L 14 24 Q 0 24 0 30 L 0 41"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.35"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
              <svg
                width="10"
                height="10"
                viewBox="0 0 10 10"
                fill="none"
                className="absolute bottom-[1px] left-0 -translate-x-1/2"
              >
                <path
                  d="M 5 0 L 5 7.5 M 1.5 4 L 5 7.5 L 8.5 4"
                  stroke="currentColor"
                  strokeWidth="1.35"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          </div>

          {/* Row 2: ZZZ -> End action */}
          <div className="relative z-10 grid grid-cols-[12%_1.45fr_24px_1.1fr_15%] items-center">
            <div aria-hidden="true" />

            {/* ZZZ Node */}
            <div className="relative rounded-[11px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2.5 shadow-sm lg:p-3.5">
              <span
                aria-hidden="true"
                className="absolute -top-[4px] left-[28px] h-2 w-2 rounded-full border border-[var(--bg-canvas)] bg-[var(--text-muted)]"
              />
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-1.5 lg:pb-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: GAME_COLORS.zzz }}
                  />
                  <span className="truncate text-[11.5px] font-semibold text-[var(--text-primary)]">
                    ZZZ
                  </span>
                  <span className="truncate text-[10px] text-[var(--text-muted)]">OneDragon</span>
                </div>
                <span className="shrink-0 text-[10px] text-[var(--text-subtle)]">Config</span>
              </div>
              <div className="mt-1.5 text-[11px] font-medium text-[var(--text-primary)] lg:mt-2.5 lg:text-[11.5px]">
                Farm: Routine Cleanup
              </div>
              <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">Coffee · Scratch</div>
              <div className="mt-2 flex items-center justify-between border-t border-[var(--border-subtle)] pt-1.5 text-[9.5px] text-[var(--text-subtle)] lg:mt-2.5 lg:pt-2">
                <span>Auto-capture &amp; logs</span>
                <span>Close after</span>
              </div>
              <span
                aria-hidden="true"
                className="absolute top-1/2 -right-[4px] h-2 w-2 -translate-y-1/2 rounded-full border border-[var(--bg-canvas)]"
                style={{ backgroundColor: GAME_COLORS.zzz }}
              />
            </div>

            <NodeArrowH />

            {/* End Action Node */}
            <div className="relative rounded-[11px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2.5 shadow-sm lg:p-3.5">
              <span
                aria-hidden="true"
                className="absolute top-1/2 -left-[4px] h-2 w-2 -translate-y-1/2 rounded-full border border-[var(--bg-canvas)] bg-[var(--text-muted)]"
              />
              <div className="flex items-center gap-1.5 border-b border-[var(--border-subtle)] pb-1.5 lg:pb-2">
                <span
                  className="inline-flex h-5 w-5 items-center justify-center rounded-[5px]"
                  style={{
                    backgroundColor: toneTint(GAME_COLORS.hsr, 16),
                    color: toneText(GAME_COLORS.hsr),
                  }}
                >
                  <svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M3.5 13.5v-11m0 .5h8.2l-1.8 3 1.8 3H3.5" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">
                  End action
                </span>
              </div>
              <div className="mt-1.5 text-[11px] font-medium text-[var(--text-primary)] lg:mt-2.5 lg:text-[11.5px]">
                Close all
              </div>
              <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                Close all games &amp; bots
              </div>
            </div>

            <div aria-hidden="true" />
          </div>
        </div>

        {/* Mobile & Small Tablet Compact 4-Node Vertical Flow (< md) */}
        <div className="flex min-h-0 flex-1 flex-col justify-center md:hidden">
          {[
            {
              title: "Daily Trigger",
              badge: "Overnight",
              detail: "Auto-wake · Manual or scheduled run",
              color: "#579cd4",
            },
            {
              title: "Genshin · BetterGI",
              badge: "Auto Resin",
              detail: "Katheryne dailies · Expeditions · Close after",
              color: GAME_COLORS.genshin,
            },
            {
              title: "Star Rail · March 7th",
              badge: "Cavern",
              detail: "Daily training · Relic farm · Close after",
              color: GAME_COLORS.hsr,
            },
            {
              title: "ZZZ · OneDragon · Sleep",
              badge: "End action",
              detail: "Routine Cleanup · Coffee · Sleep PC after",
              color: GAME_COLORS.zzz,
            },
          ].map((node, idx, arr) => (
            <div key={node.title}>
              <div className="rounded-[9px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: node.color }}
                    />
                    <span className="truncate text-[11.5px] leading-tight font-semibold text-[var(--text-primary)]">
                      {node.title}
                    </span>
                  </div>
                  <span className="shrink-0 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-1.5 py-0.5 font-mono-tech text-[9.5px] leading-none text-[var(--text-muted)] tabular-nums">
                    {node.badge}
                  </span>
                </div>
                <div className="mt-1 truncate pl-3.5 text-[10px] leading-tight text-[var(--text-muted)]">
                  {node.detail}
                </div>
              </div>
              {idx < arr.length - 1 && <NodeArrowV />}
            </div>
          ))}
        </div>

        {/* Bottom Floating Palette Toolbar */}
        <div className="mt-2 flex shrink-0 items-center justify-between gap-2">
          <div className="hidden items-center gap-2 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono-tech text-[10px] text-[var(--text-muted)] tabular-nums sm:inline-flex">
            <span>−</span>
            <span className="text-[var(--text-primary)]">100%</span>
            <span>+</span>
          </div>

          <div className="mx-auto inline-flex flex-nowrap items-center justify-center gap-0.5 rounded-[9px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-1 text-[10.5px] whitespace-nowrap text-[var(--text-secondary)] shadow-sm sm:mx-0 sm:gap-1 sm:px-2 sm:text-[11px]">
            <span className="inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 sm:px-2">
              <span style={{ color: toneText(GAME_COLORS.genshin) }}>+</span> Game
            </span>
            <span className="h-3 w-px bg-[var(--border-subtle)]" aria-hidden="true" />
            <span className="inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 sm:px-2">
              <span className="text-[var(--tone-success)]">+</span> Condition
            </span>
            <span className="h-3 w-px bg-[var(--border-subtle)]" aria-hidden="true" />
            <span className="inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 sm:px-2">
              <span style={{ color: toneText(GAME_COLORS.hsr) }}>+</span> Action
            </span>
            <span className="hidden h-3 w-px bg-[var(--border-subtle)] sm:inline-block" aria-hidden="true" />
            <span className="hidden rounded-[5px] px-2 py-0.5 text-[var(--text-muted)] sm:inline-flex">
              Auto-layout
            </span>
          </div>

          <div className="hidden w-[84px] sm:block" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
});

const GraphicsView = memo(function GraphicsView({
  onSelectView,
}: {
  onSelectView: (view: HeroAppViewId) => void;
}) {
  const [displayMode, setDisplayMode] = useState<"Windowed" | "Borderless" | "Fullscreen">(
    "Borderless"
  );
  const [boostPriority, setBoostPriority] = useState(true);
  const [enableHdr, setEnableHdr] = useState(false);

  return (
    <div className="flex h-full flex-col gap-2 overflow-hidden p-2.5 sm:gap-2 sm:p-3 lg:gap-2.5 lg:p-3.5">
      {/* Compact Genshin Top Bar (sm+) */}
      <div className="hidden shrink-0 items-center justify-between gap-2 rounded-[11px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 sm:flex">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[10px]">
            <span
              className="h-2.5 w-[2px] rounded-full"
              style={{ backgroundColor: GAME_COLORS.genshin }}
            />
            <span className="font-medium text-[var(--text-secondary)]">BetterGI</span>
            <span className="inline-flex items-center gap-1 text-[var(--tone-success)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-success)]" />
              Online
            </span>
          </div>
          <div className="mt-0.5 text-[15px] leading-tight font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
            Genshin Impact
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-[7px] bg-[#d6b46a] px-2.5 py-1 text-[10.5px] font-semibold text-[#121318]">
            <GamepadMini size={11} />
            <span>Play</span>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-[7px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[10.5px] font-medium text-[var(--text-primary)]">
            <PlayTriangle size={8} />
            <span>Run dailies</span>
          </span>
          <span className="hidden font-mono-tech text-[10.5px] text-[var(--text-muted)] tabular-nums md:inline">
            Reset 16:08:02
          </span>
        </div>
      </div>

      {/* Sub-tabs (sm+) */}
      <div className="hidden shrink-0 items-center gap-1 text-[11px] sm:flex">
        <button
          type="button"
          onClick={() => onSelectView("overview")}
          className="pressable cursor-pointer rounded-[6px] px-2 py-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          Overview
        </button>
        <button
          type="button"
          onClick={() => onSelectView("profiles")}
          className="pressable cursor-pointer rounded-[6px] px-2 py-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          Profile
        </button>
        <span className="rounded-[6px] px-2 py-0.5 text-[var(--text-muted)]">Config</span>
        <span className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-medium text-[var(--text-primary)]">
          Game
        </span>
      </div>

      {/* Registry Path & Actions Bar */}
      <div className="flex shrink-0 items-center justify-between gap-2 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 sm:px-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]">
            <svg width="11" height="11" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <path
                d="M2.5 4h9M2.5 7h9M2.5 10h9M5 2.7v2.6M9 5.7v2.6M6.5 8.7v2.6"
                stroke="currentColor"
                strokeWidth="1.2"
                strokeLinecap="round"
              />
            </svg>
          </span>
          <span className="truncate font-mono-tech text-[10.5px] text-[var(--text-muted)]">
            HKCU\Software\miHoYo\Genshin Impact
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 text-[10.5px]">
          <span className="hidden rounded-[6px] px-2 py-1 text-[var(--text-muted)] sm:inline-flex">
            Export
          </span>
          <span className="hidden rounded-[6px] px-2 py-1 text-[var(--text-muted)] sm:inline-flex">
            Import
          </span>
          <span className="rounded-[7px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-1 font-medium text-[var(--text-primary)]">
            <span className="sm:hidden">✓ Apply</span>
            <span className="hidden sm:inline">✓ Apply settings</span>
          </span>
        </div>
      </div>

      {/* Graphics Settings 2-Column Panel */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[11px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-3 py-1.5 sm:py-2">
          <div className="flex items-center gap-2 text-[11.5px] font-semibold text-[var(--text-primary)]">
            <svg
              width="13"
              height="13"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
              className="text-[var(--text-muted)]"
            >
              <rect
                x="2"
                y="2.5"
                width="12"
                height="8.5"
                rx="1.5"
                stroke="currentColor"
                strokeWidth="1.25"
              />
              <path
                d="M5.5 13.5h5M8 11v2.5"
                stroke="currentColor"
                strokeWidth="1.25"
                strokeLinecap="round"
              />
            </svg>
            <span>Graphics settings</span>
          </div>
          <span className="font-mono-tech text-[10.5px] text-[var(--text-muted)] tabular-nums">
            2560 × 1440
          </span>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[var(--border-subtle)] sm:grid-cols-[0.86fr_1.14fr] sm:divide-x sm:divide-y-0 lg:grid-cols-[0.84fr_1.16fr]">
          {/* Left: Game resolution & display */}
          <div className="flex flex-col justify-start gap-2 p-2.5 sm:p-3 lg:gap-2">
            <div className="text-[10.5px] font-semibold text-[var(--text-secondary)]">
              Game resolution &amp; display
            </div>

            <div>
              <div className="mb-1 text-[10px] text-[var(--text-muted)]">Display mode</div>
              <div className="grid grid-cols-3 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-[2.5px] text-[10.5px]">
                {(["Windowed", "Borderless", "Fullscreen"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setDisplayMode(mode)}
                    className={`pressable cursor-pointer rounded-[5px] py-1 font-medium transition-colors duration-150 ${
                      displayMode === mode
                        ? "bg-[var(--seg-active-bg)] text-[var(--text-primary)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            {/* Compact 2-col Resolution + FPS (< lg) */}
            <div className="grid grid-cols-[1.45fr_0.55fr] gap-2 lg:hidden">
              <div>
                <div className="mb-1 text-[10px] text-[var(--text-muted)]">Resolution</div>
                <div className="flex items-center justify-between rounded-[7px] border border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-2 py-1 font-mono-tech text-[10.5px] text-[var(--text-primary)] tabular-nums">
                  <span className="truncate">2560 × 1440</span>
                  <ChevronDownIcon size={10} className="text-[var(--text-muted)]" />
                </div>
              </div>
              <div>
                <div className="mb-1 text-[10px] text-[var(--text-muted)]">FPS limit</div>
                <div className="flex items-center justify-between rounded-[7px] border border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-2 py-1 font-mono-tech text-[10.5px] text-[var(--text-primary)] tabular-nums">
                  <span>60</span>
                  <ChevronDownIcon size={10} className="text-[var(--text-muted)]" />
                </div>
              </div>
            </div>

            {/* Full stacked Resolution + FPS + VSync (lg+) */}
            <div className="hidden space-y-2 lg:block">
              <div>
                <div className="mb-0.5 flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                  <span>Resolution</span>
                  <span className="text-[9.5px]">Custom W × H</span>
                </div>
                <div className="flex items-center justify-between rounded-[7px] border border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-2.5 py-1 font-mono-tech text-[10.5px] text-[var(--text-primary)] tabular-nums">
                  <span>2560 × 1440 (1440p)</span>
                  <ChevronDownIcon size={10} className="text-[var(--text-muted)]" />
                </div>
              </div>

              <div className="grid grid-cols-2 items-end gap-2">
                <div>
                  <div className="mb-0.5 text-[10px] text-[var(--text-muted)]">FPS limit</div>
                  <div className="flex items-center justify-between rounded-[7px] border border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-2.5 py-1 font-mono-tech text-[10.5px] text-[var(--text-primary)] tabular-nums">
                    <span>60</span>
                    <ChevronDownIcon size={10} className="text-[var(--text-muted)]" />
                  </div>
                </div>
                <div className="space-y-0.5 pb-0.5 text-[10px] text-[var(--text-muted)]">
                  <div className="flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded-[3px] border border-[var(--border-strong)] bg-[var(--bg-recessed)]" />
                    <span>VSync</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded-[3px] border border-[var(--border-strong)] bg-[var(--bg-recessed)]" />
                    <span>Resizable window</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-auto space-y-1.5 border-t border-[var(--border-subtle)] pt-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10.5px] leading-tight font-medium text-[var(--text-primary)]">
                    Boost game priority
                  </div>
                  <div className="truncate text-[9.5px] leading-tight text-[var(--text-muted)]">
                    Raises process priority when launched
                  </div>
                </div>
                <MiniSwitch
                  checked={boostPriority}
                  onToggle={() => setBoostPriority((v) => !v)}
                  ariaLabel="Boost game priority"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10.5px] leading-tight font-medium text-[var(--text-primary)]">
                    Enable HDR
                  </div>
                  <div className="truncate text-[9.5px] leading-tight text-[var(--text-muted)]">
                    Requires Windows HDR enabled
                  </div>
                </div>
                <MiniSwitch
                  checked={enableHdr}
                  onToggle={() => setEnableHdr((v) => !v)}
                  ariaLabel="Enable HDR"
                />
              </div>
            </div>
          </div>

          {/* Right: Global graphics quality */}
          <div className="flex flex-col justify-start space-y-2 p-2.5 sm:p-3 lg:space-y-2.5">
            <div className="hidden text-[10.5px] font-semibold text-[var(--text-secondary)] sm:block">
              Global graphics quality
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[10.5px] font-medium text-[var(--text-primary)]">Gamma</span>
                <span className="rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-1.5 py-0.5 font-mono-tech text-[10px] font-semibold text-[var(--text-primary)] tabular-nums">
                  2.20
                </span>
              </div>
              <div className="relative flex h-4 items-center">
                <div className="h-[4px] w-full rounded-full bg-[var(--bg-recessed)]" />
                <div
                  className="absolute left-0 h-[4px] w-[62%] rounded-full"
                  style={{ backgroundColor: GAME_COLORS.genshin }}
                />
                <span
                  aria-hidden="true"
                  className="absolute left-[62%] h-3.5 w-3.5 -translate-x-1/2 rounded-full border border-[var(--border-strong)] bg-[var(--btn-primary-bg)] shadow-sm"
                />
              </div>
            </div>

            <div className="hidden grid-cols-3 gap-1.5 sm:grid lg:gap-2">
              {GRAPHICS_DROPDOWNS.map((item) => (
                <div key={item.label}>
                  <div className="mb-0.5 truncate text-[9.5px] text-[var(--text-muted)]">
                    {item.label}
                  </div>
                  <div className="flex items-center justify-between gap-1 rounded-[7px] border border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-2 py-1 text-[10.5px] text-[var(--text-primary)] lg:py-1.5">
                    <span className="truncate font-medium tabular-nums">{item.value}</span>
                    <ChevronDownIcon size={10} className="text-[var(--text-muted)]" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

/**
 * Unified, 95%+ layout-faithful responsive Halcyon desktop window for Hero showcase.
 * Built entirely on the site's interactive CSS custom properties so Dark and Light themes
 * render seamlessly from 360px phones through 1280px+ desktop viewports.
 */
export const HeroAppShowcase = memo(function HeroAppShowcase({
  activeView,
  onSelectView,
}: HeroAppShowcaseProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [warmedViews, setWarmedViews] = useState<Record<HeroAppViewId, boolean>>(() => ({
    overview: activeView === "overview",
    profiles: activeView === "profiles",
    routines: activeView === "routines",
    graphics: activeView === "graphics",
  }));

  useEffect(() => {
    setWarmedViews((prev) => (prev[activeView] ? prev : { ...prev, [activeView]: true }));
  }, [activeView]);

  const genshinSidebarActive = activeView === "profiles" || activeView === "graphics";

  return (
    <div className="app-slice relative z-10 flex w-full flex-col overflow-hidden rounded-[13px] bg-[var(--bg-canvas)] text-left text-[var(--text-primary)] md:rounded-[17px]">
      {/* Window Titlebar */}
      <div
        className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3"
        style={{
          backgroundImage:
            "radial-gradient(var(--dot-grid, var(--border-subtle)) 1px, transparent 1px)",
          backgroundSize: "7px 7px",
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
            className="shrink-0 text-[var(--text-muted)]"
          >
            <rect
              x="2"
              y="2.5"
              width="12"
              height="11"
              rx="2"
              stroke="currentColor"
              strokeWidth="1.25"
            />
            <path d="M5.75 2.5v11" stroke="currentColor" strokeWidth="1.25" />
          </svg>
          <HalcyonMark size={16} />
          <span className="text-[12.5px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
            Halcyon
          </span>
          <span
            aria-hidden="true"
            className="ml-1 hidden items-center gap-1.5 text-[var(--text-subtle)] sm:inline-flex"
          >
            <ArrowLeftIcon size={11} />
            <ArrowRightIcon size={11} />
          </span>
        </div>

        {/* Compact view chip on mobile / tablet (< md) */}
        <span className="inline-flex shrink-0 items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)] tabular-nums md:hidden">
          {MOBILE_STATUS_CHIP[activeView]}
        </span>

        {/* Desktop window tray & caption glyphs (md+) */}
        <div
          aria-hidden="true"
          className="hidden items-center gap-3 text-[var(--text-subtle)] md:flex"
        >
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
            <rect
              x="2"
              y="2.5"
              width="12"
              height="8.5"
              rx="1.5"
              stroke="currentColor"
              strokeWidth="1.2"
            />
            <path d="M5.5 13.5h5M8 11v2.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
          <span className="relative inline-flex">
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
              <path
                d="M8 2.5a3.5 3.5 0 0 0-3.5 3.5v2.4L3.3 10.5h9.4l-1.2-2.1V6A3.5 3.5 0 0 0 8 2.5ZM6.7 12.2a1.3 1.3 0 0 0 2.6 0"
                stroke="currentColor"
                strokeWidth="1.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="absolute -top-0.5 -right-0.5 h-1.5 w-1.5 rounded-full bg-[var(--tone-warning)]" />
          </span>
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
            <path d="M1.5 5h7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
            <path
              d="m2 2 6 6m0-6L2 8"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
          </svg>
        </div>
      </div>

      {/* Main App Body: Collapsible Left Sidebar (lg+) + Live Viewport (exact locked height for 0px shift) */}
      <div className="flex h-[430px] overflow-hidden sm:h-[490px] lg:h-[580px]">
        {/* Left Navigation Sidebar */}
        <aside
          aria-label="Halcyon sidebar navigation"
          className="hidden h-full w-[204px] shrink-0 flex-col overflow-hidden border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 lg:flex"
        >
          {/* Search + Folder row */}
          <div className="flex items-center gap-1.5 p-2.5 pb-2">
            <div className="flex min-w-0 flex-1 items-center justify-between gap-1 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-2 py-1 text-[11px] text-[var(--text-subtle)]">
              <span className="flex min-w-0 items-center gap-1.5">
                <svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <circle cx="7" cy="7" r="4.5" stroke="currentColor" strokeWidth="1.3" />
                  <path d="m10.5 10.5 3 3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                </svg>
                <span className="truncate">Search...</span>
              </span>
              <kbd className="shrink-0 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1 py-[1px] font-mono-tech text-[9px] text-[var(--text-muted)]">
                Ctrl+K
              </kbd>
            </div>
            <span
              aria-hidden="true"
              className="inline-flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-recessed)] text-[var(--text-muted)]"
            >
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
                <path
                  d="M2.2 4.5a1.3 1.3 0 0 1 1.3-1.3h2.9l1.3 1.4h4.8a1.3 1.3 0 0 1 1.3 1.3v5.6a1.3 1.3 0 0 1-1.3 1.3h-9a1.3 1.3 0 0 1-1.3-1.3v-7Z"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
          </div>

          <div className="flex-1 space-y-2 overflow-hidden px-2 py-1">
            {/* Hub section */}
            <div>
              <div className="mb-1 flex items-center justify-between px-2 text-[10px] font-medium text-[var(--text-subtle)]">
                <span>Hub</span>
                <ChevronDownIcon size={10} />
              </div>
              <div className="space-y-0.5">
                <SidebarRow
                  active={activeView === "overview"}
                  reducedMotion={reducedMotion}
                  onClick={() => onSelectView("overview")}
                  label="Overview"
                  icon={
                    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.25" />
                      <rect x="9" y="2.5" width="4.5" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.25" />
                      <rect x="2.5" y="9" width="4.5" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.25" />
                      <rect x="9" y="9" width="4.5" height="4.5" rx="1" stroke="currentColor" strokeWidth="1.25" />
                    </svg>
                  }
                />
                <SidebarRow
                  active={activeView === "routines"}
                  reducedMotion={reducedMotion}
                  onClick={() => onSelectView("routines")}
                  label="Routines"
                  icon={
                    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <circle cx="4" cy="4" r="1.8" stroke="currentColor" strokeWidth="1.25" />
                      <circle cx="12" cy="12" r="1.8" stroke="currentColor" strokeWidth="1.25" />
                      <path d="M5.8 4h2.7a2 2 0 0 1 2 2v4.2" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
                    </svg>
                  }
                />
                <SidebarRow
                  reducedMotion={reducedMotion}
                  label="History"
                  icon={
                    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <circle cx="8" cy="8" r="5.3" stroke="currentColor" strokeWidth="1.25" />
                      <path d="M8 5.2V8l2 1.3" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
                    </svg>
                  }
                />
              </div>
            </div>

            {/* Games section */}
            <div>
              <div className="mb-1 flex items-center justify-between px-2 text-[10px] font-medium text-[var(--text-subtle)]">
                <span>Games</span>
                <ChevronDownIcon size={10} />
              </div>
              <div className="space-y-0.5">
                {SIDEBAR_GAMES.map((game) => {
                  const isGenshin = game.id === "genshin";
                  const isActive = isGenshin && genshinSidebarActive;
                  return (
                    <SidebarRow
                      key={game.id}
                      active={isActive}
                      reducedMotion={reducedMotion}
                      onClick={
                        game.targetView ? () => onSelectView(game.targetView as HeroAppViewId) : undefined
                      }
                      label={game.label}
                      icon={
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{
                            backgroundColor: isActive ? game.color : "var(--text-subtle)",
                            opacity: isActive ? 1 : 0.65,
                          }}
                        />
                      }
                      trailing={
                        game.preview ? (
                          <span className="text-[9.5px] italic text-[var(--text-subtle)]">
                            Preview
                          </span>
                        ) : undefined
                      }
                    />
                  );
                })}
              </div>
            </div>
          </div>

          {/* Bottom Pinned: Updates & Settings (window chrome) */}
          <div className="mt-auto space-y-0.5 border-t border-[var(--border-subtle)] p-2">
            <SidebarRow
              reducedMotion={reducedMotion}
              label="Updates"
              icon={
                <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.25" />
                  <path
                    d="M8 5.2v4.8m0 0-1.9-1.9M8 10l1.9-1.9"
                    stroke="currentColor"
                    strokeWidth="1.25"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              }
            />
            <SidebarRow
              reducedMotion={reducedMotion}
              label="Settings"
              icon={
                <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <circle cx="8" cy="8" r="2.2" stroke="currentColor" strokeWidth="1.25" />
                  <path
                    d="M8 2.4v1.4M8 12.2v1.4M2.4 8h1.4M12.2 8h1.4M4 4l1 1M11 11l1 1M12 4l-1 1M5 11l-1 1"
                    stroke="currentColor"
                    strokeWidth="1.2"
                    strokeLinecap="round"
                  />
                </svg>
              }
            />
          </div>
        </aside>

        {/* Active View Content Stage (kept warm in-place -> 0ms DOM teardown, pure GPU crossfade) */}
        <div className="relative h-full min-w-0 flex-1 overflow-hidden bg-[var(--bg-canvas)]">
          {(["overview", "profiles", "routines", "graphics"] as const).map((viewId) => {
            if (!warmedViews[viewId]) return null;
            const isActive = activeView === viewId;
            return (
              <div
                key={viewId}
                aria-hidden={!isActive}
                inert={!isActive ? true : undefined}
                className={`absolute inset-0 h-full overflow-hidden bg-[var(--bg-canvas)] ${
                  reducedMotion
                    ? "transition-opacity duration-100"
                    : "transition-[opacity,transform] duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
                } ${
                  isActive
                    ? "z-10 translate-y-0 opacity-100"
                    : "pointer-events-none z-0 translate-y-[4px] opacity-0"
                }`}
              >
                {viewId === "overview" && <OverviewView onSelectView={onSelectView} />}
                {viewId === "profiles" && <ProfilesView onSelectView={onSelectView} />}
                {viewId === "routines" && <RoutinesView />}
                {viewId === "graphics" && <GraphicsView onSelectView={onSelectView} />}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
});
