import { useMemo, useState } from "react";
import { Disc3, ExternalLink, Loader2, RefreshCw, Search } from "lucide-react";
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
  type HoyoProfile,
} from "../../lib/tauri";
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
  getZzzAttributePalette,
  openProfileExternal,
  useTabDirection,
  type EndgameCycleItem,
} from "./ProfilePrimitives";

const ZZZ_ATTRS = ["All", "Physical", "Fire", "Ice", "Electric", "Ether"] as const;
const CORE_LETTERS = ["A", "B", "C", "D", "E", "F"] as const;

type ZzzTab = "overview" | "agents" | "hollow";
const ZZZ_TAB_ORDER: readonly ZzzTab[] = ["overview", "agents", "hollow"];

export function ZzzProfileView({
  profile,
  fallbackModes,
}: {
  profile: HoyoProfile;
  fallbackModes: EndgameModeEntry[];
}) {
  const [activeTab, setActiveTab] = useState<ZzzTab>("overview");
  const [cyclePeriod, setCyclePeriod] = useState<"current" | "previous">("current");
  const [attrFilter, setAttrFilter] = useState<string>("All");
  const [rosterSearch, setRosterSearch] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [loadedDetails, setLoadedDetails] = useState<Record<number, HoyoCharacter>>({});
  const [loadingDetailId, setLoadingDetailId] = useState<number | null>(null);
  const [detailErrors, setDetailErrors] = useState<Record<number, string>>({});
  const [expandedCycleId, setExpandedCycleId] = useState<string | null>(null);

  const allAgents = useMemo(() => {
    const map = new Map<number, HoyoCharacter>();
    for (const c of profile.roster) map.set(c.id, loadedDetails[c.id] ?? c);
    for (const c of profile.showcase) {
      if (!map.has(c.id)) map.set(c.id, loadedDetails[c.id] ?? c);
    }
    return Array.from(map.values());
  }, [profile.roster, profile.showcase, loadedDetails]);

  const featuredAgents = useMemo(
    () => profile.showcase.slice(0, 6).map((c) => loadedDetails[c.id] ?? c),
    [profile.showcase, loadedDetails]
  );

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    return allAgents.filter((c) => {
      if (
        attrFilter !== "All" &&
        c.element.toLowerCase() !== attrFilter.toLowerCase()
      ) {
        return false;
      }
      if (
        q &&
        !c.name.toLowerCase().includes(q) &&
        !(c.short_name || "").toLowerCase().includes(q) &&
        !c.role.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [allAgents, attrFilter, rosterSearch]);

  const selectedAgent =
    selectedId !== null
      ? allAgents.find((c) => c.id === selectedId) ?? null
      : null;

  const selectedCv = useMemo(
    () => computeCharacterCv(selectedAgent, "ZenlessZoneZero"),
    [selectedAgent]
  );

  const loadAgentDetail = async (id: number) => {
    setLoadingDetailId(id);
    setDetailErrors((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    try {
      const res = await fetchHoyoCharacterDetail("ZenlessZoneZero", id);
      if (res.character) {
        setLoadedDetails((prev) => ({ ...prev, [id]: res.character! }));
      } else if (res.error) {
        setDetailErrors((prev) => ({ ...prev, [id]: res.error! }));
      }
    } catch (e) {
      setDetailErrors((prev) => ({
        ...prev,
        [id]: e instanceof Error ? e.message : "Could not load W-Engine & Drive Discs.",
      }));
    } finally {
      setLoadingDetailId((cur) => (cur === id ? null : cur));
    }
  };

  const handleSelectAgent = (agent: HoyoCharacter) => {
    if (selectedId === agent.id) {
      setSelectedId(null);
      return;
    }
    setSelectedId(agent.id);
    const resolved = loadedDetails[agent.id] ?? agent;
    if (!resolved.detail_loaded) {
      void loadAgentDetail(agent.id);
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
          c.id === "deadly_assault" ? "var(--zzz-fire)" : "var(--tone-success)",
        secondaryMetric:
          c.total_score && c.total_score > 0
            ? `${c.total_score.toLocaleString()} pts`
            : undefined,
        hasDetails: c.stages.length > 0,
        detailsLabel:
          c.stages.length > 0
            ? `${c.stages.length} cleared node${c.stages.length === 1 ? "" : "s"}`
            : undefined,
      }));
    }
    if (cyclePeriod === "previous") return [];
    return fallbackModes.map((m) => ({
      id: m.id,
      name: m.name,
      subtitle: "Active cycle",
      progress: m.progress,
      maxProgress: m.max_progress,
      progressLabel: m.progress_label,
      cleared: m.cleared,
      endTime: m.end_time,
      accentColor: "var(--tone-success)",
      hasDetails: false,
    }));
  }, [sourceCycles, cyclePeriod, fallbackModes]);

  const activeCycle =
    sourceCycles.find((c) => c.id === expandedCycleId) ?? null;

  const selectedPalette = selectedAgent
    ? getZzzAttributePalette(selectedAgent.element)
    : getZzzAttributePalette("Physical");

  const coreSkill = selectedAgent?.skills.find((s) => s.kind === "Core") ?? null;
  const nonCoreSkills =
    selectedAgent?.skills.filter((s) => s.kind !== "Core") ?? [];

  const hasHollowOrBangboo =
    Boolean(profile.hollow) || profile.bangboos.length > 0;

  const tabOptions = useMemo(() => {
    const opts: { id: ZzzTab; label: string }[] = [
      { id: "overview", label: "Summary" },
      { id: "agents", label: `Agents (${allAgents.length})` },
    ];
    if (hasHollowOrBangboo) {
      opts.push({
        id: "hollow",
        label:
          profile.hollow && profile.bangboos.length > 0
            ? "Hollow & Bangboo"
            : profile.hollow
            ? "Hollow Zero"
            : `Bangboo (${profile.bangboos.length})`,
      });
    }
    return opts;
  }, [allAgents.length, hasHollowOrBangboo, profile.hollow, profile.bangboos.length]);

  const effectiveTab: ZzzTab = tabOptions.some((t) => t.id === activeTab)
    ? activeTab
    : "overview";
  const tabDir = useTabDirection(effectiveTab, ZZZ_TAB_ORDER);

  const selectedDetailError =
    selectedAgent !== null ? detailErrors[selectedAgent.id] : undefined;

  const renderAgentInspector = () => (
    <InspectorDrawer
      open={Boolean(selectedAgent)}
      title={selectedAgent?.name ?? ""}
      subtitle={
        selectedAgent
          ? `${selectedAgent.sub_element || selectedAgent.element} · ${
              selectedAgent.role
            }${selectedAgent.faction ? ` · ${selectedAgent.faction}` : ""}`
          : undefined
      }
      avatarSrc={selectedAgent?.icon_url}
      avatarFallbackSrc={selectedAgent?.portrait_url}
      accentColor={selectedPalette.cssVar}
      badge={
        selectedAgent && (
          <>
            <span className="tabular-nums-ui rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--text-primary)]">
              {selectedAgent.rarity_label}
            </span>
            <span className="tabular-nums-ui rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
              Lv. {selectedAgent.level}
            </span>
            <ProgressionPips
              count={selectedAgent.rank}
              max={6}
              shape="film"
              color={selectedPalette.cssVar}
              label={`M${selectedAgent.rank}`}
              compact
            />
          </>
        )
      }
      onClose={() => setSelectedId(null)}
    >
      {selectedAgent && (
        <div>
          {loadingDetailId === selectedAgent.id && (
            <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-4 py-2 text-[11.5px] text-[var(--text-muted)]">
              <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
              <span>Loading W-Engine &amp; Drive Discs from HoYoLAB…</span>
            </div>
          )}

          {selectedDetailError && loadingDetailId !== selectedAgent.id && (
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-4 py-2 text-[11.5px] text-[var(--text-muted)]">
              <span className="truncate">{selectedDetailError}</span>
              <button
                type="button"
                onClick={() => void loadAgentDetail(selectedAgent.id)}
                className="btn-press inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <RefreshCw aria-hidden="true" className="h-3 w-3" />
                <span>Retry</span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
            {/* Left (5): W-Engine + Core Skill A-F + Skills + Stats */}
            <div className="lg:col-span-5 p-4 space-y-4">
              {selectedAgent.weapon && (
                <div className="space-y-1.5">
                  <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    W-Engine
                  </div>
                  <div className="flex items-center gap-3 rounded-lg bg-[var(--bg-recessed)] p-2.5">
                    <SafeIcon
                      src={selectedAgent.weapon.icon_url}
                      alt={selectedAgent.weapon.name}
                      className="h-11 w-11 shrink-0 rounded-lg bg-[var(--bg-icon-well)] p-1"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                          {selectedAgent.weapon.name}
                        </span>
                        <span className="tabular-nums-ui shrink-0 text-[11px] font-medium text-[var(--tone-success)]">
                          Lv. {selectedAgent.weapon.level} · U
                          {selectedAgent.weapon.refinement}
                        </span>
                      </div>
                      <div className="tabular-nums-ui mt-1 flex flex-wrap gap-x-3 text-[11px] text-[var(--text-muted)]">
                        {selectedAgent.weapon.main_stat && (
                          <span>
                            {selectedAgent.weapon.main_stat.name}{" "}
                            <strong className="font-medium text-[var(--text-secondary)]">
                              {selectedAgent.weapon.main_stat.value}
                            </strong>
                          </span>
                        )}
                        {selectedAgent.weapon.sub_stat && (
                          <span>
                            {selectedAgent.weapon.sub_stat.name}{" "}
                            <strong className="font-medium text-[var(--text-secondary)]">
                              {selectedAgent.weapon.sub_stat.value}
                            </strong>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Core Skill A..F stepped letter bar */}
              {coreSkill && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11.5px]">
                    <span className="font-medium text-[var(--text-secondary)]">
                      Core skill
                    </span>
                    <span className="tabular-nums-ui text-[11px] font-semibold text-[var(--tone-success)]">
                      Rank {coreSkill.display_level}
                    </span>
                  </div>
                  <div className="grid grid-cols-6 gap-1">
                    {CORE_LETTERS.map((letter, idx) => {
                      const unlocked = idx < coreSkill.level;
                      return (
                        <div
                          key={letter}
                          className={cn(
                            "tabular-nums-ui flex h-7 items-center justify-center rounded-md text-[11px] font-semibold",
                            unlocked
                              ? "bg-[var(--tone-success)]/16 text-[var(--tone-success)]"
                              : "bg-[var(--bg-recessed)] text-[var(--text-muted)] opacity-55"
                          )}
                        >
                          {letter}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {nonCoreSkills.length > 0 && (
                <div className="grid grid-cols-5 divide-x divide-[var(--border-subtle)] rounded-lg bg-[var(--bg-recessed)] overflow-hidden">
                  {nonCoreSkills.slice(0, 5).map((sk) => (
                    <div key={sk.kind} className="px-1.5 py-1.5 text-center">
                      <div className="text-[9.5px] text-[var(--text-muted)] truncate">
                        {sk.kind}
                      </div>
                      <div className="tabular-nums-ui mt-0.5 text-[12px] font-semibold text-[var(--text-primary)]">
                        {sk.level}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {selectedAgent.stats.length > 0 && (
                <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
                  {selectedAgent.stats.map((st) => (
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
              )}
            </div>

            {/* Right (7): 2x3 Drive Disc [1]-[6] Matrix + CV */}
            <div className="lg:col-span-7 p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-secondary)]">
                    <Disc3 aria-hidden="true" className="h-3.5 w-3.5 text-[var(--tone-success)]" />
                    <span>Drive Discs</span>
                  </span>
                  {selectedAgent.set_bonuses.map((sb) => (
                    <span
                      key={sb.name}
                      className="rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)]"
                    >
                      {sb.name}{" "}
                      <span className="tabular-nums-ui font-medium text-[var(--tone-success)]">
                        {sb.count}pc
                      </span>
                    </span>
                  ))}
                </div>
                {(selectedCv.totalSubstatCv > 0 || selectedCv.totalMainStatCv > 0) && (
                  <span
                    className="tabular-nums-ui text-[11.5px] font-semibold"
                    style={{ color: cvTierColor(selectedCv.tier) }}
                    title={`Drive Disc substat Crit Value (2×CR + CD)${
                      selectedCv.totalMainStatCv > 0
                        ? ` · +${selectedCv.totalMainStatCv} from slot [4] main stat`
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

              {selectedDetailError && selectedAgent.gear.length === 0 ? (
                <div className="rounded-lg bg-[var(--bg-recessed)] px-3.5 py-4 text-[12px] text-[var(--text-muted)]">
                  Drive Disc data could not be loaded right now.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
                  {[1, 2, 3, 4, 5, 6].map((slotNum) => {
                    const disc = selectedAgent.gear.find((g) => g.slot === slotNum);
                    const pCv = selectedCv.bySlot[slotNum];
                    return (
                      <div
                        key={slotNum}
                        className={cn(
                          "rounded-lg p-2.5 space-y-1.5",
                          disc
                            ? "bg-[var(--bg-recessed)]"
                            : "border border-dashed border-[var(--border-subtle)] bg-[var(--bg-recessed)] opacity-60"
                        )}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="tabular-nums-ui text-[10.5px] font-semibold text-[var(--text-muted)]">
                            [{slotNum}]
                          </span>
                          <div className="flex items-center gap-1.5">
                            {pCv && pCv.substatCv > 0 && (
                              <span
                                className="tabular-nums-ui text-[9.5px] font-semibold"
                                style={{ color: cvTierColor(pCv.tier) }}
                                title="Disc substat Crit Value (2×CR + CD)"
                              >
                                {pCv.substatCv.toFixed(1)} CV
                              </span>
                            )}
                            {disc ? (
                              <span className="tabular-nums-ui text-[10px] text-[var(--text-muted)]">
                                Lv. {disc.level}
                              </span>
                            ) : (
                              <span className="text-[10px] text-[var(--text-muted)]">
                                Empty
                              </span>
                            )}
                          </div>
                        </div>
                        {disc && (
                          <>
                            <div className="flex items-center gap-2 min-w-0">
                              <SafeIcon
                                src={disc.icon_url}
                                alt={disc.set_name || disc.name}
                                className="h-6 w-6 shrink-0 rounded-full bg-[var(--bg-icon-well)]"
                              />
                              <div className="min-w-0">
                                <div className="text-[11px] font-medium text-[var(--text-primary)] truncate">
                                  {disc.set_name || disc.name}
                                </div>
                                {disc.main_stat && (
                                  <div className="tabular-nums-ui text-[10.5px] text-[var(--tone-success)] truncate">
                                    {disc.main_stat.name} {disc.main_stat.value}
                                  </div>
                                )}
                              </div>
                            </div>
                            {disc.sub_stats.length > 0 && (
                              <div className="space-y-0.5 pt-1 border-t border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)]">
                                {disc.sub_stats.slice(0, 4).map((sub, si) => {
                                  const isCrit = classifyCritStat(sub.name) !== null;
                                  return (
                                    <div
                                      key={`${sub.name}-${si}`}
                                      className="flex items-baseline justify-between gap-1"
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
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </InspectorDrawer>
  );

  const hollow = profile.hollow;
  const licensePct =
    hollow && hollow.license_max_level > 0
      ? Math.min(100, Math.round((hollow.license_level / hollow.license_max_level) * 100))
      : 0;
  const talentPct =
    hollow && hollow.talent_max > 0
      ? Math.min(100, Math.round((hollow.talent_current / hollow.talent_max) * 100))
      : 0;

  return (
    <div className="mt-4 space-y-5">
      {/* 1. Inter-Knot Proxy Dossier Header */}
      <DossierHeaderShell
        name={profile.player.nickname}
        uid={profile.player.uid}
        avatarUrl={profile.player.avatar_url}
        avatarShape="circle"
        accentColor="var(--tone-success)"
        backdropUrl={profile.player.banner_url || undefined}
        backdropFit="banner"
        ditherCorner
        badges={
          <>
            <span className="tabular-nums-ui rounded-md bg-[var(--tone-success)]/15 px-2 py-0.5 text-[11px] font-medium text-[var(--tone-success)]">
              IK Lv. {profile.player.level}
            </span>
            {profile.player.world_level_name && (
              <span className="rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                {profile.player.world_level_name}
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
            onClick={() => openProfileExternal(`https://enka.network/zzz/${profile.player.uid}/`)}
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
      <SegmentedControl
        variant="underline"
        accentColor="var(--tone-success)"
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
            {/* Endgame Cycles */}
            {(endgameItems.length > 0 || hasPreviousEndgame) && (
              <section className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
                    Hollow endgame &amp; cycles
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
                      ? `${activeCycle.name} — ${activeCycle.progress_label}${
                          activeCycle.total_score
                            ? ` (${activeCycle.total_score.toLocaleString()} pts)`
                            : ""
                        }`
                      : ""
                  }
                  accentColor={
                    activeCycle?.id === "deadly_assault"
                      ? "var(--zzz-fire)"
                      : "var(--tone-success)"
                  }
                  onClose={() => setExpandedCycleId(null)}
                >
                  {activeCycle && (
                    <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-px bg-[var(--border-hairline)]">
                      {activeCycle.stages.map((st, idx) => (
                        <div
                          key={`${st.name}-${idx}`}
                          className="bg-[var(--bg-surface)] p-3.5 space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              {st.boss_icon && (
                                <SafeIcon
                                  src={st.boss_icon}
                                  alt=""
                                  fit="contain"
                                  className="h-8 w-8 shrink-0 rounded-md bg-[var(--bg-icon-well)] p-0.5"
                                />
                              )}
                              <div className="min-w-0">
                                <div className="text-[12px] font-medium text-[var(--text-primary)] truncate">
                                  {st.name}
                                </div>
                                {st.buff_name && (
                                  <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                                    {st.buff_name}
                                  </div>
                                )}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="tabular-nums-ui text-[12px] font-semibold text-[var(--zzz-physical)]">
                                {st.rating}
                              </div>
                              {st.score !== null && st.score > 0 && (
                                <div className="tabular-nums-ui text-[10.5px] text-[var(--text-muted)]">
                                  {st.score.toLocaleString()}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="space-y-2">
                            {st.sides.map((side, si) => (
                              <div key={`${side.label}-${si}`} className="space-y-1">
                                {st.sides.length > 1 && (
                                  <div className="text-[10px] text-[var(--text-muted)]">
                                    {side.label}
                                  </div>
                                )}
                                <div className="flex items-center gap-1.5">
                                  <div className="grid flex-1 grid-cols-3 gap-1">
                                    {side.avatars.map((av) => (
                                      <span
                                        key={`${av.id}-${av.name}`}
                                        title={av.name}
                                        className="flex min-w-0 items-center gap-1 rounded-md bg-[var(--bg-recessed)] px-1.5 py-1 text-[10px] text-[var(--text-secondary)]"
                                      >
                                        {av.icon_url && (
                                          <SafeIcon
                                            src={av.icon_url}
                                            alt=""
                                            fit="cover"
                                            className="h-4 w-4 shrink-0 rounded-[3px] bg-[var(--bg-icon-well)] object-top"
                                          />
                                        )}
                                        <span className="truncate">
                                          {av.name || `Lv. ${av.level}`}
                                        </span>
                                      </span>
                                    ))}
                                  </div>
                                  {side.buddy_icon && (
                                    <SafeIcon
                                      src={side.buddy_icon}
                                      alt="Bangboo"
                                      className="h-7 w-7 shrink-0 rounded-md bg-[var(--bg-icon-well)] p-0.5"
                                    />
                                  )}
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

            {/* Inter-Knot Monthly Ledger */}
            {profile.ledger && (
              <HoyoMonthlyLedgerCard
                ledger={profile.ledger}
                accentColor="var(--tone-success)"
              />
            )}

            {/* Featured Agents */}
            {featuredAgents.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
                    Featured agents
                  </h3>
                  {allAgents.length > featuredAgents.length && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("agents");
                        setSelectedId(null);
                      }}
                      className="btn-press text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      View all {allAgents.length}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                  {featuredAgents.map((agent) => {
                    const pal = getZzzAttributePalette(agent.element);
                    const isSelected = selectedId === agent.id;
                    return (
                      <button
                        key={agent.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => handleSelectAgent(agent)}
                        style={
                          isSelected
                            ? { boxShadow: `inset 0 0 0 1.5px ${pal.cssVar}` }
                            : undefined
                        }
                        className="surface-card btn-press group relative overflow-hidden rounded-xl text-left transition-[border-color,background-color,box-shadow] duration-150 hover:border-[var(--border-strong)]"
                      >
                        <div className="flex items-stretch">
                          <div className="relative h-[98px] w-[90px] shrink-0 overflow-hidden border-r border-[var(--border-hairline)] bg-[#131215]">
                            <PortraitFrame
                              src={agent.icon_url || agent.portrait_url}
                              fallbackSrc={agent.portrait_url}
                              alt={agent.name}
                              variant="bust"
                              isCroppedFace
                              scrim={false}
                              accentColor={pal.bright}
                              hoverScale
                              className="h-full w-full"
                            />
                            <span className="tabular-nums-ui absolute left-1.5 top-1.5 z-10 rounded bg-[#131215]/82 px-1 py-0.5 text-[10px] font-semibold text-[#ece7df]">
                              {agent.rarity_label}
                            </span>
                          </div>

                          <div className="flex flex-1 flex-col justify-between p-3 min-w-0">
                            <div className="flex items-baseline justify-between gap-1.5">
                              <span className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">
                                {agent.short_name || agent.name}
                              </span>
                              <span className="tabular-nums-ui shrink-0 text-[11px] text-[var(--text-muted)]">
                                Lv. {agent.level}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5 text-[11px]">
                              <span style={{ color: pal.cssVar }}>
                                {agent.sub_element || agent.element}
                              </span>
                              <span className="text-[var(--text-subtle)]">·</span>
                              <span className="text-[var(--text-muted)] truncate">
                                {agent.role}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-1">
                              <ProgressionPips
                                count={agent.rank}
                                max={6}
                                shape="film"
                                color={pal.cssVar}
                                label={`M${agent.rank}`}
                                compact
                              />
                              {agent.weapon && (
                                <span className="tabular-nums-ui text-[10.5px] text-[var(--text-muted)] truncate">
                                  U{agent.weapon.refinement}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {renderAgentInspector()}
              </section>
            )}
          </>
        )}

        {effectiveTab === "agents" && (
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
                  placeholder="Search agents…"
                  aria-label="Search ZZZ agents"
                  className="h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] pl-8 pr-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] focus:border-[var(--border-strong)]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {ZZZ_ATTRS.map((attr) => {
                  const pal = attr === "All" ? null : getZzzAttributePalette(attr);
                  return (
                    <button
                      key={attr}
                      type="button"
                      aria-pressed={attrFilter === attr}
                      onClick={() => setAttrFilter(attr)}
                      className={cn(
                        "btn-press rounded-md px-2 py-1 text-[11px]",
                        attrFilter === attr
                          ? "bg-[var(--bg-hover)] font-medium text-[var(--text-primary)]"
                          : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                      )}
                    >
                      {pal && (
                        <span
                          aria-hidden="true"
                          className="mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle"
                          style={{ backgroundColor: pal.cssVar }}
                        />
                      )}
                      {attr}
                    </button>
                  );
                })}
              </div>
            </div>

            {renderAgentInspector()}

            {filteredRoster.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                {filteredRoster.map((ag) => {
                  const pal = getZzzAttributePalette(ag.element);
                  const isSelected = selectedId === ag.id;
                  return (
                    <button
                      key={ag.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => handleSelectAgent(ag)}
                      style={
                        isSelected
                          ? { boxShadow: `inset 0 0 0 1.5px ${pal.cssVar}` }
                          : undefined
                      }
                      className="surface-card btn-press flex items-center gap-2.5 rounded-lg p-2 text-left hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
                    >
                      <PortraitFrame
                        src={ag.icon_url}
                        fallbackSrc={ag.portrait_url}
                        alt={ag.name}
                        variant="avatar"
                        isCroppedFace
                        accentColor={pal.cssVar}
                        className="h-10 w-10 shrink-0 rounded-lg"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-1">
                          <span className="text-[12px] font-medium text-[var(--text-primary)] truncate">
                            {ag.short_name || ag.name}
                          </span>
                          <span className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--text-muted)]">
                            Lv. {ag.level}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-1 text-[10.5px]">
                          <span style={{ color: pal.cssVar }}>{ag.role}</span>
                          <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                            M{ag.rank}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="surface-strip flex items-center justify-between rounded-xl px-4 py-5 text-[12px] text-[var(--text-muted)]">
                <span>No agents match the current filters.</span>
                <button
                  type="button"
                  onClick={() => {
                    setAttrFilter("All");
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

        {effectiveTab === "hollow" && (
          <>
            {/* Hollow Zero / Lost Void */}
            {hollow && (
              <section className="surface-card rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--border-hairline)]">
                <div className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {hollow.license_icon && (
                        <SafeIcon
                          src={hollow.license_icon}
                          alt="Hollow Zero License"
                          className="h-8 w-8 shrink-0 rounded-lg bg-[var(--bg-icon-well)] p-0.5"
                        />
                      )}
                      <div>
                        <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                          Hollow Zero license
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          Investigation level
                        </div>
                      </div>
                    </div>
                    <span className="font-display tabular-nums-ui text-[20px] font-semibold text-[var(--tone-success)]">
                      Lv. {hollow.license_level}
                      {hollow.license_max_level > 0 && (
                        <span className="text-[12px] font-normal text-[var(--text-muted)]">
                          /{hollow.license_max_level}
                        </span>
                      )}
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label="Hollow Zero license level"
                    aria-valuenow={hollow.license_level}
                    aria-valuemin={0}
                    aria-valuemax={hollow.license_max_level}
                    className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]"
                  >
                    <div
                      className="h-full rounded-full bg-[var(--tone-success)] transition-[width] duration-300"
                      style={{ width: `${licensePct}%` }}
                    />
                  </div>
                </div>

                <div className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                        Operating potential
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        Hollow Zero talent nodes
                      </div>
                    </div>
                    <span className="font-display tabular-nums-ui text-[20px] font-semibold text-[var(--zzz-physical)]">
                      {hollow.talent_current}
                      {hollow.talent_max > 0 && (
                        <span className="text-[12px] font-normal text-[var(--text-muted)]">
                          /{hollow.talent_max}
                        </span>
                      )}
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label="Operating potential"
                    aria-valuenow={hollow.talent_current}
                    aria-valuemin={0}
                    aria-valuemax={hollow.talent_max}
                    className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]"
                  >
                    <div
                      className="h-full rounded-full bg-[var(--zzz-physical)] transition-[width] duration-300"
                      style={{ width: `${talentPct}%` }}
                    />
                  </div>
                </div>
              </section>
            )}

            {/* Bangboo Shelf */}
            {profile.bangboos.length > 0 && (
              <section className="space-y-2.5">
                <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
                  Bangboo ({profile.bangboos.length})
                </h3>
                <div className="surface-card rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-px bg-[var(--border-subtle)]">
                  {profile.bangboos.map((b) => (
                    <div
                      key={b.id}
                      className="flex items-center gap-2.5 bg-[var(--bg-surface)] px-3 py-2.5"
                    >
                      <SafeIcon
                        src={b.icon_url}
                        alt={b.name}
                        className="h-8 w-8 shrink-0 rounded-md bg-[var(--bg-icon-well)] p-0.5"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[11.5px] font-medium text-[var(--text-primary)] truncate">
                          {b.name}
                        </div>
                        <div className="tabular-nums-ui text-[10px] text-[var(--text-muted)]">
                          Lv. {b.level} · ★{b.star}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </ProfileTabPanel>
    </div>
  );
}
