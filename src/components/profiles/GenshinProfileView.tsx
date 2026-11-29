import { useMemo, useState } from "react";
import { Compass, ExternalLink, Loader2, RefreshCw, Search } from "lucide-react";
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
  getGenshinElementPalette,
  openProfileExternal,
  useTabDirection,
  type EndgameCycleItem,
} from "./ProfilePrimitives";

const GI_ELEMENTS = [
  "All",
  "Pyro",
  "Hydro",
  "Anemo",
  "Electro",
  "Dendro",
  "Cryo",
  "Geo",
] as const;

type GiTab = "overview" | "characters" | "world";
const GI_TAB_ORDER: readonly GiTab[] = ["overview", "characters", "world"];

export function GenshinProfileView({
  profile,
  fallbackModes,
}: {
  profile: HoyoProfile;
  fallbackModes: EndgameModeEntry[];
}) {
  const [activeTab, setActiveTab] = useState<GiTab>("overview");
  const [cyclePeriod, setCyclePeriod] = useState<"current" | "previous">("current");
  const [elementFilter, setElementFilter] = useState<string>("All");
  const [rosterSearch, setRosterSearch] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [loadedDetails, setLoadedDetails] = useState<Record<number, HoyoCharacter>>({});
  const [loadingDetailId, setLoadingDetailId] = useState<number | null>(null);
  const [detailErrors, setDetailErrors] = useState<Record<number, string>>({});
  const [expandedCycleId, setExpandedCycleId] = useState<string | null>(null);

  const allCharacters = useMemo(() => {
    const map = new Map<number, HoyoCharacter>();
    for (const c of profile.roster) map.set(c.id, loadedDetails[c.id] ?? c);
    for (const c of profile.showcase) {
      if (!map.has(c.id)) map.set(c.id, loadedDetails[c.id] ?? c);
    }
    return Array.from(map.values());
  }, [profile.roster, profile.showcase, loadedDetails]);

  const showcaseChars = useMemo(
    () => profile.showcase.slice(0, 8).map((c) => loadedDetails[c.id] ?? c),
    [profile.showcase, loadedDetails]
  );

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    return allCharacters.filter((c) => {
      if (
        elementFilter !== "All" &&
        c.element.toLowerCase() !== elementFilter.toLowerCase()
      ) {
        return false;
      }
      if (q && !c.name.toLowerCase().includes(q) && !c.role.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [allCharacters, elementFilter, rosterSearch]);

  const selectedChar =
    selectedId !== null
      ? allCharacters.find((c) => c.id === selectedId) ?? null
      : null;

  const selectedCv = useMemo(
    () => computeCharacterCv(selectedChar, "GenshinImpact"),
    [selectedChar]
  );

  const loadCharacterDetail = async (id: number) => {
    setLoadingDetailId(id);
    setDetailErrors((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    try {
      const res = await fetchHoyoCharacterDetail("GenshinImpact", id);
      if (res.character) {
        setLoadedDetails((prev) => ({ ...prev, [id]: res.character! }));
      } else if (res.error) {
        setDetailErrors((prev) => ({ ...prev, [id]: res.error! }));
      }
    } catch (e) {
      setDetailErrors((prev) => ({
        ...prev,
        [id]: e instanceof Error ? e.message : "Could not load full build from HoYoLAB.",
      }));
    } finally {
      setLoadingDetailId((cur) => (cur === id ? null : cur));
    }
  };

  const handleSelectCharacter = (ch: HoyoCharacter) => {
    if (selectedId === ch.id) {
      setSelectedId(null);
      return;
    }
    setSelectedId(ch.id);
    const resolved = loadedDetails[ch.id] ?? ch;
    if (!resolved.detail_loaded) {
      void loadCharacterDetail(ch.id);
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
          c.id === "imaginarium_theater"
            ? "var(--gi-electro)"
            : c.id === "stygian_onslaught"
            ? "var(--gi-pyro)"
            : "var(--gi-geo)",
        secondaryMetric:
          c.total_battles && c.total_battles > 0
            ? `${c.total_battles} battles`
            : undefined,
        hasDetails: c.stages.length > 0 || c.highlights.length > 0,
        detailsLabel:
          c.stages.length > 0
            ? `${c.stages.length} stage clear${c.stages.length === 1 ? "" : "s"}`
            : "Battle highlights",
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
      accentColor: "var(--gi-geo)",
      hasDetails: false,
    }));
  }, [sourceCycles, cyclePeriod, fallbackModes]);

  const activeCycle =
    sourceCycles.find((c) => c.id === expandedCycleId) ?? null;

  const headerStats = profile.summary_stats.slice(0, 6).map((s) => ({
    label: s.label,
    value: s.value,
  }));

  const selectedPalette = selectedChar
    ? getGenshinElementPalette(selectedChar.element)
    : getGenshinElementPalette("Geo");

  const hasWorldOrTcg =
    profile.explorations.length > 0 || Boolean(profile.tcg);

  const tabOptions = useMemo(() => {
    const opts: { id: GiTab; label: string }[] = [
      { id: "overview", label: "Summary" },
      { id: "characters", label: `Characters (${allCharacters.length})` },
    ];
    if (hasWorldOrTcg) {
      opts.push({
        id: "world",
        label: profile.tcg ? "World & TCG" : "World",
      });
    }
    return opts;
  }, [allCharacters.length, hasWorldOrTcg, profile.tcg]);

  const effectiveTab: GiTab = tabOptions.some((t) => t.id === activeTab)
    ? activeTab
    : "overview";
  const tabDir = useTabDirection(effectiveTab, GI_TAB_ORDER);

  const selectedDetailError =
    selectedChar !== null ? detailErrors[selectedChar.id] : undefined;

  const renderCharacterInspector = () => (
    <InspectorDrawer
      open={Boolean(selectedChar)}
      title={selectedChar?.name ?? ""}
      subtitle={
        selectedChar
          ? `${selectedChar.element} · ${selectedChar.role}${
              selectedChar.friendship !== null
                ? ` · Friendship ${selectedChar.friendship}`
                : ""
            }`
          : undefined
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
              shape="diamond"
              color={selectedPalette.cssVar}
              label={`C${selectedChar.rank}`}
              compact
            />
          </>
        )
      }
      onClose={() => setSelectedId(null)}
    >
      {selectedChar && (
        <div className="relative">
          {loadingDetailId === selectedChar.id && (
            <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-4 py-2 text-[11.5px] text-[var(--text-muted)]">
              <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
              <span>Loading full build from HoYoLAB…</span>
            </div>
          )}

          {selectedDetailError && loadingDetailId !== selectedChar.id && (
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-4 py-2 text-[11.5px] text-[var(--text-muted)]">
              <span className="truncate">{selectedDetailError}</span>
              <button
                type="button"
                onClick={() => void loadCharacterDetail(selectedChar.id)}
                className="btn-press inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <RefreshCw aria-hidden="true" className="h-3 w-3" />
                <span>Retry</span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
            {/* Left (5): Weapon + Talents + Combat Stats */}
            <div className="lg:col-span-5 p-4 space-y-4">
              {selectedChar.weapon && (
                <div className="space-y-1.5">
                  <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    Weapon
                  </div>
                  <div className="flex items-center gap-3 rounded-lg bg-[var(--bg-recessed)] p-2.5">
                    <SafeIcon
                      src={selectedChar.weapon.icon_url}
                      alt={selectedChar.weapon.name}
                      className="h-11 w-11 shrink-0 rounded-lg bg-[var(--bg-icon-well)] p-1"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                          {selectedChar.weapon.name}
                        </span>
                        <span className="tabular-nums-ui shrink-0 text-[11px] font-medium text-[var(--gi-geo)]">
                          Lv. {selectedChar.weapon.level} · R{selectedChar.weapon.refinement}
                        </span>
                      </div>
                      <div className="tabular-nums-ui mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                        {selectedChar.weapon.main_stat && (
                          <span>
                            {selectedChar.weapon.main_stat.name}{" "}
                            <strong className="font-medium text-[var(--text-secondary)]">
                              {selectedChar.weapon.main_stat.value}
                            </strong>
                          </span>
                        )}
                        {selectedChar.weapon.sub_stat && (
                          <span>
                            {selectedChar.weapon.sub_stat.name}{" "}
                            <strong className="font-medium text-[var(--text-secondary)]">
                              {selectedChar.weapon.sub_stat.value}
                            </strong>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {selectedChar.skills.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    Talents
                  </div>
                  <div className="grid grid-cols-3 divide-x divide-[var(--border-subtle)] rounded-lg bg-[var(--bg-recessed)] overflow-hidden">
                    {selectedChar.skills.map((sk) => (
                      <div key={sk.name} className="px-2.5 py-2">
                        <div className="text-[10px] text-[var(--text-muted)] truncate">
                          {sk.kind}
                        </div>
                        <div className="tabular-nums-ui mt-0.5 text-[13px] font-semibold text-[var(--text-primary)]">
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
                    Attributes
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

            {/* Right (7): Artifacts + CV + Constellations */}
            <div className="lg:col-span-7 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    Artifacts
                  </span>
                  {selectedChar.set_bonuses.map((sb) => (
                    <span
                      key={sb.name}
                      className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)]"
                    >
                      <span>{sb.name}</span>
                      <span className="tabular-nums-ui text-[var(--gi-geo)] font-medium">
                        {sb.count}pc
                      </span>
                    </span>
                  ))}
                </div>
                {(selectedCv.totalSubstatCv > 0 || selectedCv.totalMainStatCv > 0) && (
                  <span
                    className="tabular-nums-ui text-[11.5px] font-semibold"
                    style={{ color: cvTierColor(selectedCv.tier) }}
                    title={`Artifact substat Crit Value (2×CR + CD)${
                      selectedCv.totalMainStatCv > 0
                        ? ` · +${selectedCv.totalMainStatCv} from circlet main stat`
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
                                <div className="tabular-nums-ui text-[10.5px] text-[var(--gi-geo)] truncate">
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
                  {loadingDetailId === selectedChar.id
                    ? "Fetching artifacts & constellation nodes…"
                    : selectedDetailError
                    ? "Build details could not be loaded right now."
                    : "No artifacts equipped on this character."}
                </div>
              )}

              {selectedChar.ranks.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    Constellations ({selectedChar.rank}/6)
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
                          C{rn.pos}
                        </span>
                        <span>{rn.name}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </InspectorDrawer>
  );

  return (
    <div className="mt-4 space-y-5">
      {/* 1. Teyvat Adventurer's Chronicle Header */}
      <DossierHeaderShell
        name={profile.player.nickname}
        uid={profile.player.uid}
        avatarUrl={profile.player.avatar_url}
        avatarShape="circle"
        accentColor="var(--gi-geo)"
        backdropUrl={profile.player.banner_url || undefined}
        backdropFit="banner"
        badges={
          <>
            <span className="tabular-nums-ui rounded-md bg-[var(--gi-geo)]/15 px-2 py-0.5 text-[11px] font-medium text-[var(--gi-geo)]">
              AR {profile.player.level}
            </span>
            {profile.player.world_level !== null && (
              <span className="tabular-nums-ui rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                WL {profile.player.world_level}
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
            onClick={() => openProfileExternal(`https://enka.network/u/${profile.player.uid}/`)}
            className="btn-press inline-flex h-7 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <span>Enka.Network</span>
            <ExternalLink aria-hidden="true" className="h-3 w-3" />
          </button>
        }
        stats={headerStats}
      />

      {/* Profile Sub-navigation */}
      <SegmentedControl
        variant="underline"
        accentColor="var(--gi-geo)"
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
            {/* Endgame & Cycles with Current / Previous toggle */}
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
                  accentColor="var(--gi-geo)"
                  onClose={() => setExpandedCycleId(null)}
                >
                  {activeCycle && (
                    <div className="divide-y divide-[var(--border-hairline)] bg-[var(--bg-recessed)]">
                      {activeCycle.highlights.length > 0 && (
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-[var(--border-hairline)]">
                          {activeCycle.highlights.map((hl) => (
                            <div
                              key={hl.label}
                              className="flex items-center gap-2.5 bg-[var(--bg-surface)] px-3.5 py-2.5"
                            >
                              {hl.avatar_icon && (
                                <SafeIcon
                                  src={hl.avatar_icon}
                                  alt=""
                                  fit="cover"
                                  className="h-8 w-8 shrink-0 rounded-lg bg-[var(--bg-icon-well)] object-top"
                                />
                              )}
                              <div className="min-w-0">
                                <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                                  {hl.label}
                                </div>
                                <div className="tabular-nums-ui text-[13px] font-semibold text-[var(--text-primary)]">
                                  {Number.isFinite(Number(hl.value))
                                    ? Number(hl.value).toLocaleString()
                                    : hl.value}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {activeCycle.stages.length > 0 && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-px bg-[var(--border-hairline)]">
                          {activeCycle.stages.map((st, idx) => (
                            <div
                              key={`${st.name}-${idx}`}
                              className="bg-[var(--bg-surface)] p-3.5 space-y-2.5"
                            >
                              <div className="flex items-baseline justify-between gap-2 text-[12px]">
                                <span className="font-medium text-[var(--text-primary)] truncate">
                                  {st.name}
                                </span>
                                <span className="tabular-nums-ui shrink-0 font-semibold text-[var(--gi-geo)]">
                                  {st.rating}
                                </span>
                              </div>
                              {st.boss_name && (
                                <div className="text-[11px] text-[var(--text-muted)] truncate">
                                  {st.boss_name}
                                </div>
                              )}
                              <div className="space-y-2">
                                {st.sides.map((side, si) => (
                                  <div key={`${side.label}-${si}`} className="space-y-1">
                                    {st.sides.length > 1 && (
                                      <div className="text-[10px] text-[var(--text-muted)]">
                                        {side.label}
                                      </div>
                                    )}
                                    <div className="grid grid-cols-2 gap-1">
                                      {side.avatars.map((av) => (
                                        <span
                                          key={`${av.id}-${av.name}`}
                                          className="flex min-w-0 items-center gap-1.5 rounded-md bg-[var(--bg-recessed)] px-1.5 py-1 text-[10.5px] text-[var(--text-secondary)]"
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
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </EndgameClearDrawer>
              </section>
            )}

            {/* Monthly Traveler's Diary Ledger */}
            {profile.ledger && (
              <HoyoMonthlyLedgerCard
                ledger={profile.ledger}
                accentColor="var(--gi-geo)"
              />
            )}

            {/* Featured Character Showcase */}
            {showcaseChars.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
                    Character showcase
                  </h3>
                  {allCharacters.length > showcaseChars.length && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("characters");
                        setSelectedId(null);
                      }}
                      className="btn-press inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <span>View all {allCharacters.length}</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {showcaseChars.map((ch) => {
                    const pal = getGenshinElementPalette(ch.element);
                    const isSelected = selectedId === ch.id;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => handleSelectCharacter(ch)}
                        style={
                          isSelected
                            ? { boxShadow: `inset 0 0 0 1.5px ${pal.cssVar}` }
                            : undefined
                        }
                        className={cn(
                          "surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl text-left transition-[border-color,background-color,box-shadow] duration-150",
                          isSelected
                            ? "bg-[var(--bg-elevated)]"
                            : "hover:border-[var(--border-strong)]"
                        )}
                      >
                        <div className="relative h-[156px] w-full overflow-hidden bg-[#131215]">
                          <PortraitFrame
                            src={ch.icon_url || ch.portrait_url}
                            fallbackSrc={ch.portrait_url}
                            alt={ch.name}
                            variant="bust"
                            focalPosition="50% 22%"
                            accentColor={pal.bright}
                            hoverScale
                            className="h-full w-full"
                          />
                          <div className="absolute right-2 top-2 z-10 flex items-center gap-1">
                            <span className="tabular-nums-ui rounded bg-[#131215]/82 px-1.5 py-0.5 text-[10px] font-medium text-[#ece7df] ring-1 ring-white/10">
                              Lv. {ch.level}
                            </span>
                          </div>
                          <div className="absolute inset-x-2.5 bottom-2 z-10 flex items-end justify-between gap-1.5">
                            <div className="min-w-0">
                              <div className="text-[13px] font-medium leading-tight text-[#ece7df] truncate">
                                {ch.name}
                              </div>
                              <div className="mt-1">
                                <ProgressionPips
                                  count={ch.rank}
                                  max={6}
                                  shape="diamond"
                                  color={pal.bright}
                                  label={`C${ch.rank}`}
                                  onPhoto
                                  compact
                                />
                              </div>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] px-2.5 py-2 text-[11px]">
                          <span className="truncate text-[var(--text-muted)]">
                            {ch.weapon ? ch.weapon.name : ch.element}
                          </span>
                          {ch.weapon && (
                            <span className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--text-muted)]">
                              R{ch.weapon.refinement}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {renderCharacterInspector()}
              </section>
            )}
          </>
        )}

        {effectiveTab === "characters" && (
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
                  placeholder="Search characters…"
                  aria-label="Search Genshin characters"
                  className="h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] pl-8 pr-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] focus:border-[var(--border-strong)]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {GI_ELEMENTS.map((el) => {
                  const active = elementFilter === el;
                  const pal = el === "All" ? null : getGenshinElementPalette(el);
                  return (
                    <button
                      key={el}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setElementFilter(el)}
                      className={cn(
                        "btn-press rounded-md px-2 py-1 text-[11px] transition-[background-color,color] duration-150",
                        active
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
                      {el}
                    </button>
                  );
                })}
              </div>
            </div>

            {renderCharacterInspector()}

            {filteredRoster.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                {filteredRoster.map((ch) => {
                  const pal = getGenshinElementPalette(ch.element);
                  const isSelected = selectedId === ch.id;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => handleSelectCharacter(ch)}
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
                          <span style={{ color: pal.cssVar }}>{ch.element}</span>
                          <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                            C{ch.rank}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="surface-strip flex items-center justify-between rounded-xl px-4 py-5 text-[12px] text-[var(--text-muted)]">
                <span>No characters match the current filters.</span>
                <button
                  type="button"
                  onClick={() => {
                    setElementFilter("All");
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

        {effectiveTab === "world" && (
          <>
            {/* Genius Invokation TCG */}
            {profile.tcg && (
              <section className="surface-card rounded-xl overflow-hidden">
                <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
                  <div className="lg:col-span-4 p-4 flex flex-col justify-between gap-2">
                    <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                      Genius Invokation TCG
                    </div>
                    <div>
                      <div className="font-display tabular-nums-ui text-[26px] font-semibold leading-none text-[var(--gi-geo)]">
                        Lv. {profile.tcg.level}
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                        Player level
                      </div>
                    </div>
                  </div>

                  <div
                    className={cn(
                      "p-4 space-y-3",
                      profile.tcg.covers.length > 0 ? "lg:col-span-5" : "lg:col-span-8"
                    )}
                  >
                    {[
                      {
                        label: "Character cards",
                        gained: profile.tcg.avatar_cards_gained,
                        total: profile.tcg.avatar_cards_total,
                      },
                      {
                        label: "Action cards",
                        gained: profile.tcg.action_cards_gained,
                        total: profile.tcg.action_cards_total,
                      },
                    ].map((row) => {
                      const pct =
                        row.total > 0
                          ? Math.min(100, Math.round((row.gained / row.total) * 100))
                          : 0;
                      return (
                        <div key={row.label} className="space-y-1">
                          <div className="flex items-baseline justify-between text-[11.5px]">
                            <span className="text-[var(--text-secondary)]">{row.label}</span>
                            <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                              {row.gained}
                              {row.total > 0 && (
                                <span className="text-[var(--text-muted)]"> / {row.total}</span>
                              )}
                            </span>
                          </div>
                          <div
                            role="progressbar"
                            aria-label={row.label}
                            aria-valuenow={row.gained}
                            aria-valuemin={0}
                            aria-valuemax={row.total}
                            className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]"
                          >
                            <div
                              className="h-full rounded-full bg-[var(--gi-geo)] transition-[width] duration-300"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {profile.tcg.covers.length > 0 && (
                    <div className="lg:col-span-3 p-4 flex items-center gap-2">
                      {profile.tcg.covers.slice(0, 4).map((url, idx) => (
                        <SafeIcon
                          key={`${url}-${idx}`}
                          src={url}
                          alt="TCG card cover"
                          fit="cover"
                          className="h-14 w-9 rounded-md bg-[var(--bg-icon-well)] ring-1 ring-[var(--border-hairline)]"
                        />
                      ))}
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* World Exploration Ledger + Oculi */}
            {profile.explorations.length > 0 && (
              <section className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-secondary)]">
                    <Compass aria-hidden="true" className="h-3.5 w-3.5 text-[var(--gi-geo)]" />
                    <span>World exploration</span>
                  </h3>
                  {profile.oculi.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                      {profile.oculi.slice(0, 6).map((o) => (
                        <span key={o.key} className="tabular-nums-ui">
                          {o.label}{" "}
                          <strong className="font-medium text-[var(--text-secondary)]">
                            {o.value}
                          </strong>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div
                  className={cn(
                    "surface-card rounded-xl overflow-hidden grid grid-cols-1 divide-y divide-[var(--border-hairline)]",
                    profile.explorations.length > 1
                      ? "md:grid-cols-2 md:divide-y-0 md:divide-x"
                      : ""
                  )}
                >
                  {(profile.explorations.length > 1 ? [0, 1] : [0]).map((colIdx) => {
                    const half = Math.ceil(profile.explorations.length / 2);
                    const slice =
                      profile.explorations.length === 1
                        ? profile.explorations
                        : colIdx === 0
                        ? profile.explorations.slice(0, half)
                        : profile.explorations.slice(half);
                    return (
                      <div key={colIdx} className="divide-y divide-[var(--border-subtle)]">
                        {slice.map((exp) => {
                          const done = exp.percent >= 99.9;
                          return (
                            <div key={exp.id} className="px-4 py-3 space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  {exp.icon_url && (
                                    <SafeIcon
                                      src={exp.icon_url}
                                      alt=""
                                      surface="dark-glyph"
                                      className="h-6 w-6 shrink-0 rounded"
                                    />
                                  )}
                                  <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                                    {exp.name}
                                  </span>
                                  {exp.level !== null && (
                                    <span className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--text-muted)]">
                                      Rep {exp.level}
                                    </span>
                                  )}
                                </div>
                                <span
                                  className="tabular-nums-ui shrink-0 text-[12px] font-semibold"
                                  style={{
                                    color: done ? "var(--tone-success)" : "var(--gi-geo)",
                                  }}
                                >
                                  {exp.percent.toFixed(exp.percent % 1 === 0 ? 0 : 1)}%
                                </span>
                              </div>
                              <div
                                role="progressbar"
                                aria-label={`${exp.name} exploration`}
                                aria-valuenow={Math.round(exp.percent)}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]"
                              >
                                <div
                                  className="h-full rounded-full transition-[width] duration-300"
                                  style={{
                                    width: `${Math.min(100, exp.percent)}%`,
                                    backgroundColor: done
                                      ? "var(--tone-success)"
                                      : "var(--gi-geo)",
                                  }}
                                />
                              </div>
                              {exp.offerings.length > 0 && (
                                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10.5px] text-[var(--text-muted)]">
                                  {exp.offerings.map((off) => (
                                    <span key={off.name} className="tabular-nums-ui">
                                      {off.name} Lv. {off.level}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </>
        )}
      </ProfileTabPanel>
    </div>
  );
}
