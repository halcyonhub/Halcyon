import { useEffect, useMemo, useState } from "react";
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
} from "lucide-react";
import { cn } from "../../lib/utils";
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

const ROSTER_PAGE_SIZE = 36;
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

function depotRarityAccent(rarity: number): string {
  if (rarity >= 5) return "var(--ak-6star)";
  if (rarity === 4) return "var(--ak-5star)";
  if (rarity === 3) return "var(--ak-4star)";
  return "var(--border-strong)";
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

  // Live clock for Recruitment / Mastery / Drones
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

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

  const hasActiveTimers = useMemo(() => {
    const recruiting = recruitSlots.some(
      (s) => s.state === "recruiting" && s.finish_ts > nowSec
    );
    const trainingActive =
      training?.state === "training" && training.finish_ts > nowSec;
    const dronesRegen =
      profile.base &&
      (profile.base.drones_max ?? 0) > 0 &&
      (profile.base.drones_full_ts ?? 0) > nowSec;
    return Boolean(recruiting || trainingActive || dronesRegen);
  }, [recruitSlots, training, profile.base, nowSec]);

  useEffect(() => {
    if (activeTab !== "base" && activeTab !== "overview") return;
    setNowSec(Math.floor(Date.now() / 1000));
    if (!hasActiveTimers) return;
    const id = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeTab, hasActiveTimers]);

  // Live Drones calculation
  const liveDrones = useMemo(() => {
    const b = profile.base;
    if (!b || !b.drones_max) return null;
    const max = b.drones_max;
    const baseVal = b.drones_base_value ?? b.drones_current ?? 0;
    const lastTs = b.drones_last_update_ts ?? 0;
    const regenSec = b.drones_regen_sec ?? 360;
    let current = b.drones_current ?? baseVal;
    if (lastTs > 0 && regenSec > 0 && nowSec > lastTs) {
      current = Math.min(max, baseVal + Math.floor((nowSec - lastTs) / regenSec));
    }
    const fullEta =
      b.drones_full_ts && b.drones_full_ts > nowSec
        ? b.drones_full_ts - nowSec
        : 0;
    return { current, max, fullEta };
  }, [profile.base, nowSec]);

  // Recruitment actionable signals
  const recruitSummary = useMemo(() => {
    let topOp = false;
    let seniorOp = false;
    let readyCount = 0;
    let activeCount = 0;
    for (const s of recruitSlots) {
      if (s.has_top_operator) topOp = true;
      if (s.has_senior_operator) seniorOp = true;
      const isReady =
        s.state === "ready" ||
        (s.state === "recruiting" && s.finish_ts > 0 && s.finish_ts <= nowSec);
      if (isReady) readyCount += 1;
      else if (s.state === "recruiting") activeCount += 1;
    }
    return { topOp, seniorOp, readyCount, activeCount };
  }, [recruitSlots, nowSec]);

  const baseBadge = recruitSummary.topOp
    ? "Top Op"
    : recruitSummary.seniorOp
    ? "Senior Op"
    : recruitSummary.readyCount > 0
    ? `${recruitSummary.readyCount} ready`
    : undefined;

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
              selectedOp.sub_profession ? ` · ${selectedOp.sub_profession}` : ""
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
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
          <div className="lg:col-span-5 p-4 space-y-3">
            <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
              Service file
            </div>
            <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)] text-[12px]">
              <div className="flex justify-between gap-2 py-2">
                <span className="text-[var(--text-muted)]">Promotion</span>
                <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                  Elite {selectedOp.evolve_phase} (Lv. {selectedOp.level})
                </span>
              </div>
              <div className="flex justify-between gap-2 py-2">
                <span className="text-[var(--text-muted)]">Trust</span>
                <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                  {selectedOp.trust_pct}%
                </span>
              </div>
              <div className="flex justify-between gap-2 py-2">
                <span className="text-[var(--text-muted)]">Base skill level</span>
                <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                  Lv. {selectedOp.main_skill_lvl}
                </span>
              </div>
              {selectedOp.current_equip && (
                <div className="flex justify-between gap-3 py-2">
                  <span className="shrink-0 text-[var(--text-muted)]">Module</span>
                  <span className="text-right font-medium text-[var(--ak-prts)] truncate">
                    {selectedOp.module_code ? `${selectedOp.module_code} · ` : ""}
                    {selectedOp.module_name || "Equipped"}
                    <span className="tabular-nums-ui ml-1 text-[11px] text-[var(--text-secondary)]">
                      Stg. {selectedOp.equip_level ?? 1}
                    </span>
                  </span>
                </div>
              )}
              {selectedOp.skin_name && (
                <div className="flex justify-between gap-3 py-2">
                  <span className="shrink-0 text-[var(--text-muted)]">Outfit</span>
                  <span className="text-right text-[var(--text-primary)] truncate">
                    {selectedOp.skin_name}
                    {selectedOp.skin_group && (
                      <span className="ml-1 text-[11px] text-[var(--text-muted)]">
                        · {selectedOp.skin_group}
                      </span>
                    )}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 p-4 space-y-3">
            <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
              Skill masteries
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {selectedOp.skills.map((sk) => {
                const isDefault = sk.index - 1 === selectedOp.default_skill_index;
                return (
                  <div
                    key={sk.skill_id}
                    className={cn(
                      "rounded-lg p-3 space-y-1",
                      isDefault
                        ? "bg-[var(--ak-prts)]/10 ring-1 ring-[var(--ak-prts)]/35"
                        : "bg-[var(--bg-recessed)]"
                    )}
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="tabular-nums-ui text-[var(--text-muted)]">
                        Skill {sk.index}
                      </span>
                      {isDefault && (
                        <span className="text-[10px] font-medium text-[var(--ak-prts)]">
                          Equipped
                        </span>
                      )}
                    </div>
                    <div className="tabular-nums-ui text-[15px] font-semibold text-[var(--text-primary)]">
                      {sk.specialize_level > 0
                        ? `M${sk.specialize_level}`
                        : `Rank ${selectedOp.main_skill_lvl}`}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </InspectorDrawer>
  );

  const renderRecruitSlotCard = (slot: ArknightsRecruitSlot) => {
    const isReady =
      slot.state === "ready" ||
      (slot.state === "recruiting" && slot.finish_ts > 0 && slot.finish_ts <= nowSec);
    const remaining =
      slot.state === "recruiting" && slot.finish_ts > nowSec
        ? slot.finish_ts - nowSec
        : 0;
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
                      <div
                        className={cn(
                          "tabular-nums-ui mt-0.5 text-[13px] font-medium truncate",
                          recruitSummary.topOp
                            ? "text-[var(--ak-6star)]"
                            : recruitSummary.seniorOp
                            ? "text-[var(--ak-5star)]"
                            : recruitSummary.readyCount > 0
                            ? "text-[var(--tone-success)]"
                            : "text-[var(--text-primary)]"
                        )}
                      >
                        {recruitSummary.topOp
                          ? "Top Operator waiting"
                          : recruitSummary.seniorOp
                          ? "Senior Operator waiting"
                          : recruitSummary.readyCount > 0
                          ? `${recruitSummary.readyCount} ready to hire`
                          : `${recruitSummary.activeCount}/${recruitSlots.length} active`}
                      </div>
                    </div>

                    <div className="bg-[var(--bg-sidebar)] px-3.5 py-2.5">
                      <div className="text-[10.5px] text-[var(--text-muted)]">
                        RIIC Drones
                      </div>
                      <div className="tabular-nums-ui mt-0.5 text-[13px] font-medium text-[var(--text-primary)]">
                        {liveDrones ? `${liveDrones.current}/${liveDrones.max}` : "—"}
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

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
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
                        style={
                          isSelected
                            ? { boxShadow: `inset 0 0 0 1.5px ${pal.cssVar}` }
                            : undefined
                        }
                        className="surface-card btn-press group relative overflow-hidden rounded-xl text-left transition-[border-color,background-color,box-shadow] duration-150 hover:border-[var(--border-strong)]"
                      >
                        <div className="relative flex min-h-[116px] items-stretch">
                          <div className="relative z-10 flex flex-1 flex-col justify-between p-3.5 max-w-[66%]">
                            <div className="flex items-center gap-1.5 text-[10.5px]">
                              <span
                                className="tabular-nums-ui font-semibold"
                                style={{ color: pal.cssVar }}
                              >
                                E{op.evolve_phase}
                              </span>
                              <span className="tabular-nums-ui text-[var(--text-secondary)]">
                                Lv. {op.level}
                              </span>
                              <span className="text-[var(--text-muted)] truncate">
                                {op.profession}
                              </span>
                            </div>
                            <div className="mt-2">
                              <div className="font-display text-[17px] font-semibold leading-tight text-[var(--text-primary)] truncate">
                                {op.name}
                              </div>
                              <div className="mt-1.5">
                                <ProgressionPips
                                  count={op.potential_rank + 1}
                                  max={6}
                                  shape="bar"
                                  color={pal.cssVar}
                                  label={`P${op.potential_rank + 1}`}
                                  compact
                                />
                              </div>
                            </div>
                          </div>
                          <PortraitFrame
                            src={op.portrait_url || op.avatar_url}
                            fallbackSrc={op.avatar_url}
                            alt={op.name}
                            variant="splash"
                            focalPosition={op.portrait_url ? "50% 22%" : "50% 50%"}
                            accentColor={pal.bright}
                            hoverScale
                            className="absolute inset-y-0 right-0 w-[54%]"
                          />
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-y-0 left-0 w-[64%] bg-gradient-to-r from-[var(--bg-surface)] via-[var(--bg-surface)]/85 to-transparent"
                          />
                        </div>
                        <div className="tabular-nums-ui flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-3.5 py-2 text-[11px] text-[var(--text-muted)]">
                          <span>
                            {activeSkill
                              ? `S${activeSkill.index} ${
                                  activeSkill.specialize_level > 0
                                    ? `M${activeSkill.specialize_level}`
                                    : `Lv. ${op.main_skill_lvl}`
                                }`
                              : `Skill Lv. ${op.main_skill_lvl}`}
                          </span>
                          <div className="flex items-center gap-2 min-w-0">
                            {op.equip_level != null && op.equip_level > 0 && (
                              <span className="tabular-nums-ui font-medium text-[10.5px] text-[var(--ak-prts)] truncate">
                                {op.module_code || "MOD"} Stg. {op.equip_level}
                              </span>
                            )}
                            <span className="shrink-0">Trust {op.trust_pct}%</span>
                          </div>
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

              {/* Integrated Strategies Ledger (gap-px prevents broken dividers on 2-col wrap) */}
              {profile.integrated_strategies.length > 0 && (
                <div className="surface-card rounded-xl overflow-hidden grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px bg-[var(--border-hairline)]">
                  {profile.integrated_strategies.map((theme) => (
                    <div
                      key={theme.theme_id}
                      className="bg-[var(--bg-surface)] p-3.5 space-y-1.5"
                    >
                      <div className="text-[12px] font-medium text-[var(--text-primary)] truncate">
                        {theme.name}
                      </div>
                      <div className="tabular-nums-ui flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                        <span>
                          Lv.{" "}
                          <strong className="font-medium text-[var(--ak-prts)]">
                            {theme.reward_level}
                          </strong>
                        </span>
                        <span>{theme.relics_unlocked} relics</span>
                        <span>{theme.endings_unlocked} endings</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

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
                    <span
                      className={cn(
                        "tabular-nums-ui inline-flex items-center gap-1 text-[11.5px] font-medium",
                        training.state === "ready" ||
                          (training.finish_ts > 0 && training.finish_ts <= nowSec)
                          ? "text-[var(--tone-success)]"
                          : "text-[var(--ak-prts)]"
                      )}
                    >
                      <Clock aria-hidden="true" className="h-3 w-3" />
                      {training.state === "ready" ||
                      (training.finish_ts > 0 && training.finish_ts <= nowSec)
                        ? "Mastery ready"
                        : training.finish_ts > 0
                        ? formatDurationSec(training.finish_ts - nowSec)
                        : "In progress"}
                    </span>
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
                  {liveDrones && (
                    <div className="tabular-nums-ui flex items-center gap-2 text-[11.5px] text-[var(--text-muted)]">
                      <span>
                        Drones{" "}
                        <strong className="font-medium text-[var(--text-primary)]">
                          {liveDrones.current}/{liveDrones.max}
                        </strong>
                      </span>
                      {liveDrones.fullEta > 0 && (
                        <span className="text-[var(--text-muted)]">
                          · Full in {formatDurationSec(liveDrones.fullEta)}
                        </span>
                      )}
                    </div>
                  )}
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
                                      ? { boxShadow: "inset 0 0 0 1.5px var(--ak-prts)" }
                                      : undefined
                                  }
                                  className="btn-press inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-recessed)] px-2 py-1 text-[11px] hover:bg-[var(--bg-elevated)]"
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
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                  {pagedOps.map((op) => {
                    const pal = getArknightsRarityPalette(op.rarity);
                    const isSelected = selectedInstId === op.inst_id;
                    const maxMastery = op.skills.reduce(
                      (m, sk) => Math.max(m, sk.specialize_level),
                      0
                    );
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
                        style={
                          isSelected
                            ? { boxShadow: `inset 0 0 0 1.5px ${pal.cssVar}` }
                            : undefined
                        }
                        className="surface-card btn-press flex items-center gap-2.5 rounded-lg p-2 text-left hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
                      >
                        <PortraitFrame
                          src={op.avatar_url}
                          fallbackSrc={op.portrait_url}
                          alt={op.name}
                          variant="avatar"
                          isCroppedFace
                          accentColor={pal.cssVar}
                          className="h-10 w-10 shrink-0 rounded-lg"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-1">
                            <span className="text-[12px] font-medium text-[var(--text-primary)] truncate">
                              {op.name}
                            </span>
                            <span
                              className="tabular-nums-ui shrink-0 text-[10.5px] font-semibold"
                              style={{ color: pal.cssVar }}
                            >
                              E{op.evolve_phase} {op.level}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-1 text-[10.5px] text-[var(--text-muted)]">
                            <span className="truncate">{op.profession}</span>
                            <span className="tabular-nums-ui shrink-0">
                              {maxMastery > 0 ? `M${maxMastery} · ` : ""}
                              {op.module_code ? `${op.module_code} · ` : ""}
                              P{op.potential_rank + 1}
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
