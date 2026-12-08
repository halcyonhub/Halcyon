import { cn } from "../../lib/utils";
import {
  classifyCritStat,
  computeCharacterCv,
  cvTierColor,
  type CharacterCvSummary,
} from "../../lib/buildRating";
import type {
  EndgameModeEntry,
  HoyoCharacter,
  HoyoProfile,
  HoyoSetBonus,
} from "../../lib/tauri";
import { DotMatrixBar } from "../DotMatrixBar";
import type { SelectOption } from "../HalcyonSelect";
import { HsrElementIcon } from "./GameElementIcons";
import {
  AsciiHalftoneAccent,
  CORNER_DITHER_BR_MASK,
  DossierMetricValue,
  EndgameSquadStrip,
  ProfileDitherOverlay,
  SafeIcon,
  getDistinctSubtitle,
  getHsrCombatTypePalette,
  hashProfileDitherOffset,
  type AccentPalette,
  type EndgameSquadMember,
  type ProfileTabOption,
} from "./ProfilePrimitives";
import {
  HoyoCritCvReadout,
  HoyoGearCvHeaderSummary,
  HoyoPosterWatermark,
  HoyoProfileStudio,
  HoyoStandardRosterCard,
  LUMINOUS_GOLD,
  buildEndgameCycleItems,
  buildInvestmentOverviewCells,
  buildStandardHeaderMetrics,
  computeCritRatioInsight,
  formatStatBreakdownTitle,
  type CritRatioInsight,
  type HoyoProfileStudioAdapter,
  type HoyoStudioGearCell,
  type HoyoStudioStatItem,
} from "./HoyoProfileStudio";

const HSR_COMBAT_TYPES = ["Physical", "Fire", "Ice", "Lightning", "Wind", "Quantum", "Imaginary"] as const;
const HSR_CORE_PATHS: readonly { id: string; label: string }[] = [
  { id: "Destruction", label: "Destruction" },
  { id: "Hunt", label: "Hunt" },
  { id: "Erudition", label: "Erudition" },
  { id: "Harmony", label: "Harmony" },
  { id: "Nihility", label: "Nihility" },
  { id: "Preservation", label: "Preservation" },
  { id: "Abundance", label: "Abundance" },
  { id: "Remembrance", label: "Remembrance" },
];

/** Permanent standard-banner 5★ character IDs (excluded from Limited E1+ count). */
const HSR_STANDARD_5STAR_IDS = new Set<number>([1003, 1004, 1101, 1104, 1107, 1209, 1211]);

type HsrCrewSort = "level" | "rarity" | "eidolons" | "name";
type HsrTab = "overview" | "crew" | "universe";
const HSR_TAB_ORDER: readonly HsrTab[] = ["overview", "crew", "universe"];
const HSR_SORT_OPTIONS: SelectOption[] = [
  { value: "level", label: "Sort: Level" },
  { value: "rarity", label: "Sort: Rarity" },
  { value: "eidolons", label: "Sort: Eidolon" },
  { value: "name", label: "Sort: A–Z" },
];

const HSR_PORTRAIT_DEFAULT_FOCAL = "50% 6%";
const HSR_PORTRAIT_FOCAL_OVERRIDES: Record<number, string> = {
  1005: "57% 6%", 1006: "56% 3%", 1013: "57% 4%", 1014: "56% 6%", 1015: "56% 6%",
  1102: "42% 10%", 1111: "42% 6%", 1112: "56% 14%", 1202: "56% 4%", 1203: "43% 6%",
  1210: "44% 6%", 1211: "50% 1%", 1213: "44% 4%", 1217: "50% 2%", 1218: "46% 1%",
  1220: "46% 1%", 1222: "44% 6%", 1224: "56% 4%", 1225: "50% 1%", 1301: "44% 6%",
  1302: "45% 6%", 1303: "55% 12%", 1306: "50% 1%", 1308: "44% 6%", 1313: "45% 4%",
  1314: "50% 1%", 1401: "57% 1%", 1406: "54% 2%", 1407: "56% 10%", 1409: "50% 1%",
  1413: "45% 6%", 1502: "45% 6%", 1505: "50% 1%", 1506: "57% 4%", 1507: "44% 12%",
  1508: "50% 1%", 1509: "44% 12%", 1510: "45% 6%", 1511: "50% 1%", 8010: "46% 22%",
};

const getHsrPortraitFocal = (id: number) => HSR_PORTRAIT_FOCAL_OVERRIDES[id] ?? HSR_PORTRAIT_DEFAULT_FOCAL;
const normalizeHsrStatName = (name: string) => name.replace(/\u00a0/g, " ").trim().toLowerCase();

function normalizeHsrPathKey(path: string): string {
  const norm = path.replace(/\u00a0/g, " ").trim().toLowerCase();
  return norm === "the hunt" || norm === "hunt" ? "hunt" : norm;
}

const isTrailblazerUnit = (ch: HoyoCharacter) =>
  (ch.id >= 8000 && ch.id < 9000) || ch.name.toLowerCase().includes("trailblazer");

function getHsrSpdBreakpoint(raw: string): { label: string; tooltip: string } | null {
  const spd = Number.parseFloat(raw.replace(/,/g, "").trim());
  if (!Number.isFinite(spd) || spd < 134) return null;
  if (spd >= 160) return { label: "160+", tooltip: "160+ SPD breakpoint — 4 actions in first 2 MoC cycles" };
  if (spd >= 143) return { label: "143+", tooltip: "143+ SPD breakpoint — 5 actions in first 3 MoC cycles" };
  return { label: "134+", tooltip: "134+ SPD breakpoint — 2 actions in Cycle 0 of MoC" };
}

function getCharacterSpdInfo(ch: HoyoCharacter) {
  const spdStat = ch.stats.find((st) => {
    const n = normalizeHsrStatName(st.name);
    return n === "spd" || n === "speed";
  });
  if (!spdStat) return null;
  const value = Number.parseFloat(spdStat.total.replace(/,/g, "").trim());
  if (!Number.isFinite(value) || value <= 0) return null;
  return { value, text: spdStat.total, breakpoint: getHsrSpdBreakpoint(spdStat.total) };
}

const getHsrPieceCvColor = (cv: number) =>
  cv >= 36 ? LUMINOUS_GOLD : cv >= 26 ? "var(--tone-warning)" : cv >= 18 ? "var(--tone-success)" : "var(--text-muted)";

const getHsrPieceCvTierName = (cv: number) =>
  cv >= 36 ? "Luminous" : cv >= 26 ? "Great" : cv >= 18 ? "Solid" : "Starter";

type HsrSubstatTier = "crit" | "spd" | "useful" | "flat";

function classifyHsrSubstat(name: string, value: string): HsrSubstatTier {
  const norm = normalizeHsrStatName(name);
  if (classifyCritStat(norm) !== null) return "crit";
  if (norm === "spd" || norm === "speed") return "spd";
  const isPercent = value.includes("%") || norm.includes("%");
  if (
    norm === "break effect" || norm === "effect hit rate" ||
    norm === "effect res" || norm === "effect resistance" || norm === "elation"
  ) {
    return "useful";
  }
  const isCoreBaseStat =
    norm === "hp" || norm === "max hp" || norm === "hp%" ||
    norm === "atk" || norm === "attack" || norm === "atk%" ||
    norm === "def" || norm === "defense" || norm === "def%" ||
    norm.startsWith("flat ");
  return isCoreBaseStat ? (isPercent && !norm.startsWith("flat ") ? "useful" : "flat") : "useful";
}

interface HsrResolvedSetBonus {
  name: string;
  count: number;
  desc: string;
  isPlanar: boolean;
}

function resolveHsrSetBonuses(ch: HoyoCharacter): HsrResolvedSetBonus[] {
  const planarSetNames = new Set<string>();
  const gearSetCounts = new Map<string, number>();
  for (const piece of ch.gear) {
    const sName = piece.set_name.trim();
    if (!sName) continue;
    gearSetCounts.set(sName, (gearSetCounts.get(sName) ?? 0) + 1);
    if (piece.category === "ornament" || piece.slot >= 5) planarSetNames.add(sName.toLowerCase());
  }
  const sortFn = (a: HsrResolvedSetBonus, b: HsrResolvedSetBonus) =>
    Number(a.isPlanar) - Number(b.isPlanar) || b.count - a.count || a.name.localeCompare(b.name);

  if (ch.set_bonuses.length > 0) {
    return ch.set_bonuses
      .filter((sb: HoyoSetBonus) => sb.name.trim().length > 0 && sb.count >= 2)
      .map((sb: HoyoSetBonus) => ({
        name: sb.name.trim(),
        count: sb.count >= 4 ? 4 : 2,
        desc: sb.desc,
        isPlanar: planarSetNames.has(sb.name.trim().toLowerCase()),
      }))
      .sort(sortFn);
  }
  return Array.from(gearSetCounts.entries())
    .filter(([, count]) => count >= 2)
    .map(([name, count]) => ({
      name,
      count: count >= 4 ? 4 : 2,
      desc: "",
      isPlanar: planarSetNames.has(name.toLowerCase()),
    }))
    .sort(sortFn);
}

function buildHsrDiscordSummary(ch: HoyoCharacter, substatCv: number, crit: CritRatioInsight | null): string {
  const parts: string[] = [`${ch.name} E${ch.rank} Lv.${ch.level}`];
  if (ch.weapon) parts.push(`${ch.weapon.name} S${ch.weapon.refinement}`);
  if (crit) parts.push(`${crit.crText} CR / ${crit.cdText} CD`);
  const spd = getCharacterSpdInfo(ch);
  if (spd) parts.push(`${spd.text} SPD`);
  const resolvedSets = resolveHsrSetBonuses(ch);
  if (resolvedSets.length > 0) parts.push(resolvedSets.map((sb) => `${sb.count}pc ${sb.name}`).join(" + "));
  const combatTraces = ch.skills.filter((s) => !s.kind.toLowerCase().includes("tech") && s.level > 0);
  if (combatTraces.length > 0) parts.push(`Traces ${combatTraces.map((s) => s.level).join("/")}`);
  if (substatCv > 0) parts.push(`${substatCv.toFixed(1)} CV`);
  return parts.join(" · ");
}

function shortenHsrStat(name: string, compact = true): string {
  const trimmed = name.replace(/\u00a0/g, " ").trim();
  const norm = trimmed.toLowerCase();
  if (norm === "max hp" || norm === "hp") return "HP";
  if (norm === "atk" || norm === "attack") return "ATK";
  if (norm === "def" || norm === "defense") return "DEF";
  if (norm === "spd" || norm === "speed") return "SPD";
  if (norm === "crit rate" || norm === "critical rate") return "CRIT Rate";
  if (norm === "crit dmg" || norm === "crit damage" || norm === "critical dmg") return "CRIT DMG";
  if (norm === "energy regeneration rate" || norm === "energy regen" || norm === "energy recharge") return "ERR";
  if (norm === "effect hit rate") return "EHR";
  if (norm === "effect res" || norm === "effect resistance") return "Effect RES";
  if (norm === "break effect") return compact ? "Break" : "Break Effect";
  if (norm === "outgoing healing boost" || norm === "outgoing healing") return compact ? "Healing" : "Healing Boost";
  if (norm === "elation") return "Elation";
  const dmgBoostMatch = trimmed.match(/^(.+?)\s+DMG\s+Boost$/i);
  return dmgBoostMatch ? `${dmgBoostMatch[1]} DMG` : trimmed;
}

function getHsrStatPriority(name: string): number {
  const norm = normalizeHsrStatName(name);
  if (norm === "crit rate" || norm === "critical rate") return 0;
  if (norm === "crit dmg" || norm === "crit damage" || norm === "critical dmg") return 1;
  if (norm === "spd" || norm === "speed") return 2;
  if (norm === "atk" || norm === "attack") return 3;
  if (norm === "energy regeneration rate" || norm === "energy regen" || norm === "energy recharge") return 4;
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

function getHsrKpiHighlight(name: string, accentVar: string): { color: string } | null {
  const norm = normalizeHsrStatName(name);
  if (norm === "crit rate" || norm === "critical rate" || norm === "crit dmg" || norm === "crit damage" || norm === "critical dmg") {
    return { color: "var(--hsr-imaginary)" };
  }
  if (norm === "spd" || norm === "speed") return { color: accentVar };
  return null;
}

function shortenHsrTraceKind(kind: string): string {
  const trimmed = kind.replace(/\u00a0/g, " ").trim();
  const norm = trimmed.toLowerCase();
  if (norm.includes("memo")) return norm.includes("talent") ? "Memo T" : norm.includes("skill") ? "Memo S" : "Memo";
  if (norm.includes("elation")) return "Elation";
  if (norm.includes("basic")) return "Basic";
  if (norm.includes("ultimate") || norm === "ult") return "Ult";
  if (norm.includes("talent")) return "Talent";
  if (norm.includes("technique") || norm === "tech") return "Tech";
  if (norm.includes("skill")) return "Skill";
  return trimmed || "Trace";
}

function buildHsrGearCells(ch: HoyoCharacter, palette: AccentPalette, cv: CharacterCvSummary): HoyoStudioGearCell[] {
  return [...ch.gear]
    .sort((a, b) => a.slot - b.slot)
    .map((piece) => {
      const pieceCvVal = cv.bySlot[piece.slot]?.substatCv ?? 0;
      const isPlanar = piece.category === "ornament" || piece.slot >= 5;
      const slotLabel = piece.slot === 5 ? "Sphere" : piece.slot === 6 ? "Link Rope" : piece.slot_name;
      const mainStatShort = piece.main_stat ? shortenHsrStat(piece.main_stat.name, true) : null;
      return {
        key: `${piece.slot}-${piece.name}`,
        slotNumber: piece.slot,
        iconUrl: piece.icon_url,
        iconAlt: piece.slot_name,
        title: slotLabel,
        titleTooltip: piece.set_name ? `${piece.name || piece.slot_name} · ${piece.set_name}` : piece.name || piece.slot_name,
        tag: isPlanar
          ? { label: "Planar", className: "shrink-0 text-[9.5px] font-semibold leading-none text-[var(--hsr-imaginary)]/80" }
          : null,
        mainStat:
          piece.main_stat && mainStatShort
            ? {
                label: mainStatShort,
                value: piece.main_stat.value,
                valueColor: isPlanar ? "var(--hsr-imaginary)" : palette.cssVar,
                title: `${piece.main_stat.name} ${piece.main_stat.value}`,
              }
            : null,
        levelText: `+${piece.level}`,
        qualityLabel: pieceCvVal > 0 ? `${pieceCvVal.toFixed(1)} CV` : null,
        qualityColor: getHsrPieceCvColor(pieceCvVal),
        qualityTooltip: `${pieceCvVal.toFixed(1)} CV · ${getHsrPieceCvTierName(pieceCvVal)} tier (2×CR + CD)`,
        cellStyle: isPlanar ? { backgroundColor: "color-mix(in srgb, var(--hsr-imaginary) 3%, transparent)" } : undefined,
        substats: piece.sub_stats.map((sub, si) => {
          const tier = classifyHsrSubstat(sub.name, sub.value);
          const upgradeCount = sub.rolls && sub.rolls > 1 ? sub.rolls - 1 : 0;
          const isHighCritRoll = tier === "crit" && upgradeCount >= 2;
          return {
            key: `${sub.name}-${si}`,
            label: shortenHsrStat(sub.name, true),
            value: sub.value,
            title:
              sub.rolls && sub.rolls > 1
                ? `${sub.name} ${sub.value} (${sub.rolls} rolls · +${upgradeCount} upgrades)`
                : `${sub.name} ${sub.value}`,
            labelClassName:
              tier === "crit" || tier === "spd"
                ? "font-medium text-[var(--text-primary)]"
                : tier === "useful"
                ? "text-[var(--text-secondary)]"
                : "text-[var(--text-subtle)]",
            valueClassName:
              tier === "crit"
                ? "font-semibold"
                : tier === "spd"
                ? "font-semibold text-[var(--tone-success)]"
                : tier === "useful"
                ? "font-medium text-[var(--text-primary)]"
                : "text-[var(--text-subtle)]",
            valueColor: tier === "crit" ? (isHighCritRoll ? LUMINOUS_GOLD : "var(--hsr-imaginary)") : undefined,
            upgradeCount: tier !== "flat" ? upgradeCount : 0,
            upgradeClassName:
              tier === "crit"
                ? "font-medium text-[var(--hsr-imaginary)]/75"
                : tier === "spd"
                ? "font-medium text-[var(--tone-success)]/75"
                : "font-medium text-[var(--text-muted)]/75",
          };
        }),
      };
    });
}

/* ===========================
   HSR ENDGAME DRAWER & UNIVERSE TAB
=========================== */

function renderHsrEndgameDrawerContent(activeCycle: HoyoProfile["endgame"][number]) {
  return (
    <div className="divide-y divide-[var(--border-hairline)] bg-[var(--bg-recessed)]">
      {activeCycle.stages.map((st, idx) => (
        <div key={`${st.name}-${idx}`} className="p-4 space-y-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-[12px]">
            <div className="flex items-baseline gap-2 min-w-0">
              <span className="font-medium text-[var(--text-primary)]">{st.name}</span>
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
              <span className="tabular-nums-ui font-semibold text-[var(--hsr-imaginary)]">{st.rating}</span>
            </div>
          </div>

          {st.sides.every((s) => s.avatars.length === 0) ? (
            <div className="border-t border-[var(--border-subtle)] pt-2.5 text-[11.5px] text-[var(--text-muted)]">
              Quick cleared — no combat log recorded
            </div>
          ) : (
            <div
              className={cn(
                "grid divide-y md:divide-y-0 border-t border-[var(--border-subtle)] pt-2.5",
                st.sides.length >= 2 ? "grid-cols-1 md:grid-cols-2 md:divide-x divide-[var(--border-subtle)]" : "grid-cols-1"
              )}
            >
              {st.sides.map((side, si) => (
                <div
                  key={`${side.label}-${si}`}
                  className={cn("space-y-2 py-2 md:py-0", st.sides.length >= 2 && (si === 0 ? "md:pr-3" : "md:pl-3"))}
                >
                  <div className="flex items-center justify-between text-[10.5px] text-[var(--text-muted)]">
                    <span>{side.label}</span>
                    {side.score !== null && (
                      <span className="tabular-nums-ui text-[var(--text-secondary)]">{side.score.toLocaleString()}</span>
                    )}
                  </div>
                  <EndgameSquadStrip
                    columns={4}
                    members={side.avatars.map(
                      (av): EndgameSquadMember => ({
                        id: av.id,
                        name: av.name || `Lv. ${av.level}`,
                        iconUrl: av.icon_url,
                        badge: av.rank != null ? `E${av.rank}` : av.level > 0 ? `Lv.${av.level}` : null,
                        accentColor: av.element ? getHsrCombatTypePalette(av.element).bright : undefined,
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
  );
}

function HsrUniverseTab({ profile, showDitherTextures }: { profile: HoyoProfile; showDitherTextures: boolean }) {
  const rogue = profile.rogue;
  if (!rogue) return null;
  const duWeeklyPct =
    rogue.du_weekly_score_max > 0
      ? Math.min(100, Math.round((rogue.du_weekly_score / rogue.du_weekly_score_max) * 100))
      : 0;

  return (
    <section
      className={cn(
        "surface-card relative rounded-2xl overflow-hidden border-white/[0.06] grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.06]",
        showDitherTextures && "surface-dot-grid"
      )}
    >
      {/* Divergent Universe */}
      <div className="relative z-10 lg:col-span-7 p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[13px] font-medium text-[var(--text-primary)]">Divergent Universe</span>
            {rogue.du_title && (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)] truncate">
                {rogue.du_title_icon && (
                  <SafeIcon src={rogue.du_title_icon} alt="" surface="dark-glyph" className="h-4 w-4 shrink-0 rounded" />
                )}
                <span className="truncate">{rogue.du_title}</span>
              </span>
            )}
          </div>
          <span className="tabular-nums-ui shrink-0 text-[12px] font-semibold text-[var(--hsr-lightning)]">
            Synchronicity <DossierMetricValue value={`Lv. ${rogue.du_season_level}`} />
          </span>
        </div>

        {rogue.du_weekly_score_max > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between text-[11.5px]">
              <span className="text-[var(--text-muted)]">Weekly points</span>
              <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                <DossierMetricValue value={`${rogue.du_weekly_score} / ${rogue.du_weekly_score_max}`} />
              </span>
            </div>
            <DotMatrixBar
              percent={duWeeklyPct}
              color={duWeeklyPct >= 100 ? "var(--tone-success)" : "var(--hsr-lightning)"}
              size="xs"
              ariaLabel="Divergent Universe weekly points"
            />
          </div>
        )}

        <div className="tabular-nums-ui flex flex-wrap gap-x-5 gap-y-1 text-[11.5px] text-[var(--text-muted)]">
          <span>
            Inspiration Circuit{" "}
            <strong className="font-medium text-[var(--text-primary)]">
              <DossierMetricValue value={rogue.du_skill_tree} />
            </strong>
          </span>
          {rogue.du_tasks_total > 0 && (
            <span>
              Stable Computing Array{" "}
              <strong className="font-medium text-[var(--text-primary)]">
                <DossierMetricValue value={`${rogue.du_tasks_finished}/${rogue.du_tasks_total}`} />
              </strong>
            </span>
          )}
        </div>
      </div>

      {/* Simulated Universe */}
      <div className="relative z-10 lg:col-span-5 p-4 space-y-2.5 overflow-hidden">
        <ProfileDitherOverlay
          className="right-0 bottom-0 h-24 w-44 max-w-[65%] opacity-[0.26]"
          style={{
            maskImage: CORNER_DITHER_BR_MASK,
            WebkitMaskImage: CORNER_DITHER_BR_MASK,
            backgroundPosition: hashProfileDitherOffset(`su:${profile.player.uid || "hsr"}`),
          }}
        />
        <div className="relative z-10 flex items-center justify-between gap-2">
          <span className="text-[13px] font-medium text-[var(--text-primary)]">Simulated Universe</span>
          <AsciiHalftoneAccent variant="rail" className="opacity-85" />
        </div>
        <div className="grid grid-cols-2 gap-x-5 gap-y-1.5 text-[11.5px]">
          {[
            { label: "Blessings", val: rogue.su_blessings },
            { label: "Curios", val: rogue.su_curios },
            { label: "Ability tree", val: rogue.su_ability_tree },
            { label: "Clears", val: rogue.su_clears },
          ].map((row) => (
            <div key={row.label} className="flex items-baseline justify-between gap-2 py-1">
              <span className="text-[var(--text-muted)]">{row.label}</span>
              <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                <DossierMetricValue value={row.val} />
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ===========================
   STAR RAIL ADAPTER & EXPORT
=========================== */

const getHsrEndgameAccent = (id: string) =>
  id === "pure_fiction"
    ? "var(--hsr-ice)"
    : id === "apocalyptic_shadow"
    ? "var(--hsr-imaginary)"
    : id === "anomaly_arbitration"
    ? "var(--hsr-fire)"
    : "var(--hsr-lightning)";

const STAR_RAIL_ADAPTER: HoyoProfileStudioAdapter<HsrTab, HsrCrewSort> = {
  gameKey: "hsr",
  accentColor: "var(--hsr-lightning)",
  headerDitherPrefix: "hdr",
  studioDitherPrefix: "studio",
  spotlightDitherPrefix: "spot",
  endgameDitherPrefix: "eg",
  uidCopyLabel: "HSR UID",
  enkaUrl: (uid) => `https://enka.network/hsr/${uid}/`,
  levelBadge: (p) => `TL ${p.level}`,
  secondaryLevelBadge: (p) => (p.world_level !== null ? `EQ ${p.world_level}` : null),
  getHeaderMetrics: (profile) => buildStandardHeaderMetrics(profile, 4),

  tabOrder: HSR_TAB_ORDER,
  overviewTabId: "overview",
  rosterTabId: "crew",
  extraTabId: "universe",
  getTabOptions: (profile) => {
    const opts: ProfileTabOption<HsrTab>[] = [{ id: "overview", label: "Summary" }];
    if (profile.roster.length > 0) opts.push({ id: "crew", label: "Characters", count: profile.roster.length });
    if (profile.rogue) opts.push({ id: "universe", label: "Universe" });
    return opts;
  },
  renderExtraTab: ({ profile, showDitherTextures }) => (
    <HsrUniverseTab profile={profile} showDitherTextures={showDitherTextures} />
  ),

  getPalette: (ch) => getHsrCombatTypePalette(ch.element),
  getElementLabel: (ch) => ch.element,
  renderElementIcon: (ch, className, style) => (
    <HsrElementIcon element={ch.element} className={className} style={style} />
  ),
  getPortraitFocal: getHsrPortraitFocal,
  rankPrefix: "E",
  rankPipShape: "ring",
  rankSectionTitle: "Eidolons",
  weaponRefinementPrefix: "S",
  showWeaponRarity: true,
  weaponLevelColor: "var(--hsr-imaginary)",
  weaponIconClassName: "h-11 w-9 shrink-0 rounded-md bg-white/[0.03] p-0.5",
  spotlightWeaponIconClassName: "h-9 w-7 shrink-0 rounded bg-white/[0.03] p-0.5",
  studioBandBSplit: "7-5",

  getShowcaseChars: (_allCharacters, profile) => {
    const source =
      profile.showcase.length > 0
        ? profile.showcase
        : [...profile.roster]
            .sort((a, b) => b.level - a.level || b.rarity - a.rarity || b.rank - a.rank || b.gear.length - a.gear.length)
            .slice(0, 4);
    const sups = source.filter((c) => c.is_support);
    const supportUnits = (sups.length > 0 ? sups : source).slice(0, 3);
    const supportIds = new Set(supportUnits.map((c) => c.id));
    return [...supportUnits, ...source.filter((c) => !supportIds.has(c.id)).slice(0, 5)];
  },
  getRosterPool: (_allCharacters, profile) => profile.roster,

  spotlightAriaLabel: "Live character showcase spotlight",
  spotlightEmptyLabel: "No showcase characters available for this account.",
  spotlightMinHeightClass: "min-h-[300px]",
  selectorAriaLabel: "Showcase characters",
  getSpotlightHeaderBadge: (ch) =>
    ch.is_support ? <span className="shrink-0 text-[10.5px] font-medium text-[var(--text-subtle)]">Support</span> : null,
  getStudioPosterWatermark: (ch, palette) => (
    <HoyoPosterWatermark
      icon={<HsrElementIcon element={ch.element} className="h-3.5 w-3.5 shrink-0" style={{ color: palette.bright }} />}
      label={ch.role || ch.element || palette.label}
      rarity={ch.rarity}
      starColorClass="text-[var(--hsr-imaginary)]/80"
    />
  ),
  studioLayout: "side-by-side",

  buildCharacterViewModel: (ch, palette: AccentPalette) => {
    const cv = computeCharacterCv(ch, "StarRail");
    const crit = computeCritRatioInsight(ch.stats);
    const resolvedSets = resolveHsrSetBonuses(ch);
    const sortedStats = [...ch.stats].sort((a, b) => getHsrStatPriority(a.name) - getHsrStatPriority(b.name));

    const mapStat = (st: HoyoCharacter["stats"][number], isPrimary: boolean): HoyoStudioStatItem => {
      const normName = normalizeHsrStatName(st.name);
      const spdBp = normName === "spd" || normName === "speed" ? getHsrSpdBreakpoint(st.total) : null;
      const baseTitle = formatStatBreakdownTitle(st);
      const hl = isPrimary ? getHsrKpiHighlight(st.name, palette.cssVar) : null;
      return {
        key: st.name,
        label: shortenHsrStat(st.name, false),
        value: st.total,
        title: spdBp ? `${baseTitle} · ${spdBp.tooltip}` : baseTitle,
        valueColor: hl?.color,
        badge: spdBp,
      };
    };

    const combatTraces = ch.skills.filter((s) => !s.kind.toLowerCase().includes("tech"));
    const spotlightTraces = combatTraces.length > 0 ? combatTraces : ch.skills;
    const cvColor = cvTierColor(cv.tier);

    return {
      primaryStats: sortedStats.slice(0, 4).map((st) => mapStat(st, true)),
      secondaryStats: sortedStats.slice(4).map((st) => mapStat(st, false)),
      spotlightInsight: <HoyoCritCvReadout crit={crit} cvValue={cv.totalSubstatCv} cvColor={cvColor} />,
      studioInsight: (
        <HoyoCritCvReadout crit={crit} showCue cvValue={cv.totalSubstatCv} cvColor={cvColor} className="inline-flex items-center" />
      ),
      setBonuses: resolvedSets.map((sb) => ({
        key: `${sb.isPlanar ? "planar" : "relic"}-${sb.name}`,
        count: sb.count,
        name: sb.name,
        desc: sb.desc || undefined,
        countColor: sb.isPlanar ? "var(--hsr-imaginary)" : palette.cssVar,
      })),
      buildSummary: buildHsrDiscordSummary(ch, cv.totalSubstatCv, crit),
      hasSpotlightSkills: spotlightTraces.length > 0,
      renderSpotlightSkills: () => (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11.5px]">
          <span className="text-[var(--text-subtle)]">Traces</span>
          <span className="tabular-nums-ui inline-flex flex-wrap items-baseline gap-1">
            {spotlightTraces.map((sk, idx) => (
              <span
                key={`${sk.kind}-${sk.name}-${idx}`}
                title={`${sk.kind}${sk.name && sk.name !== sk.kind ? ` · ${sk.name}` : ""} (${sk.display_level})`}
                className="inline-flex items-baseline gap-1"
              >
                {idx > 0 && <span aria-hidden="true" className="text-[var(--text-subtle)]/55">/</span>}
                <span className={cn("font-semibold", sk.level >= 10 ? "text-[var(--hsr-imaginary)]" : "text-[var(--text-primary)]")}>
                  {sk.level > 0 ? sk.level : sk.display_level}
                </span>
              </span>
            ))}
          </span>
        </div>
      ),
      hasStudioSkills: ch.skills.length > 0,
      renderStudioSkills: () => (
        <>
          <div className="text-[10.5px] font-medium text-[var(--text-subtle)]">Traces</div>
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[11.5px]">
            {ch.skills.map((sk, idx) => (
              <span
                key={`${sk.kind}-${sk.name}-${idx}`}
                title={`${sk.kind}${sk.name && sk.name !== sk.kind ? ` · ${sk.name}` : ""} (${sk.display_level})`}
                className="inline-flex items-baseline gap-1 whitespace-nowrap"
              >
                <span className="text-[var(--text-subtle)]">{shortenHsrTraceKind(sk.kind)}</span>
                <span
                  className={cn(
                    "font-display tabular-nums-ui text-[14px] font-semibold leading-none",
                    sk.level >= 10 ? "text-[var(--hsr-imaginary)]" : "text-[var(--text-primary)]"
                  )}
                >
                  {sk.level > 0 ? sk.level : sk.display_level}
                </span>
              </span>
            ))}
          </div>
        </>
      ),
      gearHeaderTitle: "Relics & Planar Ornaments",
      gearMaxSlots: 6,
      gearTotalSummary: (
        <HoyoGearCvHeaderSummary
          cv={cv}
          cvColor={cvColor}
          tooltipPrefix="Relic substat Crit Value"
          mainStatSourceLabel="body main stat"
        />
      ),
      gearGridColumns: 2,
      gearCells: buildHsrGearCells(ch, palette, cv),
      emptyGearMessage: "No relics equipped on this character.",
    };
  },

  getSelectorMeta: (ch) => {
    const cv = computeCharacterCv(ch, "StarRail");
    return {
      title: `${ch.name} · Lv. ${ch.level} · E${ch.rank}${cv.totalSubstatCv > 0 ? ` · ${cv.totalSubstatCv.toFixed(1)} CV` : ""}`,
      displayName: ch.short_name || ch.name,
      rightTag: ch.is_support ? <span className="shrink-0 text-[9.5px] font-medium text-[var(--text-subtle)]">Support</span> : null,
      metricText: cv.totalSubstatCv > 0 ? `${Math.round(cv.totalSubstatCv)} CV` : `Lv. ${ch.level}`,
      metricColor: cv.totalSubstatCv > 0 ? cvTierColor(cv.tier) : "var(--text-subtle)",
    };
  },

  mapEndgameItems: (sourceCycles, cyclePeriod, fallbackModes) =>
    buildEndgameCycleItems(sourceCycles, cyclePeriod, fallbackModes, {
      defaultAccent: "var(--hsr-lightning)",
      fallbackSubtitle: "Current cycle",
      getAccent: getHsrEndgameAccent,
      getSecondaryMetric: (c) => (c.total_battles && c.total_battles > 0 ? `${c.total_battles} battles` : undefined),
      hasDetails: (c) => c.stages.length > 0,
      getDetailsLabel: (c) =>
        c.stages.length > 0 ? `${c.stages.length} floor clear${c.stages.length === 1 ? "" : "s"}` : undefined,
    }),
  getEndgameDrawerTitle: (c) => `${c.name} — ${c.progress_label}`,
  getEndgameDrawerAccent: (c) => (c.cleared ? "var(--tone-success)" : getHsrEndgameAccent(c.id)),
  renderEndgameDrawerContent: renderHsrEndgameDrawerContent,

  getInvestmentSection: ({ profile, allCharacters, showcaseChars, onOpenExtraTab }) => {
    const rogue = profile.rogue;
    if (allCharacters.length === 0 && !rogue) return null;

    const cells = buildInvestmentOverviewCells({
      allCharacters,
      showcaseChars,
      game: "StarRail",
      rankPrefix: "E",
      topTierLabel: "5★ Crew",
      topTierColor: "var(--hsr-imaginary)",
      isTopTier: (c) => c.rarity >= 5,
      maxLevelLabel: "Lv. 80 Maxed",
      maxLevelThreshold: 80,
      rankCellLabel: "E1+ Limited · E6",
      isLimitedRanked: (c) => c.rank >= 1 && !isTrailblazerUnit(c) && !HSR_STANDARD_5STAR_IDS.has(c.id),
      rankTooltipPrefix: "E1+ Limited 5★",
      rankEmptyTooltip: "Limited 5★ units with Eidolons unlocked / total E6 units",
      getAvgCvColor: (avg) =>
        avg >= 180 ? LUMINOUS_GOLD : avg >= 145 ? "var(--tone-warning)" : avg >= 105 ? "var(--tone-success)" : "var(--text-primary)",
    });

    const secondaryLink = rogue
      ? {
          label: rogue.du_season_level > 0 ? "Divergent Universe" : "Simulated Universe",
          compactLabel: rogue.du_season_level > 0 ? "Divergent Univ." : "Simulated Univ.",
          value: rogue.du_season_level > 0 ? `Synch. Lv. ${rogue.du_season_level}` : `${rogue.su_clears} clears`,
          compactValue: rogue.du_season_level > 0 ? `Synch. ${rogue.du_season_level}` : `${rogue.su_clears} clears`,
          valueColor: "var(--hsr-lightning)",
          onClick: onOpenExtraTab,
        }
      : null;

    return { ditherKey: `inv:${profile.player.uid || "hsr"}`, cells, secondaryLink };
  },

  rosterItemLabel: "characters",
  rosterSearchPlaceholder: "Search by name, path, or type…",
  backToRosterLabel: "Back to Characters",
  defaultRosterSort: "level",
  getRosterSortOptions: () => HSR_SORT_OPTIONS,
  rosterFilterDimensions: [
    {
      id: "combat-type",
      label: "Type",
      getOptions: () =>
        HSR_COMBAT_TYPES.map((ct) => {
          const pal = getHsrCombatTypePalette(ct);
          return {
            id: ct,
            label: ct,
            accent: pal.cssVar,
            icon: <HsrElementIcon element={ct} className="h-3 w-3 shrink-0" style={{ color: pal.cssVar }} />,
          };
        }),
    },
    {
      id: "path",
      label: "Path",
      getOptions: (pool) => {
        const hasElation = pool.some((c) => normalizeHsrPathKey(c.role) === "elation");
        const paths = hasElation ? [...HSR_CORE_PATHS, { id: "Elation", label: "Elation" }] : HSR_CORE_PATHS;
        return paths.map((p) => ({ id: p.id, label: p.label }));
      },
    },
    {
      id: "rarity",
      label: "Rarity",
      getOptions: () => [
        { id: "5", label: "5★", accent: "var(--hsr-imaginary)" },
        { id: "4", label: "4★", accent: "var(--hsr-lightning)" },
      ],
    },
  ],
  matchesRosterFilter: (c, selected, q) => {
    const types = selected["combat-type"] ?? [];
    if (types.length > 0) {
      const typeLabel = getHsrCombatTypePalette(c.element).label.toLowerCase();
      const lowerEl = c.element.toLowerCase();
      if (!types.some((t) => { const tl = t.toLowerCase(); return tl === typeLabel || tl === lowerEl; })) return false;
    }
    const paths = selected.path ?? [];
    if (paths.length > 0 && !paths.some((p) => normalizeHsrPathKey(p) === normalizeHsrPathKey(c.role))) return false;
    const rarities = selected.rarity ?? [];
    if (rarities.length > 0 && !rarities.includes(String(c.rarity))) return false;
    if (
      q &&
      !c.name.toLowerCase().includes(q) &&
      !c.element.toLowerCase().includes(q) &&
      !c.role.toLowerCase().includes(q) &&
      !(c.weapon?.name.toLowerCase().includes(q) ?? false)
    ) {
      return false;
    }
    return true;
  },
  sortRoster: (list, sort) => {
    if (sort === "rarity") {
      return [...list].sort((a, b) => b.rarity - a.rarity || b.level - a.level || b.rank - a.rank || a.name.localeCompare(b.name));
    }
    if (sort === "eidolons") {
      return [...list].sort((a, b) => b.rank - a.rank || b.rarity - a.rarity || b.level - a.level || a.name.localeCompare(b.name));
    }
    if (sort === "name") return [...list].sort((a, b) => a.name.localeCompare(b.name));
    return [...list].sort(
      (a, b) =>
        b.level - a.level ||
        b.rarity - a.rarity ||
        b.rank - a.rank ||
        b.gear.length - a.gear.length ||
        Number(Boolean(b.weapon)) - Number(Boolean(a.weapon)) ||
        a.name.localeCompare(b.name)
    );
  },
  renderRosterCard: (ch, pal, openStudio) => {
    const cv = ch.gear.length > 0 ? computeCharacterCv(ch, "StarRail") : null;
    const spd = ch.stats.length > 0 ? getCharacterSpdInfo(ch) : null;
    return (
      <HoyoStandardRosterCard
        key={ch.id}
        char={ch}
        palette={pal}
        focalPosition={getHsrPortraitFocal(ch.id)}
        rankPrefix="E"
        badgeBgClass="bg-[#131215]/88"
        radialAlpha={18}
        title={ch.weapon ? `${ch.name} · ${ch.weapon.name} S${ch.weapon.refinement}` : ch.name}
        elementIcon={<HsrElementIcon element={ch.element} className="h-3.5 w-3.5" style={{ color: pal.bright }} />}
        bottomOverlay={
          (cv && cv.totalSubstatCv > 0) || spd?.breakpoint ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-baseline justify-end gap-1.5 bg-gradient-to-t from-[#131215]/90 via-[#131215]/45 to-transparent px-2 pt-5 pb-1.5 text-[10px] font-semibold tabular-nums-ui leading-none">
              {spd?.breakpoint && <span className="text-[var(--tone-success)]">{spd.breakpoint.label}</span>}
              {cv && cv.totalSubstatCv > 0 && <span style={{ color: cvTierColor(cv.tier) }}>{Math.round(cv.totalSubstatCv)} CV</span>}
            </div>
          ) : null
        }
        footer={
          <>
            <div className="line-clamp-1 text-[12px] font-medium leading-[1.2] text-[var(--text-primary)]" title={ch.name}>
              {ch.name}
            </div>
            <div className="flex items-center justify-between gap-1.5 text-[10.5px]">
              <span className="truncate text-[var(--text-muted)]">{ch.role}</span>
              <span className="tabular-nums-ui shrink-0 text-[var(--text-secondary)]">Lv. {ch.level}</span>
            </div>
          </>
        }
        onClick={openStudio}
      />
    );
  },
};

export function StarRailProfileView({
  profile,
  fallbackModes,
}: {
  profile: HoyoProfile;
  fallbackModes: EndgameModeEntry[];
}) {
  return <HoyoProfileStudio profile={profile} fallbackModes={fallbackModes} adapter={STAR_RAIL_ADAPTER} />;
}
