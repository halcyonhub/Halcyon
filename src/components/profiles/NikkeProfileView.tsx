import { useMemo, useState } from "react";
import {
  Building,
  ChevronLeft,
  ChevronRight,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  Shield,
  Users,
} from "lucide-react";
import { cn } from "../../lib/utils";
import {
  fetchNikkeCharacterDetail,
  type NikkeProfile,
  type NikkeUnit,
  type NikkeUnitDetailPatch,
} from "../../lib/tauri";
import { SegmentedControl } from "../SegmentedControl";
import {
  DossierHeaderShell,
  InspectorDrawer,
  PortraitFrame,
  ProfileTabPanel,
  getNikkeManufacturerPalette,
  useTabDirection,
} from "./ProfilePrimitives";

const NIKKE_MANUF_FILTERS = [
  "All",
  "Elysion",
  "Missilis",
  "Tetra",
  "Pilgrim",
  "Abnormal",
] as const;

type NikkeTab = "overview" | "roster";
const NIKKE_TAB_ORDER: readonly NikkeTab[] = ["overview", "roster"];
const ROSTER_PAGE_SIZE = 36;

function formatCompactNum(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 100_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

function mergeDetailPatch(
  unit: NikkeUnit,
  patch: NikkeUnitDetailPatch | undefined
): NikkeUnit {
  if (!patch) return unit;
  return {
    ...unit,
    bond_level: patch.bond_level ?? unit.bond_level,
    skill1_lv: patch.skill1_lv ?? unit.skill1_lv,
    skill2_lv: patch.skill2_lv ?? unit.skill2_lv,
    burst_lv: patch.burst_lv ?? unit.burst_lv,
    cube_name: patch.cube_name ?? unit.cube_name,
    cube_level: patch.cube_level ?? unit.cube_level,
    arena_combat: patch.arena_combat ?? unit.arena_combat,
    arena_cube_name: patch.arena_cube_name ?? unit.arena_cube_name,
    arena_cube_level: patch.arena_cube_level ?? unit.arena_cube_level,
    favorite_item_name: patch.favorite_item_name ?? unit.favorite_item_name,
    favorite_item_rarity: patch.favorite_item_rarity ?? unit.favorite_item_rarity,
    favorite_item_phase: patch.favorite_item_phase ?? unit.favorite_item_phase,
    favorite_item_level: patch.favorite_item_level ?? unit.favorite_item_level,
    equipments: patch.equipments.length > 0 ? patch.equipments : unit.equipments,
    detail_loaded: true,
  };
}

export function NikkeProfileView({ profile }: { profile: NikkeProfile }) {
  const [activeTab, setActiveTab] = useState<NikkeTab>("overview");
  const hasPinnedSquad = (profile.pinned_squad?.length ?? 0) > 0;
  const [squadView, setSquadView] = useState<"pinned" | "top">(
    hasPinnedSquad ? "pinned" : "top"
  );
  const [manufFilter, setManufFilter] = useState<string>("All");
  const [burstFilter, setBurstFilter] = useState<string>("All");
  const [rosterSearch, setRosterSearch] = useState("");
  const [rosterPage, setRosterPage] = useState(0);
  const [selectedCode, setSelectedCode] = useState<number | null>(null);
  const [detailCache, setDetailCache] = useState<Record<number, NikkeUnitDetailPatch>>({});
  const [loadingDetailCode, setLoadingDetailCode] = useState<number | null>(null);
  const [detailErrors, setDetailErrors] = useState<Record<number, string>>({});

  const tabDir = useTabDirection(activeTab, NIKKE_TAB_ORDER);

  const loadUnitDetail = async (code: number) => {
    setLoadingDetailCode(code);
    setDetailErrors((prev) => {
      const next = { ...prev };
      delete next[code];
      return next;
    });
    try {
      const res = await fetchNikkeCharacterDetail(code);
      if (res.detail) {
        setDetailCache((prev) => ({ ...prev, [code]: res.detail! }));
      } else {
        setDetailErrors((prev) => ({
          ...prev,
          [code]: res.error || "Could not load Nikke build details from BlaBlaLink.",
        }));
      }
    } catch (e) {
      setDetailErrors((prev) => ({
        ...prev,
        [code]: e instanceof Error ? e.message : "Failed to fetch Nikke details.",
      }));
    } finally {
      setLoadingDetailCode((cur) => (cur === code ? null : cur));
    }
  };

  const handleSelectUnit = (unit: NikkeUnit) => {
    if (selectedCode === unit.name_code) {
      setSelectedCode(null);
      return;
    }
    setSelectedCode(unit.name_code);
    const alreadyLoaded =
      unit.detail_loaded ||
      Boolean(detailCache[unit.name_code]) ||
      unit.skill1_lv !== null ||
      unit.equipments.length > 0;
    if (!alreadyLoaded) {
      void loadUnitDetail(unit.name_code);
    }
  };

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    return profile.roster.filter((u) => {
      if (
        manufFilter !== "All" &&
        u.manufacturer.toLowerCase() !== manufFilter.toLowerCase()
      ) {
        return false;
      }
      if (burstFilter !== "All" && u.burst !== burstFilter && u.burst !== "All") {
        return false;
      }
      if (
        q &&
        !u.name.toLowerCase().includes(q) &&
        !u.manufacturer.toLowerCase().includes(q) &&
        !(u.weapon_type || "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [profile.roster, manufFilter, burstFilter, rosterSearch]);

  const rosterPageCount = Math.max(
    1,
    Math.ceil(filteredRoster.length / ROSTER_PAGE_SIZE)
  );
  const safeRosterPage = Math.min(rosterPage, rosterPageCount - 1);
  const pagedRoster = filteredRoster.slice(
    safeRosterPage * ROSTER_PAGE_SIZE,
    (safeRosterPage + 1) * ROSTER_PAGE_SIZE
  );

  const displayedSquad = useMemo(() => {
    if (squadView === "pinned" && hasPinnedSquad) {
      return profile.pinned_squad ?? [];
    }
    return profile.top_squad;
  }, [squadView, hasPinnedSquad, profile.pinned_squad, profile.top_squad]);

  const displayedSquadCp =
    squadView === "pinned" && hasPinnedSquad
      ? profile.pinned_combat ?? 0
      : profile.top_combat;

  const selectedUnit: NikkeUnit | null = useMemo(() => {
    if (selectedCode === null) return null;
    const raw =
      profile.roster.find((u) => u.name_code === selectedCode) ??
      profile.pinned_squad?.find((u) => u.name_code === selectedCode) ??
      profile.top_squad.find((u) => u.name_code === selectedCode) ??
      null;
    return raw ? mergeDetailPatch(raw, detailCache[raw.name_code]) : null;
  }, [selectedCode, profile.roster, profile.pinned_squad, profile.top_squad, detailCache]);

  const selectedPal = selectedUnit
    ? getNikkeManufacturerPalette(selectedUnit.manufacturer)
    : getNikkeManufacturerPalette("Tetra");

  const headerStats = [
    { label: "Nikkes", value: profile.nikke_count },
    ...(profile.normal_campaign
      ? [{ label: "Normal", value: profile.normal_campaign }]
      : []),
    ...(profile.hard_campaign
      ? [{ label: "Hard", value: profile.hard_campaign }]
      : []),
    ...(profile.towers?.tribe
      ? [{ label: "Tribe Tower", value: `Floor ${profile.towers.tribe}` }]
      : []),
    ...(profile.costume_count
      ? [{ label: "Outfits", value: profile.costume_count }]
      : []),
  ];

  const currencyCells = useMemo(() => {
    const c = profile.currencies;
    if (!c) return [];
    const totalGems = c.free_gems + c.paid_gems;
    return [
      {
        label: "Gems",
        value: formatCompactNum(totalGems),
        title: `Total: ${totalGems.toLocaleString()} (Free ${c.free_gems.toLocaleString()} · Paid ${c.paid_gems.toLocaleString()})`,
        accent: "var(--nikke-accent)",
      },
      {
        label: "Adv. Vouchers",
        value: c.adv_recruit_vouchers.toLocaleString(),
        title: `Advanced Recruit Vouchers: ${c.adv_recruit_vouchers.toLocaleString()}`,
        accent: "var(--nikke-missilis)",
      },
      {
        label: "Recruit",
        value: c.recruit_vouchers.toLocaleString(),
        title: `Recruit Vouchers: ${c.recruit_vouchers.toLocaleString()}`,
      },
      {
        label: "Gold Mileage",
        value: c.gold_mileage.toLocaleString(),
        title: `Gold Mileage Tickets: ${c.gold_mileage.toLocaleString()}`,
        accent: "var(--tone-warning)",
      },
      {
        label: "Silver Mileage",
        value: c.silver_mileage.toLocaleString(),
        title: `Silver Mileage Tickets: ${c.silver_mileage.toLocaleString()}`,
      },
      {
        label: "Core Dust",
        value: formatCompactNum(c.core_dust),
        title: `Core Dust: ${c.core_dust.toLocaleString()}`,
      },
      {
        label: "Battle Data",
        value: formatCompactNum(c.battle_data),
        title: `Battle Data Sets: ${c.battle_data.toLocaleString()}`,
      },
      {
        label: "Credits",
        value: formatCompactNum(c.credits),
        title: `Credits: ${c.credits.toLocaleString()}`,
      },
    ];
  }, [profile.currencies]);

  const towerCells = useMemo(() => {
    if (!profile.towers) return [];
    return [
      { label: "Tribe", val: profile.towers.tribe, color: "var(--text-primary)" },
      { label: "Elysion", val: profile.towers.elysion, color: "var(--nikke-elysion)" },
      { label: "Missilis", val: profile.towers.missilis, color: "var(--nikke-missilis)" },
      { label: "Tetra", val: profile.towers.tetra, color: "var(--nikke-tetra)" },
      { label: "Pilgrim", val: profile.towers.pilgrim, color: "var(--nikke-pilgrim)" },
    ].filter((t): t is { label: string; val: number; color: string } => t.val !== null);
  }, [profile.towers]);

  const hasOverclockScores = Boolean(
    profile.sim_overclock &&
      (profile.sim_overclock.current_sub_season > 0 ||
        profile.sim_overclock.latest_season > 0 ||
        profile.sim_overclock.all_time_best > 0)
  );

  const hasHeaderRightMetrics =
    profile.synchro_level > 0 || profile.top_combat > 0 || profile.outpost_level > 0;

  const isSelectedLoading =
    selectedUnit !== null && loadingDetailCode === selectedUnit.name_code;
  const selectedError =
    selectedUnit !== null ? detailErrors[selectedUnit.name_code] : undefined;

  const renderUnitInspector = () => (
    <InspectorDrawer
      open={Boolean(selectedUnit)}
      title={selectedUnit?.name ?? ""}
      subtitle={
        selectedUnit
          ? [
              selectedUnit.manufacturer,
              selectedUnit.element,
              selectedUnit.weapon_type,
              selectedUnit.class_name,
            ]
              .filter(Boolean)
              .join(" · ")
          : undefined
      }
      avatarSrc={selectedUnit?.avatar_url}
      avatarFallbackSrc={selectedUnit?.portrait_url}
      accentColor={selectedPal.cssVar}
      badge={
        selectedUnit && (
          <>
            {selectedUnit.burst && (
              <span className="tabular-nums-ui rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--text-primary)]">
                Burst {selectedUnit.burst}
              </span>
            )}
            <span className="tabular-nums-ui rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
              CP {selectedUnit.combat.toLocaleString()}
            </span>
          </>
        )
      }
      onClose={() => setSelectedCode(null)}
    >
      {selectedUnit && (
        <div>
          {isSelectedLoading && (
            <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-4 py-2 text-[11.5px] text-[var(--text-muted)]">
              <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
              <span>Loading skills, Overload lines &amp; Arena setup from BlaBlaLink…</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
            <div className="lg:col-span-5 p-4 space-y-3">
              <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                Tactical profile
              </div>
              <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)] text-[12px]">
                <div className="flex justify-between gap-2 py-2">
                  <span className="text-[var(--text-muted)]">Level</span>
                  <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                    Lv. {selectedUnit.level}
                  </span>
                </div>
                <div className="flex justify-between gap-2 py-2">
                  <span className="text-[var(--text-muted)]">Limit Break</span>
                  <span
                    className="tabular-nums-ui font-medium"
                    style={{ color: selectedPal.cssVar }}
                  >
                    ★{selectedUnit.limit_break}
                    {selectedUnit.core_level > 0
                      ? ` · Core +${selectedUnit.core_level}`
                      : ""}
                  </span>
                </div>
                {selectedUnit.equipped_costume && (
                  <div className="flex justify-between gap-3 py-2">
                    <span className="shrink-0 text-[var(--text-muted)]">Outfit</span>
                    <span className="text-right font-medium text-[var(--text-primary)] truncate">
                      {selectedUnit.equipped_costume}
                    </span>
                  </div>
                )}
                {selectedUnit.bond_level !== null && (
                  <div className="flex justify-between gap-2 py-2">
                    <span className="text-[var(--text-muted)]">Bond rank</span>
                    <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                      Rank {selectedUnit.bond_level}
                    </span>
                  </div>
                )}
                {selectedUnit.cube_name && (
                  <div className="flex justify-between gap-3 py-2">
                    <span className="shrink-0 text-[var(--text-muted)]">Harmony Cube</span>
                    <span className="tabular-nums-ui text-right font-medium text-[var(--text-primary)] truncate">
                      {selectedUnit.cube_name}
                      {selectedUnit.cube_level ? ` Lv. ${selectedUnit.cube_level}` : ""}
                    </span>
                  </div>
                )}
                {selectedUnit.arena_combat != null && selectedUnit.arena_combat > 0 && (
                  <div className="flex justify-between gap-2 py-2">
                    <span className="text-[var(--text-muted)]">Arena CP</span>
                    <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                      {selectedUnit.arena_combat.toLocaleString()}
                    </span>
                  </div>
                )}
                {selectedUnit.arena_cube_name && (
                  <div className="flex justify-between gap-3 py-2">
                    <span className="shrink-0 text-[var(--text-muted)]">Arena Cube</span>
                    <span className="tabular-nums-ui text-right font-medium text-[var(--text-secondary)] truncate">
                      {selectedUnit.arena_cube_name}
                      {selectedUnit.arena_cube_level
                        ? ` Lv. ${selectedUnit.arena_cube_level}`
                        : ""}
                    </span>
                  </div>
                )}
                {(selectedUnit.favorite_item_name ||
                  selectedUnit.favorite_item_phase ||
                  selectedUnit.favorite_item_level !== null) && (
                  <div className="flex justify-between gap-3 py-2">
                    <span className="shrink-0 text-[var(--text-muted)]">
                      {selectedUnit.favorite_item_phase
                        ? "Favorite item"
                        : "Collection doll"}
                    </span>
                    <span className="tabular-nums-ui text-right font-medium text-[var(--nikke-missilis)] truncate">
                      {selectedUnit.favorite_item_name || "Collection item"}
                      {selectedUnit.favorite_item_rarity
                        ? ` (${selectedUnit.favorite_item_rarity})`
                        : ""}
                      {selectedUnit.favorite_item_phase
                        ? ` · Phase ${selectedUnit.favorite_item_phase}`
                        : ""}
                      {selectedUnit.favorite_item_level !== null
                        ? ` · Lv. ${selectedUnit.favorite_item_level}`
                        : ""}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-7 p-4 space-y-4">
              {isSelectedLoading ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="skeleton-box h-14 rounded-lg" />
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {[0, 1, 2, 3].map((i) => (
                      <div key={i} className="skeleton-box h-20 rounded-lg" />
                    ))}
                  </div>
                </div>
              ) : selectedError ? (
                <div className="surface-strip flex items-center justify-between gap-3 rounded-lg px-3.5 py-3 text-[12px] text-[var(--text-muted)]">
                  <span>{selectedError}</span>
                  <button
                    type="button"
                    onClick={() => void loadUnitDetail(selectedUnit.name_code)}
                    className="btn-press inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <RefreshCw aria-hidden="true" className="h-3 w-3" />
                    <span>Retry</span>
                  </button>
                </div>
              ) : (
                <>
                  {(selectedUnit.skill1_lv !== null ||
                    selectedUnit.skill2_lv !== null ||
                    selectedUnit.burst_lv !== null) && (
                    <div className="space-y-1.5">
                      <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                        Skills
                      </div>
                      <div className="grid grid-cols-3 divide-x divide-[var(--border-subtle)] rounded-lg bg-[var(--bg-recessed)] overflow-hidden">
                        {[
                          { label: "Skill 1", lv: selectedUnit.skill1_lv },
                          { label: "Skill 2", lv: selectedUnit.skill2_lv },
                          { label: "Burst", lv: selectedUnit.burst_lv },
                        ].map((sk) => (
                          <div key={sk.label} className="px-3 py-2">
                            <div className="text-[10.5px] text-[var(--text-muted)]">
                              {sk.label}
                            </div>
                            <div className="tabular-nums-ui mt-0.5 text-[14px] font-semibold text-[var(--text-primary)]">
                              {sk.lv !== null ? `Lv. ${sk.lv}` : "—"}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {selectedUnit.equipments.length > 0 ? (
                    <div className="space-y-1.5">
                      <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                        Equipment &amp; Overload
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {selectedUnit.equipments.map((eq) => (
                          <div
                            key={eq.slot}
                            className="rounded-lg bg-[var(--bg-recessed)] p-2.5 space-y-1"
                          >
                            <div className="flex items-center justify-between text-[11.5px]">
                              <span className="font-medium text-[var(--text-primary)]">
                                {eq.slot}
                              </span>
                              <span
                                className={cn(
                                  "tabular-nums-ui rounded px-1.5 py-0.5 text-[10px] font-semibold",
                                  eq.is_overload
                                    ? "bg-[var(--nikke-accent)]/18 text-[var(--nikke-accent)]"
                                    : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                                )}
                              >
                                {eq.is_overload ? "OL" : `T${eq.tier}`} +{eq.level}
                              </span>
                            </div>
                            {eq.effects.length > 0 && (
                              <div className="space-y-0.5 text-[10.5px]">
                                {eq.effects.map((ef, i) => {
                                  const lv = eq.effect_levels?.[i] ?? 0;
                                  const isMax = lv >= 15;
                                  const isBlue = lv >= 11 && lv < 15;
                                  return (
                                    <div
                                      key={i}
                                      className={cn(
                                        "flex items-center justify-between gap-2 tabular-nums-ui",
                                        isMax
                                          ? "font-medium text-[var(--nikke-missilis)]"
                                          : isBlue
                                          ? "text-[var(--nikke-elysion)]"
                                          : "text-[var(--text-muted)]"
                                      )}
                                    >
                                      <span className="truncate">{ef}</span>
                                      {lv > 0 && (
                                        <span
                                          className={cn(
                                            "shrink-0 rounded px-1 text-[9.5px]",
                                            isMax
                                              ? "bg-[var(--nikke-missilis)]/18 text-[var(--nikke-missilis)]"
                                              : isBlue
                                              ? "bg-[var(--nikke-elysion)]/16 text-[var(--nikke-elysion)]"
                                              : "text-[var(--text-muted)]"
                                          )}
                                        >
                                          T{lv}
                                        </span>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-lg bg-[var(--bg-recessed)] px-3.5 py-3 text-[12px] text-[var(--text-muted)]">
                      No equipment equipped on this Nikke.
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </InspectorDrawer>
  );

  const recycleManufacturers = useMemo(() => {
    const r = profile.recycle_room;
    if (!r) return [];
    const list = [
      { label: "Elysion", val: r.elysion ?? 0, color: "var(--nikke-elysion)" },
      { label: "Missilis", val: r.missilis ?? 0, color: "var(--nikke-missilis)" },
      { label: "Tetra", val: r.tetra ?? 0, color: "var(--nikke-tetra)" },
      { label: "Pilgrim", val: r.pilgrim ?? 0, color: "var(--nikke-pilgrim)" },
      { label: "Abnormal", val: r.abnormal ?? 0, color: "var(--nikke-abnormal)" },
    ];
    return list.some((m) => m.val > 0) ? list : [];
  }, [profile.recycle_room]);

  const hasProgressionSection = Boolean(
    towerCells.length > 0 ||
      profile.recycle_room ||
      profile.sim_overclock ||
      profile.outpost_details
  );

  return (
    <div className="mt-4 space-y-5">
      {/* 1. Ark Commander Tactical File Header */}
      <DossierHeaderShell
        name={profile.nickname}
        uid={profile.game_uid}
        avatarUrl={profile.avatar_url || profile.top_squad[0]?.avatar_url}
        avatarFallbackSrc={profile.top_squad[0]?.avatar_url}
        avatarFallback="NK"
        accentColor="var(--nikke-accent)"
        badges={
          <>
            <span className="tabular-nums-ui rounded-md bg-[var(--nikke-accent)]/16 px-2 py-0.5 text-[11px] font-medium text-[var(--nikke-accent)]">
              Commander Lv. {profile.commander_level}
            </span>
            {profile.union_name && (
              <span className="rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                {profile.union_name}
                {profile.union_level ? ` · Lv. ${profile.union_level}` : ""}
              </span>
            )}
          </>
        }
        meta={[{ label: "Server", value: profile.server_name }]}
        rightSlot={
          hasHeaderRightMetrics ? (
            <div className="tabular-nums-ui flex items-center divide-x divide-[var(--border-hairline)] rounded-lg bg-[var(--bg-recessed)]">
              {profile.synchro_level > 0 && (
                <div className="px-3 py-1.5 text-right">
                  <div className="text-[10px] text-[var(--text-muted)]">Synchro</div>
                  <div className="font-display text-[15px] font-semibold leading-tight text-[var(--nikke-missilis)]">
                    Lv. {profile.synchro_level}
                  </div>
                </div>
              )}
              {profile.top_combat > 0 && (
                <div className="px-3 py-1.5 text-right">
                  <div className="text-[10px] text-[var(--text-muted)]">Top 5 CP</div>
                  <div className="font-display text-[15px] font-semibold leading-tight text-[var(--text-primary)]">
                    {profile.top_combat.toLocaleString()}
                  </div>
                </div>
              )}
              {profile.outpost_level > 0 && (
                <div className="px-3 py-1.5 text-right">
                  <div className="text-[10px] text-[var(--text-muted)]">Outpost</div>
                  <div className="font-display text-[15px] font-semibold leading-tight text-[var(--text-secondary)]">
                    Lv. {profile.outpost_level}
                  </div>
                </div>
              )}
            </div>
          ) : undefined
        }
        stats={headerStats}
      />

      {/* Profile Sub-navigation */}
      {profile.roster.length > 0 && (
        <SegmentedControl
          variant="underline"
          accentColor="var(--nikke-accent)"
          value={activeTab}
          options={[
            { id: "overview", label: "Summary" },
            { id: "roster", label: `Roster (${profile.roster.length})` },
          ]}
          onChange={(next) => {
            setActiveTab(next);
            setSelectedCode(null);
          }}
        />
      )}

      <ProfileTabPanel tabKey={activeTab} direction={tabDir} className="space-y-6">
        {activeTab === "overview" && (
          <>
            {/* Account Currencies Strip (gap-px prevents stray borders at every breakpoint) */}
            {currencyCells.length > 0 && (
              <section className="surface-strip rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-px bg-[var(--border-hairline)]">
                {currencyCells.map((cell) => (
                  <div
                    key={cell.label}
                    title={cell.title}
                    className="bg-[var(--bg-sidebar)] px-3 py-2.5 min-w-0"
                  >
                    <div className="text-[10px] text-[var(--text-muted)] truncate">
                      {cell.label}
                    </div>
                    <div
                      className="tabular-nums-ui mt-0.5 text-[13px] font-semibold truncate"
                      style={{ color: cell.accent ?? "var(--text-primary)" }}
                    >
                      {cell.value}
                    </div>
                  </div>
                ))}
              </section>
            )}

            {/* Ark Progression, Sim Room Overclock, Outpost & Recycling Room */}
            {hasProgressionSection && (
              <section className="surface-card rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
                {/* Left (7): Towers + Sim Overclock + Outpost */}
                <div
                  className={cn(
                    "divide-y divide-[var(--border-hairline)]",
                    profile.recycle_room ? "lg:col-span-7" : "lg:col-span-12"
                  )}
                >
                  {towerCells.length > 0 && (
                    <div className="p-4 space-y-2.5">
                      <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]">
                        <Building aria-hidden="true" className="h-3.5 w-3.5 text-[var(--nikke-accent)]" />
                        <span>Tribe &amp; Manufacturer Towers</span>
                      </div>
                      <div
                        className={cn(
                          "grid gap-px rounded-lg bg-[var(--border-subtle)] overflow-hidden",
                          towerCells.length >= 5
                            ? "grid-cols-2 sm:grid-cols-5"
                            : towerCells.length === 4
                            ? "grid-cols-2 sm:grid-cols-4"
                            : "grid-cols-2 sm:grid-cols-3"
                        )}
                      >
                        {towerCells.map((t) => (
                          <div key={t.label} className="bg-[var(--bg-recessed)] px-3 py-2">
                            <div className="text-[10.5px] text-[var(--text-muted)]">
                              {t.label}
                            </div>
                            <div
                              className="font-display tabular-nums-ui mt-0.5 text-[16px] font-semibold"
                              style={{ color: t.color }}
                            >
                              F{t.val}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {profile.sim_overclock && (
                    <div className="p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]">
                          <Shield aria-hidden="true" className="h-3.5 w-3.5 text-[var(--nikke-elysion)]" />
                          <span>Simulation Room Overclock</span>
                        </span>
                        {!hasOverclockScores && (
                          <span className="text-[11.5px] text-[var(--text-muted)]">
                            No Overclock clears recorded yet
                          </span>
                        )}
                      </div>
                      {hasOverclockScores && (
                        <div className="grid grid-cols-3 divide-x divide-[var(--border-subtle)] rounded-lg bg-[var(--bg-recessed)] overflow-hidden">
                          {[
                            {
                              label: "Current cycle",
                              val: profile.sim_overclock.current_sub_season,
                              accent: "var(--nikke-elysion)",
                            },
                            {
                              label: "Latest season",
                              val: profile.sim_overclock.latest_season,
                            },
                            {
                              label: "All-time best",
                              val: profile.sim_overclock.all_time_best,
                              accent: "var(--nikke-missilis)",
                            },
                          ].map((row) => (
                            <div key={row.label} className="px-3 py-2">
                              <div className="text-[10px] text-[var(--text-muted)] truncate">
                                {row.label}
                              </div>
                              <div
                                className="tabular-nums-ui mt-0.5 text-[13.5px] font-semibold"
                                style={{
                                  color:
                                    row.val > 0
                                      ? row.accent ?? "var(--text-primary)"
                                      : "var(--text-muted)",
                                }}
                              >
                                {row.val > 0 ? `Ratio ${row.val}` : "Not cleared"}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {profile.outpost_details && (
                    <div className="p-4 space-y-2">
                      <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                        Outpost facilities
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1.5 text-[11.5px]">
                        {[
                          {
                            label: "Infra Core",
                            val: `Stage ${profile.outpost_details.infra_core_level}`,
                          },
                          {
                            label: "Synchro slots",
                            val: `${profile.outpost_details.synchro_slots_used} filled`,
                          },
                          {
                            label: "Tactics Academy",
                            val: `${profile.outpost_details.tactic_academy_class}-${profile.outpost_details.tactic_academy_lesson}`,
                          },
                          {
                            label: "Jukebox tracks",
                            val: profile.outpost_details.jukebox_count.toLocaleString(),
                          },
                          {
                            label: "Lost Relics",
                            val: profile.outpost_details.lost_relics_total.toLocaleString(),
                          },
                        ].map((item) => (
                          <div
                            key={item.label}
                            className="flex items-baseline justify-between gap-2 border-b border-[var(--border-subtle)] py-1"
                          >
                            <span className="text-[var(--text-muted)] truncate">
                              {item.label}
                            </span>
                            <span className="tabular-nums-ui shrink-0 font-medium text-[var(--text-primary)]">
                              {item.val}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Right (5): Recycling Room (Core/Class + 5 Manufacturers) */}
                {profile.recycle_room && (
                  <div
                    className={cn(
                      "p-4 space-y-3.5",
                      towerCells.length > 0 || profile.sim_overclock || profile.outpost_details
                        ? "lg:col-span-5"
                        : "lg:col-span-12"
                    )}
                  >
                    <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]">
                      <Layers aria-hidden="true" className="h-3.5 w-3.5 text-[var(--nikke-missilis)]" />
                      <span>Recycling Room</span>
                    </div>

                    <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11.5px]">
                      {[
                        { label: "General", val: profile.recycle_room.general },
                        { label: "Attacker", val: profile.recycle_room.attacker },
                        { label: "Defender", val: profile.recycle_room.defender },
                        { label: "Supporter", val: profile.recycle_room.supporter },
                      ].map((r) => (
                        <div
                          key={r.label}
                          className="flex items-baseline justify-between gap-2 border-b border-[var(--border-subtle)] py-1.5"
                        >
                          <span className="text-[var(--text-muted)]">{r.label}</span>
                          <span className="tabular-nums-ui font-semibold text-[var(--text-primary)]">
                            Lv. {r.val}
                          </span>
                        </div>
                      ))}
                    </div>

                    {recycleManufacturers.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <div className="text-[11px] font-medium text-[var(--text-muted)]">
                          Manufacturer research
                        </div>
                        <div className="divide-y divide-[var(--border-subtle)] text-[11.5px]">
                          {recycleManufacturers.map((m) => (
                            <div
                              key={m.label}
                              className="flex items-center justify-between gap-2 py-1.5 first:pt-0.5 last:pb-0"
                            >
                              <span className="flex items-center gap-2 text-[var(--text-secondary)]">
                                <span
                                  aria-hidden="true"
                                  className="h-1.5 w-1.5 rounded-full"
                                  style={{ backgroundColor: m.color }}
                                />
                                <span>{m.label}</span>
                              </span>
                              <span className="tabular-nums-ui font-semibold text-[var(--text-primary)]">
                                Lv. {m.val}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* Squad Showcase (Pinned Profile Squad / Top 5 CP) */}
            {displayedSquad.length > 0 && (
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-baseline gap-2.5">
                    <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
                      {squadView === "pinned" && hasPinnedSquad
                        ? "Pinned squad"
                        : "Top 5 squad"}
                    </h3>
                    {displayedSquadCp > 0 && (
                      <span className="tabular-nums-ui text-[11.5px] font-medium text-[var(--text-muted)]">
                        {displayedSquadCp.toLocaleString()} CP
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    {hasPinnedSquad && (
                      <SegmentedControl
                        value={squadView}
                        options={[
                          { id: "pinned", label: "Pinned squad" },
                          { id: "top", label: "Top 5 CP" },
                        ]}
                        onChange={(next) => setSquadView(next)}
                      />
                    )}
                    {profile.roster.length > 5 && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab("roster");
                          setSelectedCode(null);
                        }}
                        className="btn-press text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        View all {profile.roster.length}
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-2.5">
                  {displayedSquad.map((u) => {
                    const pal = getNikkeManufacturerPalette(u.manufacturer);
                    const isSelected = selectedCode === u.name_code;
                    return (
                      <button
                        key={u.name_code}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => handleSelectUnit(u)}
                        style={
                          isSelected
                            ? { boxShadow: `inset 0 0 0 1.5px ${pal.cssVar}` }
                            : undefined
                        }
                        className="surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl text-left transition-[border-color,background-color,box-shadow] duration-150 hover:border-[var(--border-strong)]"
                      >
                        <div className="relative h-[152px] w-full overflow-hidden bg-[#131215]">
                          <span
                            aria-hidden="true"
                            className="absolute inset-x-0 top-0 z-10 h-[2px]"
                            style={{ backgroundColor: pal.bright }}
                          />
                          <PortraitFrame
                            src={u.portrait_url || u.avatar_url}
                            fallbackSrc={u.avatar_url}
                            alt={u.name}
                            variant="bust"
                            accentColor={pal.bright}
                            hoverScale
                            className="h-full w-full"
                          />
                          {u.burst && (
                            <span className="tabular-nums-ui absolute left-2 top-2 z-10 rounded bg-[#131215]/82 px-1.5 py-0.5 text-[10px] font-semibold text-[#ece7df] ring-1 ring-white/10">
                              B{u.burst}
                            </span>
                          )}
                          <div className="absolute inset-x-2.5 bottom-2 z-10">
                            <div className="text-[13px] font-medium leading-tight text-[#ece7df] truncate">
                              {u.name}
                            </div>
                            <div className="tabular-nums-ui mt-0.5 flex items-center justify-between text-[10.5px]">
                              <span style={{ color: pal.bright }}>
                                {"★".repeat(Math.min(3, Math.max(0, u.limit_break)))}
                                {u.core_level > 0 ? ` +${u.core_level}` : ""}
                              </span>
                              <span className="text-[#c5beb4]">
                                {u.combat.toLocaleString()}
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-1.5 border-t border-[var(--border-hairline)] px-2.5 py-1.5 text-[10.5px]">
                          <span style={{ color: pal.cssVar }} className="truncate">
                            {u.manufacturer}
                          </span>
                          <span className="tabular-nums-ui shrink-0 text-[var(--text-muted)]">
                            Lv. {u.level}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {renderUnitInspector()}
              </section>
            )}
          </>
        )}

        {activeTab === "roster" && (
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
                  onChange={(e) => {
                    setRosterSearch(e.target.value);
                    setRosterPage(0);
                  }}
                  placeholder="Search Nikkes…"
                  aria-label="Search Nikke roster"
                  className="h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] pl-8 pr-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] focus:border-[var(--border-strong)]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {NIKKE_MANUF_FILTERS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={manufFilter === m}
                      onClick={() => {
                        setManufFilter(m);
                        setRosterPage(0);
                      }}
                      className={cn(
                        "btn-press rounded-md px-2 py-1 text-[11px]",
                        manufFilter === m
                          ? "bg-[var(--bg-hover)] font-medium text-[var(--text-primary)]"
                          : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                      )}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1 sm:border-l sm:border-[var(--border-hairline)] sm:pl-2">
                  {["All", "I", "II", "III"].map((b) => (
                    <button
                      key={b}
                      type="button"
                      aria-pressed={burstFilter === b}
                      onClick={() => {
                        setBurstFilter(b);
                        setRosterPage(0);
                      }}
                      className={cn(
                        "btn-press tabular-nums-ui rounded-md px-1.5 py-1 text-[10.5px]",
                        burstFilter === b
                          ? "bg-[var(--bg-hover)] font-semibold text-[var(--text-primary)]"
                          : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]"
                      )}
                    >
                      {b === "All" ? "All" : `B${b}`}
                    </button>
                  ))}
                </div>
                <span className="tabular-nums-ui flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                  <Users aria-hidden="true" className="h-3 w-3" />
                  {filteredRoster.length} of {profile.roster.length}
                </span>
              </div>
            </div>

            {renderUnitInspector()}

            {pagedRoster.length > 0 ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                  {pagedRoster.map((u) => {
                    const pal = getNikkeManufacturerPalette(u.manufacturer);
                    const isSelected = selectedCode === u.name_code;
                    return (
                      <button
                        key={u.name_code}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => handleSelectUnit(u)}
                        style={
                          isSelected
                            ? { boxShadow: `inset 0 0 0 1.5px ${pal.cssVar}` }
                            : undefined
                        }
                        className="surface-card btn-press flex items-center gap-2.5 rounded-lg p-2 text-left hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
                      >
                        <PortraitFrame
                          src={u.avatar_url}
                          fallbackSrc={u.portrait_url}
                          alt={u.name}
                          variant="avatar"
                          isCroppedFace
                          accentColor={pal.cssVar}
                          className="h-10 w-10 shrink-0 rounded-lg"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-1">
                            <span className="text-[12px] font-medium text-[var(--text-primary)] truncate">
                              {u.name}
                            </span>
                            {u.burst && (
                              <span className="tabular-nums-ui shrink-0 text-[10px] text-[var(--text-muted)]">
                                B{u.burst}
                              </span>
                            )}
                          </div>
                          <div className="tabular-nums-ui mt-0.5 flex items-center justify-between gap-1 text-[10.5px]">
                            <span style={{ color: pal.cssVar }} className="truncate">
                              {u.manufacturer}
                            </span>
                            <span className="shrink-0 text-[var(--text-secondary)]">
                              {u.combat.toLocaleString()}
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
                        filteredRoster.length
                      )}{" "}
                      of {filteredRoster.length}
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
                <span>No Nikkes match the active filters.</span>
                <button
                  type="button"
                  onClick={() => {
                    setManufFilter("All");
                    setBurstFilter("All");
                    setRosterSearch("");
                    setRosterPage(0);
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
