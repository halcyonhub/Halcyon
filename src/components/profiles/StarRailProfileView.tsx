import { useMemo, useState } from "react";
import { ExternalLink, Search } from "lucide-react";
import { cn } from "../../lib/utils";
import {
  classifyCritStat,
  computeCharacterCv,
  cvTierColor,
  cvTierLabel,
} from "../../lib/buildRating";
import type { EndgameModeEntry, HoyoCharacter, HoyoProfile } from "../../lib/tauri";
import { SegmentedControl } from "../SegmentedControl";
import {
  DossierHeaderShell,
  EndgameClearDrawer,
  EndgameCycleGrid,
  HoyoMonthlyLedgerCard,
  InspectorDrawer,
  PortraitFrame,
  ProfileTabPanel,
  ProgressionPips,
  SafeIcon,
  getHsrCombatTypePalette,
  openProfileExternal,
  useTabDirection,
  type EndgameCycleItem,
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

type HsrTab = "overview" | "crew" | "universe";
const HSR_TAB_ORDER: readonly HsrTab[] = ["overview", "crew", "universe"];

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
  const [rosterSearch, setRosterSearch] = useState("");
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
    return profile.roster.filter((c) => {
      if (
        pathFilter !== "All" &&
        c.role.toLowerCase() !== pathFilter.toLowerCase()
      ) {
        return false;
      }
      if (q && !c.name.toLowerCase().includes(q) && !c.element.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [profile.roster, pathFilter, rosterSearch]);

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

  const renderCharacterInspector = () => (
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
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
          {/* Left (5): Light Cone + Traces + Combat Stats */}
          <div className="lg:col-span-5 p-4 space-y-4">
            {selectedChar.weapon && (
              <div className="space-y-1.5">
                <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                  Light Cone
                </div>
                <div className="flex items-center gap-3 rounded-lg bg-[var(--bg-recessed)] p-2.5">
                  <SafeIcon
                    src={selectedChar.weapon.icon_url}
                    alt={selectedChar.weapon.name}
                    fit="contain"
                    className="h-12 w-10 shrink-0 rounded-md bg-[var(--bg-icon-well)] p-0.5"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                      {selectedChar.weapon.name}
                    </div>
                    <div className="tabular-nums-ui mt-0.5 text-[11px] text-[var(--hsr-imaginary)]">
                      Lv. {selectedChar.weapon.level} · Superimposition{" "}
                      {selectedChar.weapon.refinement}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {selectedChar.skills.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                  Traces
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-1.5">
                  {selectedChar.skills.map((sk) => (
                    <div
                      key={`${sk.kind}-${sk.name}`}
                      className="rounded-lg bg-[var(--bg-recessed)] px-2.5 py-1.5"
                    >
                      <div className="text-[10px] text-[var(--text-muted)] truncate">
                        {sk.kind}
                      </div>
                      <div className="tabular-nums-ui text-[12.5px] font-semibold text-[var(--text-primary)]">
                        {sk.display_level}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {selectedChar.stats.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                  Combat stats
                </div>
                <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
                  {selectedChar.stats.map((st) => (
                    <div
                      key={st.name}
                      className="flex items-center justify-between gap-2 py-1.5 text-[11.5px]"
                    >
                      <span className="text-[var(--text-muted)] truncate">
                        {st.name}
                      </span>
                      <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                        {st.total}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right (7): 4pc Cavern Relics + 2pc Planar Ornaments + CV + Eidolons */}
          <div className="lg:col-span-7 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                  Relics &amp; Planar Ornaments
                </span>
                <span className="tabular-nums-ui text-[10.5px] text-[var(--text-muted)]">
                  {selectedChar.gear.length}/6
                </span>
              </div>
              {(selectedCv.totalSubstatCv > 0 || selectedCv.totalMainStatCv > 0) && (
                <span
                  className="tabular-nums-ui text-[11.5px] font-semibold"
                  style={{ color: cvTierColor(selectedCv.tier) }}
                  title={`Relic substat Crit Value (2×CR + CD)${
                    selectedCv.totalMainStatCv > 0
                      ? ` · +${selectedCv.totalMainStatCv} from body main stat`
                      : ""
                  }`}
                >
                  {selectedCv.totalSubstatCv.toFixed(1)} CV
                  {cvTierLabel(selectedCv.tier) && (
                    <span className="ml-1 font-normal text-[10.5px] text-[var(--text-muted)]">
                      · {cvTierLabel(selectedCv.tier)}
                    </span>
                  )}
                  {selectedCv.totalMainStatCv > 0 && (
                    <span className="ml-1 text-[10px] font-normal text-[var(--text-muted)]">
                      (+{selectedCv.totalMainStatCv.toFixed(0)} main)
                    </span>
                  )}
                </span>
              )}
            </div>

            {selectedChar.gear.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {selectedChar.gear.map((piece) => {
                  const pCv = selectedCv.bySlot[piece.slot];
                  return (
                    <div
                      key={`${piece.slot}-${piece.name}`}
                      className="rounded-lg bg-[var(--bg-recessed)] p-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <SafeIcon
                            src={piece.icon_url}
                            alt={piece.slot_name}
                            className="h-7 w-7 shrink-0 rounded bg-[var(--bg-icon-well)] p-0.5"
                          />
                          <div className="min-w-0">
                            <div className="text-[11px] font-medium text-[var(--text-primary)] truncate">
                              {piece.slot_name}
                            </div>
                            {piece.main_stat && (
                              <div className="tabular-nums-ui text-[10.5px] text-[var(--hsr-lightning)] truncate">
                                {piece.main_stat.name} {piece.main_stat.value}
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {pCv && pCv.substatCv > 0 && (
                            <span
                              className="tabular-nums-ui text-[10px] font-semibold"
                              style={{ color: cvTierColor(pCv.tier) }}
                              title="Piece substat Crit Value (2×CR + CD)"
                            >
                              {pCv.substatCv.toFixed(1)} CV
                            </span>
                          )}
                          <span className="tabular-nums-ui text-[10.5px] text-[var(--text-muted)]">
                            +{piece.level}
                          </span>
                        </div>
                      </div>
                      {piece.sub_stats.length > 0 && (
                        <div className="grid grid-cols-2 gap-x-2.5 gap-y-0.5 pt-1.5 border-t border-[var(--border-subtle)] text-[10.5px] text-[var(--text-muted)]">
                          {piece.sub_stats.map((sub, si) => {
                            const isCrit = classifyCritStat(sub.name) !== null;
                            return (
                              <div
                                key={`${sub.name}-${si}`}
                                className="flex items-baseline justify-between gap-1 min-w-0"
                              >
                                <span
                                  className={cn(
                                    "truncate",
                                    isCrit ? "text-[var(--text-secondary)]" : ""
                                  )}
                                >
                                  {sub.name}
                                </span>
                                <span
                                  className={cn(
                                    "tabular-nums-ui shrink-0",
                                    isCrit
                                      ? "font-medium text-[var(--text-primary)]"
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

            {selectedChar.ranks.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                  Eidolons ({selectedChar.rank}/6)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {selectedChar.ranks.map((rn) => (
                    <div
                      key={rn.pos}
                      className={cn(
                        "rounded-md px-2.5 py-1.5 text-[11px] truncate",
                        rn.unlocked
                          ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                          : "bg-[var(--bg-recessed)] text-[var(--text-muted)] opacity-60"
                      )}
                      title={rn.name}
                    >
                      <span
                        className="tabular-nums-ui mr-1.5 font-semibold"
                        style={{
                          color: rn.unlocked ? selectedPalette.cssVar : undefined,
                        }}
                      >
                        E{rn.pos}
                      </span>
                      <span>{rn.name}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </InspectorDrawer>
  );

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
                  accentColor="var(--hsr-lightning)"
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
                              {st.rounds_or_time && (
                                <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                                  {st.rounds_or_time}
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
                                  "space-y-1.5 py-2 md:py-0",
                                  si === 0 ? "md:pr-3" : "md:pl-3"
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
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                                  {side.avatars.map((av) => (
                                    <span
                                      key={`${av.id}-${av.name}`}
                                      className="flex min-w-0 items-center gap-1.5 py-0.5 text-[11px] text-[var(--text-secondary)]"
                                    >
                                      {av.icon_url && (
                                        <SafeIcon
                                          src={av.icon_url}
                                          alt=""
                                          fit="cover"
                                          className="h-5 w-5 shrink-0 rounded-[4px] bg-[var(--bg-icon-well)] object-top"
                                        />
                                      )}
                                      <span className="truncate">
                                        {av.name || `Lv. ${av.level}`}
                                      </span>
                                    </span>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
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

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                  {supportUnits.map((ch) => {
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
                        style={
                          isSelected
                            ? { boxShadow: `inset 0 0 0 1.5px ${pal.cssVar}` }
                            : undefined
                        }
                        className="surface-card btn-press group relative overflow-hidden rounded-xl text-left transition-[border-color,background-color,box-shadow] duration-150 hover:border-[var(--border-strong)]"
                      >
                        <div className="relative flex items-stretch min-h-[118px]">
                          <div className="relative z-10 flex flex-1 flex-col justify-between p-3.5 max-w-[66%]">
                            <div className="flex items-center gap-1.5 text-[10.5px]">
                              <span
                                aria-hidden="true"
                                className="h-1.5 w-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: pal.cssVar }}
                              />
                              <span className="text-[var(--text-secondary)] truncate">
                                {ch.role}
                              </span>
                              <span className="tabular-nums-ui shrink-0 text-[var(--text-muted)]">
                                Lv. {ch.level}
                              </span>
                            </div>
                            <div className="mt-2">
                              <div className="font-display text-[17px] font-semibold leading-tight text-[var(--text-primary)] truncate">
                                {ch.name}
                              </div>
                              <div className="mt-1.5">
                                <ProgressionPips
                                  count={ch.rank}
                                  max={6}
                                  shape="ring"
                                  color={pal.cssVar}
                                  label={`E${ch.rank}`}
                                  compact
                                />
                              </div>
                            </div>
                          </div>
                          <PortraitFrame
                            src={ch.portrait_url || ch.icon_url}
                            fallbackSrc={ch.icon_url}
                            alt={ch.name}
                            variant="splash"
                            accentColor={pal.bright}
                            hoverScale
                            className="absolute inset-y-0 right-0 w-[56%]"
                          />
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-y-0 left-0 w-[64%] bg-gradient-to-r from-[var(--bg-surface)] via-[var(--bg-surface)]/85 to-transparent"
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-3.5 py-2 text-[11px]">
                          <span className="truncate text-[var(--text-muted)]">
                            {ch.weapon ? ch.weapon.name : "No Light Cone"}
                          </span>
                          {ch.weapon && (
                            <span className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--text-muted)]">
                              Lv. {ch.weapon.level} · S{ch.weapon.refinement}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {starfaringCompanions.length > 0 && (
                  <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-2">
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
                          style={
                            isSelected
                              ? { boxShadow: `inset 0 0 0 1.5px ${pal.cssVar}` }
                              : undefined
                          }
                          className="surface-card btn-press flex items-center gap-2 rounded-lg p-2 text-left hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
                        >
                          <PortraitFrame
                            src={ch.icon_url}
                            fallbackSrc={ch.portrait_url}
                            alt={ch.name}
                            variant="avatar"
                            isCroppedFace
                            accentColor={pal.cssVar}
                            className="h-9 w-9 shrink-0 rounded-lg"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-[11.5px] font-medium text-[var(--text-primary)] truncate">
                              {ch.name}
                            </div>
                            <div className="tabular-nums-ui text-[10px] text-[var(--text-muted)]">
                              Lv. {ch.level} ·{" "}
                              <span style={{ color: pal.cssVar }}>E{ch.rank}</span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {renderCharacterInspector()}
              </section>
            )}
          </>
        )}

        {effectiveTab === "crew" && (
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
                  placeholder="Search crew…"
                  aria-label="Search Star Rail characters"
                  className="h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] pl-8 pr-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] focus:border-[var(--border-strong)]"
                />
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
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                {filteredRoster.map((ch) => {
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
                      style={
                        isSelected
                          ? { boxShadow: `inset 0 0 0 1.5px ${pal.cssVar}` }
                          : undefined
                      }
                      className="surface-card btn-press flex items-center gap-2.5 rounded-lg p-2 text-left hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
                    >
                      <PortraitFrame
                        src={ch.icon_url}
                        fallbackSrc={ch.portrait_url}
                        alt={ch.name}
                        variant="avatar"
                        isCroppedFace
                        accentColor={pal.cssVar}
                        className="h-10 w-10 shrink-0 rounded-lg"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-1">
                          <span className="text-[12px] font-medium text-[var(--text-primary)] truncate">
                            {ch.name}
                          </span>
                          <span className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--text-muted)]">
                            Lv. {ch.level}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-1 text-[10.5px]">
                          <span className="truncate text-[var(--text-muted)]">{ch.role}</span>
                          <span
                            className="tabular-nums-ui shrink-0 font-medium"
                            style={{ color: pal.cssVar }}
                          >
                            E{ch.rank}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="surface-strip flex items-center justify-between rounded-xl px-4 py-5 text-[12px] text-[var(--text-muted)]">
                <span>No crew members match the current filters.</span>
                <button
                  type="button"
                  onClick={() => {
                    setPathFilter("All");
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
