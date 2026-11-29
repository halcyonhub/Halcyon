import { useMemo, useState } from "react";
import { ChevronDown, Compass, Cpu } from "lucide-react";
import { cn } from "../../lib/utils";
import type {
  EndfieldDomain,
  EndfieldOperator,
  EndfieldProfile,
  EndfieldRoomCrew,
} from "../../lib/tauri";
import {
  DossierHeaderShell,
  InspectorDrawer,
  PortraitFrame,
  ProgressionPips,
  SafeIcon,
} from "./ProfilePrimitives";

function formatMetricRatio(count: number, total?: number): string {
  if (total && total > 0) return `${count}/${total}`;
  return String(count);
}

function computeDomainCompletion(dom: EndfieldDomain): number | null {
  const num =
    dom.chests +
    (dom.equip_chests ?? 0) +
    dom.puzzles +
    dom.pieces +
    dom.blackboxes +
    (dom.trstars ?? 0);
  const den =
    (dom.chests_total ?? 0) +
    (dom.equip_chests_total ?? 0) +
    (dom.puzzles_total ?? 0) +
    (dom.pieces_total ?? 0) +
    (dom.blackboxes_total ?? 0) +
    (dom.trstars_total ?? 0);
  if (den <= 0) return null;
  return Math.min(100, Math.round((num / den) * 100));
}

function formatCompactMoney(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(0)}K`;
  return n.toLocaleString();
}

type InspectorOrigin = "squad" | "reserve" | "crew";

export function EndfieldProfileView({
  profile,
}: {
  profile: EndfieldProfile;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedOrigin, setSelectedOrigin] = useState<InspectorOrigin>("squad");
  const [showAllOps, setShowAllOps] = useState(false);
  const [expandedDomainIds, setExpandedDomainIds] = useState<Record<string, boolean>>(() => {
    const first = profile.domains[0];
    if (first && (first.zones?.length ?? 0) > 0) {
      return { [first.domain_id || first.name]: true };
    }
    return {};
  });

  const featuredOps = useMemo(() => {
    const feat = profile.operators.filter((o) => o.is_featured);
    return (feat.length > 0 ? feat : profile.operators).slice(0, 4);
  }, [profile.operators]);

  const restOps = useMemo(() => {
    const ids = new Set(featuredOps.map((o) => o.id));
    return profile.operators.filter((o) => !ids.has(o.id));
  }, [profile.operators, featuredOps]);

  const visibleRest = showAllOps ? restOps : restOps.slice(0, 8);
  const selectedOp: EndfieldOperator | null =
    selectedId !== null
      ? profile.operators.find((o) => o.id === selectedId) ?? null
      : null;

  const headerStats = [
    { label: "Operators", value: profile.char_count },
    { label: "Weapons", value: profile.weapon_count },
    {
      label: "Protocol Pass",
      value: `Lv. ${profile.bp_level}/${profile.bp_max_level}`,
      accent: "var(--ef-ochre)",
    },
    { label: "Dijiang rooms", value: profile.spaceship_rooms.length },
    ...(profile.achievement_count > 0
      ? [{ label: "Achievements", value: profile.achievement_count }]
      : []),
    ...(profile.doc_count > 0
      ? [{ label: "Archives", value: profile.doc_count }]
      : []),
  ];

  const hasDomains = profile.domains.length > 0;
  const hasAnyZones = profile.domains.some((d) => (d.zones?.length ?? 0) > 0);
  const hasRooms = profile.spaceship_rooms.length > 0;

  const toggleDomain = (key: string) => {
    setExpandedDomainIds((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const resolveCrewTargetId = (crew: EndfieldRoomCrew): string | null => {
    return (
      crew.operator_id ??
      profile.operators.find(
        (o) => o.id === crew.char_id || o.name.toLowerCase() === crew.name.toLowerCase()
      )?.id ??
      null
    );
  };

  const selectOperator = (id: string, origin: InspectorOrigin) => {
    if (selectedId === id && selectedOrigin === origin) {
      setSelectedId(null);
    } else {
      setSelectedId(id);
      setSelectedOrigin(origin);
    }
  };

  const renderOperatorInspector = (origin: InspectorOrigin) => {
    const isOpenHere = Boolean(selectedOp) && selectedOrigin === origin;
    const op = isOpenHere ? selectedOp : null;
    return (
      <InspectorDrawer
        open={isOpenHere}
        title={op?.name ?? ""}
        subtitle={
          op
            ? [op.profession, op.property, op.weapon_type].filter(Boolean).join(" · ")
            : undefined
        }
        avatarSrc={op?.avatar_sq_url || op?.avatar_rt_url}
        avatarFallbackSrc={op?.avatar_rt_url || op?.illustration_url}
        accentColor="var(--ef-ochre)"
        badge={
          op && (
            <>
              <span className="tabular-nums-ui rounded bg-[var(--ef-ochre)]/16 px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--ef-ochre)]">
                Lv. {op.level} · E{op.evolve_phase}
              </span>
              <ProgressionPips
                count={op.potential_level}
                max={5}
                shape="bar"
                color="var(--ef-ochre)"
                label={`P${op.potential_level}`}
                compact
              />
            </>
          )
        }
        onClose={() => setSelectedId(null)}
      >
        {op && (
          <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
            {/* Left (5): Skills */}
            <div className="lg:col-span-5 p-4 space-y-3">
              <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                Combat skills
              </div>
              {op.skills.length > 0 ? (
                <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
                  {op.skills.map((sk) => (
                    <div
                      key={sk.id}
                      className="flex items-center justify-between gap-2.5 py-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {sk.icon_url && (
                          <SafeIcon
                            src={sk.icon_url}
                            alt=""
                            surface="dark-glyph"
                            className="h-6 w-6 shrink-0 rounded"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="text-[12px] font-medium text-[var(--text-primary)] truncate">
                            {sk.name}
                          </div>
                          {sk.skill_type && (
                            <div className="text-[10px] text-[var(--text-muted)]">
                              {sk.skill_type}
                            </div>
                          )}
                        </div>
                      </div>
                      <span className="tabular-nums-ui shrink-0 text-[12px] font-semibold text-[var(--ef-ochre)]">
                        Lv. {sk.level}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[12px] text-[var(--text-muted)]">
                  Skill details unavailable.
                </div>
              )}
            </div>

            {/* Right (7): Weapon + Protocol Gear */}
            <div className="lg:col-span-7 p-4 space-y-4">
              <div className="space-y-1.5">
                <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                  Equipped weapon
                </div>
                {op.weapon ? (
                  <div className="flex items-center gap-3 rounded-lg bg-[var(--bg-recessed)] p-2.5">
                    <SafeIcon
                      src={op.weapon.icon_url}
                      alt={op.weapon.name}
                      className="h-11 w-11 shrink-0 rounded-lg bg-[var(--bg-icon-well)] p-1"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                        {op.weapon.name}
                      </div>
                      <div className="tabular-nums-ui mt-0.5 text-[11px] text-[var(--ef-ochre)]">
                        Lv. {op.weapon.level} · Refine {op.weapon.refine_level} ·{" "}
                        {op.weapon.rarity}★
                      </div>
                    </div>
                    {op.weapon.gem_icon_url && (
                      <SafeIcon
                        src={op.weapon.gem_icon_url}
                        alt="Essence"
                        className="h-8 w-8 shrink-0 rounded-md bg-[var(--bg-icon-well)] p-0.5"
                      />
                    )}
                  </div>
                ) : (
                  <div className="rounded-lg bg-[var(--bg-recessed)] px-3 py-2.5 text-[11.5px] text-[var(--text-muted)]">
                    Standard issue weapon — no custom weapon equipped.
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                  Protocol gear ({op.equips.length})
                </div>
                {op.equips.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {op.equips.map((eq) => (
                      <div
                        key={`${eq.slot}-${eq.name}`}
                        className="flex items-center gap-2.5 rounded-lg bg-[var(--bg-recessed)] p-2"
                      >
                        <SafeIcon
                          src={eq.icon_url}
                          alt={eq.slot}
                          className="h-8 w-8 shrink-0 rounded bg-[var(--bg-icon-well)] p-0.5"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-[10px] text-[var(--text-muted)]">
                            {eq.slot}
                          </div>
                          <div className="text-[11.5px] font-medium text-[var(--text-primary)] truncate">
                            {eq.name}
                          </div>
                        </div>
                        {eq.level > 0 && (
                          <span className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--text-secondary)]">
                            Lv. {eq.level}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-lg bg-[var(--bg-recessed)] px-3 py-2.5 text-[11.5px] text-[var(--text-muted)]">
                    No Protocol gear equipped on this operator.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </InspectorDrawer>
    );
  };

  return (
    <div className="mt-4 space-y-6">
      {/* 1. Endfield Industries Field Dossier Header */}
      <DossierHeaderShell
        name={profile.nickname}
        uid={profile.role_id}
        avatarUrl={profile.avatar_url}
        avatarFallbackSrc={featuredOps[0]?.avatar_sq_url}
        avatarFallback="EF"
        accentColor="var(--ef-ochre)"
        backdropUrl={featuredOps[0]?.illustration_url || featuredOps[0]?.avatar_rt_url}
        backdropFit="portrait"
        badges={
          <>
            <span className="tabular-nums-ui rounded-md bg-[var(--ef-ochre)]/16 px-2 py-0.5 text-[11px] font-medium text-[var(--ef-ochre)]">
              Auth Lv. {profile.level}
            </span>
            {profile.world_level > 0 && (
              <span className="tabular-nums-ui rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                World Lv. {profile.world_level}
              </span>
            )}
          </>
        }
        meta={[
          { label: "Server", value: profile.server_name },
          ...(profile.days_active > 0
            ? [{ label: "Awakened", value: `${profile.days_active}d` }]
            : []),
          {
            label: "Check-in",
            value: profile.attendance_done
              ? `${profile.attendance_days}d claimed`
              : `${profile.attendance_days}d`,
          },
        ]}
        signature={profile.main_mission || undefined}
        stats={headerStats.slice(0, 6)}
      />

      {/* 2. 4-Operator Field Squad */}
      {featuredOps.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
              Field squad
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {featuredOps.map((op) => {
              const isSelected = selectedId === op.id && selectedOrigin === "squad";
              return (
                <button
                  key={op.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => selectOperator(op.id, "squad")}
                  style={
                    isSelected
                      ? { boxShadow: "inset 0 0 0 1.5px var(--ef-ochre)" }
                      : undefined
                  }
                  className="surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl text-left transition-[border-color,background-color,box-shadow] duration-150 hover:border-[var(--border-strong)]"
                >
                  <div className="relative h-[152px] w-full overflow-hidden bg-[#131215]">
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 top-0 z-10 h-[2px] bg-[var(--ef-ochre)]"
                      style={{ opacity: op.rarity >= 6 ? 0.95 : 0.45 }}
                    />
                    <PortraitFrame
                      src={op.avatar_rt_url || op.illustration_url || op.avatar_sq_url}
                      fallbackSrc={op.avatar_sq_url || op.illustration_url}
                      alt={op.name}
                      variant="bust"
                      accentColor="var(--ef-ochre)"
                      hoverScale
                      className="h-full w-full"
                    />
                    <span className="tabular-nums-ui absolute right-2 top-2 z-10 rounded bg-[#131215]/82 px-1.5 py-0.5 text-[10px] font-medium text-[#ece7df] ring-1 ring-white/10">
                      Lv. {op.level}
                    </span>
                    <div className="absolute inset-x-3 bottom-2 z-10">
                      <div className="text-[14px] font-medium text-[#ece7df] truncate">
                        {op.name}
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-1.5">
                        <span className="text-[10.5px] text-[#c5beb4] truncate">
                          {op.profession || op.property}
                        </span>
                        <ProgressionPips
                          count={op.potential_level}
                          max={5}
                          shape="bar"
                          color="#cfc96c"
                          label={`P${op.potential_level}`}
                          onPhoto
                          compact
                        />
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] px-3 py-2 text-[11px]">
                    <span className="truncate text-[var(--text-muted)]">
                      {op.weapon ? op.weapon.name : op.weapon_type || "Standard issue"}
                    </span>
                    {op.weapon && (
                      <span className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--ef-ochre)]">
                        Lv. {op.weapon.level}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {renderOperatorInspector("squad")}
        </section>
      )}

      {/* 3. Reserve Operators */}
      {restOps.length > 0 && (
        <section className="space-y-2.5">
          <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
            Reserve operators ({restOps.length})
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
            {visibleRest.map((op) => {
              const isSelected = selectedId === op.id && selectedOrigin === "reserve";
              return (
                <button
                  key={op.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => selectOperator(op.id, "reserve")}
                  style={
                    isSelected
                      ? { boxShadow: "inset 0 0 0 1.5px var(--ef-ochre)" }
                      : undefined
                  }
                  className="surface-card btn-press flex items-center gap-2.5 rounded-lg p-2 text-left hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
                >
                  <PortraitFrame
                    src={op.avatar_sq_url || op.avatar_rt_url}
                    fallbackSrc={op.avatar_rt_url}
                    alt={op.name}
                    variant="avatar"
                    isCroppedFace
                    accentColor="var(--ef-ochre)"
                    className="h-10 w-10 shrink-0 rounded-lg"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-1">
                      <span className="text-[12px] font-medium text-[var(--text-primary)] truncate">
                        {op.name}
                      </span>
                      <span className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--text-muted)]">
                        Lv. {op.level}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[10.5px] text-[var(--text-muted)] truncate">
                      {op.profession || op.property}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
          {restOps.length > 8 && (
            <button
              type="button"
              onClick={() => setShowAllOps((v) => !v)}
              className="btn-press text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              {showAllOps
                ? "Show fewer operators"
                : `Show all ${restOps.length} reserve operators`}
            </button>
          )}
          {renderOperatorInspector("reserve")}
        </section>
      )}

      {/* 4. Talos-II Domains (with per-zone breakdown) & Dijiang Spaceship Crew */}
      {(hasDomains || hasRooms) && (
        <section className="space-y-3">
          <div className="surface-card rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
            {hasDomains && (
              <div
                className={cn(
                  "p-4 space-y-3",
                  hasRooms ? "lg:col-span-7" : "lg:col-span-12"
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]">
                    <Compass aria-hidden="true" className="h-3.5 w-3.5 text-[var(--ef-ochre)]" />
                    <span>Talos-II domains</span>
                  </span>
                  {hasAnyZones && (
                    <span className="text-[10.5px] text-[var(--text-muted)]">
                      Expand a domain for per-zone counts
                    </span>
                  )}
                </div>

                <div className="divide-y divide-[var(--border-hairline)]">
                  {profile.domains.map((dom) => {
                    const key = dom.domain_id || dom.name;
                    const zones = dom.zones ?? [];
                    const expanded = Boolean(expandedDomainIds[key]);
                    const pct = computeDomainCompletion(dom);
                    const showEquip = zones.some((z) => z.equip_chests.total > 0);
                    const showBlackbox = zones.some((z) => z.blackboxes.total > 0);

                    const domainMetrics = [
                      { label: "Chests", count: dom.chests, total: dom.chests_total },
                      { label: "Puzzles", count: dom.puzzles, total: dom.puzzles_total },
                      { label: "Aurylene", count: dom.pieces, total: dom.pieces_total },
                      {
                        label: "Gear",
                        count: dom.equip_chests ?? 0,
                        total: dom.equip_chests_total,
                      },
                      {
                        label: "Blackboxes",
                        count: dom.blackboxes,
                        total: dom.blackboxes_total,
                      },
                      {
                        label: "Tr-Stars",
                        count: dom.trstars ?? 0,
                        total: dom.trstars_total,
                      },
                    ].filter((m) => m.count > 0 || (m.total ?? 0) > 0);

                    return (
                      <div key={key} className="py-3 first:pt-0 last:pb-0 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex items-baseline gap-2.5">
                              <span className="text-[13px] font-medium text-[var(--text-primary)]">
                                {dom.name}
                              </span>
                              <span className="tabular-nums-ui text-[11px] font-medium text-[var(--ef-ochre)]">
                                Region Lv. {dom.level}
                              </span>
                              {pct !== null && (
                                <span
                                  className={cn(
                                    "tabular-nums-ui text-[11px] font-semibold",
                                    pct >= 100
                                      ? "text-[var(--tone-success)]"
                                      : "text-[var(--text-secondary)]"
                                  )}
                                >
                                  {pct}%
                                </span>
                              )}
                            </div>

                            {pct !== null && (
                              <div
                                role="progressbar"
                                aria-label={`${dom.name} exploration`}
                                aria-valuenow={pct}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                className="h-1 w-full max-w-[300px] overflow-hidden rounded-full bg-[var(--bg-elevated)]"
                              >
                                <div
                                  className="h-full rounded-full transition-[width] duration-300"
                                  style={{
                                    width: `${pct}%`,
                                    backgroundColor:
                                      pct >= 100
                                        ? "var(--tone-success)"
                                        : "var(--ef-ochre)",
                                  }}
                                />
                              </div>
                            )}

                            {domainMetrics.length > 0 && (
                              <div className="tabular-nums-ui flex flex-wrap gap-x-3.5 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                                {domainMetrics.map((m) => (
                                  <span key={m.label}>
                                    {m.label}{" "}
                                    <strong className="font-medium text-[var(--text-secondary)]">
                                      {formatMetricRatio(m.count, m.total)}
                                    </strong>
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>

                          {zones.length > 0 && (
                            <button
                              type="button"
                              onClick={() => toggleDomain(key)}
                              aria-expanded={expanded}
                              className="btn-press inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                            >
                              <span>
                                {zones.length} zone{zones.length === 1 ? "" : "s"}
                              </span>
                              <ChevronDown
                                aria-hidden="true"
                                className={cn(
                                  "h-3.5 w-3.5 transition-transform duration-200",
                                  expanded ? "rotate-180" : ""
                                )}
                              />
                            </button>
                          )}
                        </div>

                        {/* Settlements with officer & stock reserves */}
                        {dom.settlements.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {dom.settlements.map((st) => (
                              <span
                                key={st.id || st.name}
                                className="tabular-nums-ui inline-flex items-center gap-1.5 rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)]"
                              >
                                {st.officer_avatar_url && (
                                  <SafeIcon
                                    src={st.officer_avatar_url}
                                    alt={st.officer_name || ""}
                                    fallbackText={st.officer_name || st.name}
                                    fit="cover"
                                    className="h-4 w-4 rounded-full bg-[var(--bg-icon-well)] object-top"
                                  />
                                )}
                                <span>{st.name}</span>
                                <span className="text-[var(--ef-ochre)]">
                                  Lv. {st.level}
                                </span>
                                {st.money_max != null && st.money_max > 0 && (
                                  <span className="text-[var(--text-muted)]">
                                    · {formatCompactMoney(st.remain_money ?? 0)}/
                                    {formatCompactMoney(st.money_max)}
                                  </span>
                                )}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Expandable Per-Zone Exploration Breakdown */}
                        {zones.length > 0 && (
                          <div
                            className="collapsible-grid"
                            data-open={expanded}
                            aria-hidden={!expanded}
                            // @ts-expect-error React 19 inert attribute support
                            inert={!expanded ? "" : undefined}
                          >
                            <div>
                              <div className="mt-2 overflow-x-auto rounded-lg bg-[var(--bg-recessed)]">
                                <table className="w-full text-left text-[11px]">
                                  <thead>
                                    <tr className="border-b border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)]">
                                      <th className="py-1.5 pl-3 pr-2 font-medium">Zone</th>
                                      <th className="py-1.5 px-2 last:pr-3 font-medium text-right whitespace-nowrap">
                                        Chests
                                      </th>
                                      <th className="py-1.5 px-2 last:pr-3 font-medium text-right whitespace-nowrap">
                                        Puzzles
                                      </th>
                                      <th className="py-1.5 px-2 last:pr-3 font-medium text-right whitespace-nowrap">
                                        Aurylene
                                      </th>
                                      {showEquip && (
                                        <th className="py-1.5 px-2 last:pr-3 font-medium text-right whitespace-nowrap">
                                          Gear
                                        </th>
                                      )}
                                      {showBlackbox && (
                                        <th className="py-1.5 px-2 last:pr-3 font-medium text-right whitespace-nowrap">
                                          Boxes
                                        </th>
                                      )}
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums-ui">
                                    {zones.map((z) => {
                                      const zCell = (p: { count: number; total: number }) => {
                                        if (p.total <= 0) return "—";
                                        const full = p.count >= p.total;
                                        return (
                                          <span
                                            className={
                                              full
                                                ? "text-[var(--tone-success)]"
                                                : "text-[var(--text-secondary)]"
                                            }
                                          >
                                            {p.count}/{p.total}
                                          </span>
                                        );
                                      };
                                      return (
                                        <tr key={z.level_id || z.name}>
                                          <td
                                            title={z.name}
                                            className="py-1.5 pl-3 pr-2 font-medium text-[var(--text-primary)] truncate max-w-[130px] xl:max-w-[160px]"
                                          >
                                            {z.name}
                                          </td>
                                          <td className="py-1.5 px-2 last:pr-3 text-right whitespace-nowrap">
                                            {zCell(z.chests)}
                                          </td>
                                          <td className="py-1.5 px-2 last:pr-3 text-right whitespace-nowrap">
                                            {zCell(z.puzzles)}
                                          </td>
                                          <td className="py-1.5 px-2 last:pr-3 text-right whitespace-nowrap">
                                            {zCell(z.pieces)}
                                          </td>
                                          {showEquip && (
                                            <td className="py-1.5 px-2 last:pr-3 text-right whitespace-nowrap">
                                              {zCell(z.equip_chests)}
                                            </td>
                                          )}
                                          {showBlackbox && (
                                            <td className="py-1.5 px-2 last:pr-3 text-right whitespace-nowrap">
                                              {zCell(z.blackboxes)}
                                            </td>
                                          )}
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Dijiang Spaceship Modules + Assigned Crew Roster */}
            {hasRooms && (
              <div
                className={cn(
                  "p-4 space-y-3",
                  hasDomains ? "lg:col-span-5" : "lg:col-span-12"
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]">
                    <Cpu aria-hidden="true" className="h-3.5 w-3.5 text-[var(--ef-slate)]" />
                    <span>Dijiang modules</span>
                  </span>
                  <span className="tabular-nums-ui text-[10.5px] text-[var(--text-muted)]">
                    {profile.spaceship_rooms.reduce((s, r) => s + r.crew_count, 0)} stationed
                  </span>
                </div>

                <div className="divide-y divide-[var(--border-subtle)]">
                  {profile.spaceship_rooms.map((rm) => {
                    const crewList = rm.crew ?? [];
                    return (
                      <div
                        key={rm.id || rm.name}
                        className="py-2.5 first:pt-0 last:pb-0 space-y-2"
                      >
                        <div className="flex items-baseline justify-between gap-2 text-[12px]">
                          <span className="font-medium text-[var(--text-primary)] truncate">
                            {rm.name}
                          </span>
                          <span className="tabular-nums-ui shrink-0 text-[11px] text-[var(--ef-ochre)]">
                            Lv. {rm.level}
                            <span className="ml-1.5 text-[var(--text-muted)]">
                              · {rm.crew_count} crew
                            </span>
                          </span>
                        </div>

                        {crewList.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {crewList.map((member) => {
                              const staminaColor =
                                member.physical_strength <= 25
                                  ? "var(--tone-warning)"
                                  : "var(--tone-success)";
                              const targetId = resolveCrewTargetId(member);
                              const isSelected =
                                targetId !== null &&
                                selectedId === targetId &&
                                selectedOrigin === "crew";
                              const chipInner = (
                                <>
                                  <SafeIcon
                                    src={member.avatar_url}
                                    alt=""
                                    fallbackText={member.name}
                                    fit="cover"
                                    className="h-5 w-5 rounded-[4px] bg-[var(--bg-icon-well)] object-top"
                                  />
                                  <span className="text-[var(--text-primary)] max-w-[100px] truncate">
                                    {member.name}
                                  </span>
                                  <span
                                    aria-hidden="true"
                                    className="h-1.5 w-1.5 rounded-full shrink-0"
                                    style={{ backgroundColor: staminaColor }}
                                  />
                                </>
                              );
                              return targetId ? (
                                <button
                                  key={`${rm.id}-${member.char_id}`}
                                  type="button"
                                  aria-pressed={isSelected}
                                  onClick={() => selectOperator(targetId, "crew")}
                                  style={
                                    isSelected
                                      ? { boxShadow: "inset 0 0 0 1.5px var(--ef-ochre)" }
                                      : undefined
                                  }
                                  title={`${member.name} · Stamina ${Math.round(member.physical_strength)} · Trust ${member.favorability}`}
                                  className="btn-press inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-recessed)] px-2 py-1 text-[11px] hover:bg-[var(--bg-elevated)]"
                                >
                                  {chipInner}
                                </button>
                              ) : (
                                <span
                                  key={`${rm.id}-${member.char_id}`}
                                  title={`${member.name} · Stamina ${Math.round(member.physical_strength)} · Trust ${member.favorability}`}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-recessed)] px-2 py-1 text-[11px]"
                                >
                                  {chipInner}
                                </span>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="text-[11px] text-[var(--text-muted)]">
                            No operators stationed
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {renderOperatorInspector("crew")}
        </section>
      )}
    </div>
  );
}
