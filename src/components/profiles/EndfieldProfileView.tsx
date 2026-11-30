import { useMemo, useState } from "react";
import { ChevronDown, Compass, Cpu } from "../icons";
import { cn } from "../../lib/utils";
import type {
  EndfieldDomain,
  EndfieldOperator,
  EndfieldProfile,
  EndfieldRoomCrew,
  EndfieldZoneProgress,
} from "../../lib/tauri";
import {
  DossierHeaderShell,
  InspectorDrawer,
  PortraitFrame,
  ProgressionPips,
  SafeIcon,
  getInteractiveCardStyle,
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

function computeZoneCompletion(zone: EndfieldZoneProgress): number | null {
  const num =
    zone.chests.count +
    zone.equip_chests.count +
    zone.puzzles.count +
    zone.pieces.count +
    zone.blackboxes.count +
    zone.trstars.count;
  const den =
    zone.chests.total +
    zone.equip_chests.total +
    zone.puzzles.total +
    zone.pieces.total +
    zone.blackboxes.total +
    zone.trstars.total;
  if (den <= 0) return null;
  return Math.min(100, Math.round((num / den) * 100));
}

function normalizeStaminaPct(raw: number): number {
  const pct = raw > 100 ? raw / 100 : raw;
  return Math.min(100, Math.max(0, Math.round(pct)));
}

function splitDijiangShifts(crew: EndfieldRoomCrew[]): {
  active: EndfieldRoomCrew[];
  standby: EndfieldRoomCrew[];
} {
  if (crew.length <= 3) {
    return { active: crew, standby: [] };
  }
  const sorted = [...crew].sort(
    (a, b) =>
      normalizeStaminaPct(a.physical_strength) -
      normalizeStaminaPct(b.physical_strength)
  );
  const low = normalizeStaminaPct(sorted[0].physical_strength);
  const high = normalizeStaminaPct(sorted[sorted.length - 1].physical_strength);
  if (high - low >= 2) {
    // Active shift drains stamina together (lower stamina); standby shift recovers (higher stamina)
    const mid = (low + high) / 2;
    const lowerGroup = crew.filter(
      (c) => normalizeStaminaPct(c.physical_strength) <= mid
    );
    const upperGroup = crew.filter(
      (c) => normalizeStaminaPct(c.physical_strength) > mid
    );
    if (
      lowerGroup.length > 0 &&
      upperGroup.length > 0 &&
      lowerGroup.length <= 3 &&
      upperGroup.length <= 3
    ) {
      return { active: lowerGroup, standby: upperGroup };
    }
    return { active: sorted.slice(0, 3), standby: sorted.slice(3) };
  }
  return { active: crew.slice(0, 3), standby: crew.slice(3) };
}

function getDijiangRoomAccent(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes("control") || lower.includes("nexus")) return "var(--ef-ochre)";
  if (lower.includes("growth") || lower.includes("cabin")) return "var(--tone-success)";
  if (lower.includes("manufactur")) return "var(--ef-slate)";
  if (lower.includes("guest") || lower.includes("reception")) return "#b89c78";
  return "var(--ef-slate)";
}

function formatCompactMoney(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(0)}K`;
  return n.toLocaleString();
}

function getEndfieldRarityPalette(rarity: number): {
  cssVar: string;
  bright: string;
  label: string;
} {
  if (rarity >= 6) return { cssVar: "var(--ef-ember)", bright: "#d68c65", label: "6★" };
  if (rarity === 5) return { cssVar: "var(--ef-ochre)", bright: "#cfc96c", label: "5★" };
  return { cssVar: "var(--ef-slate)", bright: "#8ea3b0", label: `${rarity}★` };
}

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

type InspectorOrigin = "squad" | "reserve" | "crew";

export function EndfieldProfileView({
  profile,
}: {
  profile: EndfieldProfile;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedOrigin, setSelectedOrigin] = useState<InspectorOrigin>("squad");
  const [showAllOps, setShowAllOps] = useState(false);
  const [expandedDomainIds, setExpandedDomainIds] = useState<Record<string, boolean>>({});

  const featuredOps = useMemo(() => {
    const feat = profile.operators.filter((o) => o.is_featured);
    return (feat.length > 0 ? feat : profile.operators).slice(0, 4);
  }, [profile.operators]);

  const restOps = useMemo(() => {
    const ids = new Set(featuredOps.map((o) => o.id));
    return profile.operators.filter((o) => !ids.has(o.id));
  }, [profile.operators, featuredOps]);

  const visibleRest = showAllOps ? restOps : restOps.slice(0, 10);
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
  const totalZones = profile.domains.reduce((sum, d) => sum + (d.zones?.length ?? 0), 0);
  const hasRooms = profile.spaceship_rooms.length > 0;
  const totalStationed = profile.spaceship_rooms.reduce((sum, r) => sum + r.crew_count, 0);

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
        {op && (() => {
          const opPal = getEndfieldRarityPalette(op.rarity);
          return (
          <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
            {/* Left (3): Endfield Operator Vertical Art Bay */}
            <div
              className="lg:col-span-3 relative flex flex-col justify-end overflow-hidden bg-[#131215] h-[256px] lg:h-auto lg:min-h-[240px]"
              style={{
                background: `radial-gradient(220px 180px at 50% 24%, color-mix(in srgb, ${opPal.bright} 20%, transparent), #131215 76%)`,
              }}
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 z-20 w-[2.5px]"
                style={{ backgroundColor: opPal.bright }}
              />
              <div
                aria-hidden="true"
                className="chrome-dither pointer-events-none absolute inset-0 opacity-35"
                style={{
                  backgroundPosition: ditherPosition(op.id),
                }}
              />
              <div className="relative z-10 flex-1 min-h-[220px] overflow-hidden">
                <PortraitFrame
                  src={op.avatar_rt_url || op.illustration_url || op.avatar_sq_url}
                  fallbackSrc={op.avatar_sq_url || op.illustration_url}
                  alt={op.name}
                  variant="bust"
                  focalPosition={op.avatar_rt_url || op.illustration_url ? "50% 12%" : "50% 50%"}
                  scrim={false}
                  accentColor={opPal.bright}
                  className="h-full w-full !bg-transparent"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-20 bg-gradient-to-t from-[#131215] via-[#131215]/75 to-transparent"
                />
                <div className="absolute inset-x-3 bottom-3 z-20 flex flex-wrap items-center gap-1.5">
                  <span className="tabular-nums-ui rounded-md border border-white/10 bg-[#131215]/76 px-2 py-0.5 text-[10.5px] font-medium text-[#ece7df] backdrop-blur-md">
                    Lv. {op.level} · E{op.evolve_phase}
                  </span>
                  <span className="tabular-nums-ui rounded-md border border-[var(--ef-ochre)]/30 bg-[#131215]/76 px-2 py-0.5 text-[10.5px] font-semibold text-[var(--ef-ochre)] backdrop-blur-md">
                    P{op.potential_level}
                  </span>
                  <span
                    className="tabular-nums-ui rounded-md border border-white/10 bg-[#131215]/76 px-2 py-0.5 text-[10.5px] font-medium backdrop-blur-md"
                    style={{ color: opPal.bright }}
                  >
                    {op.rarity}★
                  </span>
                </div>
              </div>
            </div>

            {/* Right (9): Tactical Loadout (Weapon Spotlight, Combat Skills Strip, Protocol Gear Bays) */}
            <div className="lg:col-span-9 p-4 space-y-4">
              {/* Weapon Spotlight */}
              <div className="space-y-1.5">
                <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                  Equipped weapon
                </div>
                {op.weapon ? (
                  <div
                    className="relative overflow-hidden flex items-center gap-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-3"
                    style={{
                      backgroundImage:
                        "radial-gradient(240px 120px at 6% 50%, color-mix(in srgb, var(--ef-ochre) 13%, transparent), transparent 72%)",
                    }}
                  >
                    <div
                      className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-[var(--ef-ochre)]/28 bg-[#131215] p-1.5"
                      style={{
                        boxShadow:
                          "inset 0 0 18px color-mix(in srgb, var(--ef-ochre) 18%, transparent)",
                      }}
                    >
                      <SafeIcon
                        src={op.weapon.icon_url}
                        alt={op.weapon.name}
                        className="h-full w-full"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div
                        title={op.weapon.name}
                        className="font-display text-[15px] font-semibold leading-tight text-[var(--text-primary)] truncate"
                      >
                        {op.weapon.name}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span className="tabular-nums-ui rounded-md bg-[var(--ef-ochre)]/16 px-2 py-0.5 text-[10.5px] font-semibold text-[var(--ef-ochre)]">
                          Lv. {op.weapon.level}
                        </span>
                        <span className="tabular-nums-ui rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-primary)]">
                          Refine {op.weapon.breakthrough_level}
                        </span>
                        <span className="tabular-nums-ui rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--ef-ochre)]">
                          {op.weapon.rarity}★
                        </span>
                        {(op.weapon.weapon_type || op.weapon_type) && (
                          <span className="rounded-md bg-[var(--ef-slate)]/14 px-2 py-0.5 text-[10.5px] font-medium text-[var(--ef-slate)]">
                            {op.weapon.weapon_type || op.weapon_type}
                          </span>
                        )}
                      </div>
                    </div>
                    {op.weapon.gem_icon_url && (
                      <div
                        title="Weapon essence"
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[#131215]/90 p-1"
                      >
                        <SafeIcon
                          src={op.weapon.gem_icon_url}
                          alt="Essence"
                          className="h-full w-full"
                        />
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-3 py-2.5 text-[11.5px] text-[var(--text-muted)]">
                    <span>Standard issue weapon — no custom weapon equipped.</span>
                    {op.weapon_type && (
                      <span className="shrink-0 rounded-md bg-[var(--ef-slate)]/14 px-2 py-0.5 text-[10.5px] font-medium text-[var(--ef-slate)]">
                        {op.weapon_type}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Combat Skills 4-Column Horizontal Strip */}
              <div className="space-y-1.5">
                <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                  Combat skills
                </div>
                {op.skills.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {op.skills.map((sk) => {
                      const skillPct = Math.min(100, (sk.level / 12) * 100);
                      return (
                        <div
                          key={sk.id}
                          className="flex flex-col justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <SafeIcon
                              src={sk.icon_url}
                              alt={sk.name}
                              fallbackText={sk.skill_type || sk.name}
                              surface="dark-glyph"
                              className="h-9 w-9 shrink-0 rounded-lg border border-[var(--border-hairline)] !bg-[#131215] p-1"
                            />
                            <span className="tabular-nums-ui shrink-0 text-[12px] font-semibold text-[var(--ef-ochre)]">
                              Lv. {sk.level}
                            </span>
                          </div>
                          <div className="min-w-0">
                            <div
                              title={sk.name}
                              className="text-[12px] font-medium text-[var(--text-primary)] truncate"
                            >
                              {sk.name}
                            </div>
                            {sk.skill_type && (
                              <div className="mt-0.5 text-[10px] text-[var(--text-muted)] truncate">
                                {sk.skill_type}
                              </div>
                            )}
                          </div>
                          <div className="h-[3px] w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                            <div
                              className="h-full rounded-full transition-[width] duration-300"
                              style={{
                                width: `${skillPct}%`,
                                backgroundColor: "var(--ef-ochre)",
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-3 py-2.5 text-[11.5px] text-[var(--text-muted)]">
                    Skill details unavailable.
                  </div>
                )}
              </div>

              {/* Protocol Gear Loadout (5-Slot Equal Strip — Zero Orphan Card) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    Protocol gear ({op.equips.length})
                  </span>
                </div>
                {op.equips.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {op.equips.map((eq, idx) => {
                      const isTactical = eq.slot.toLowerCase().includes("tactical");
                      const spanOddMobile =
                        op.equips.length % 2 === 1 && idx === op.equips.length - 1;
                      return (
                        <div
                          key={`${eq.slot}-${eq.name}`}
                          className={cn(
                            "flex flex-col justify-between gap-2 rounded-lg border bg-[var(--bg-recessed)] p-2.5",
                            isTactical
                              ? "border-[var(--ef-slate)]/30"
                              : "border-[var(--border-subtle)]",
                            spanOddMobile && "col-span-2 sm:col-span-1"
                          )}
                          style={
                            isTactical
                              ? {
                                  backgroundImage:
                                    "linear-gradient(to bottom, color-mix(in srgb, var(--ef-slate) 10%, transparent), transparent 68%)",
                                }
                              : undefined
                          }
                        >
                          <div className="flex items-start justify-between gap-1.5">
                            <div
                              className={cn(
                                "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-[#131215] p-1",
                                isTactical
                                  ? "border-[var(--ef-slate)]/32"
                                  : "border-[var(--border-hairline)]"
                              )}
                            >
                              <SafeIcon
                                src={eq.icon_url}
                                alt={eq.slot}
                                className="h-full w-full"
                              />
                            </div>
                            {eq.level > 0 && (
                              <span className="tabular-nums-ui shrink-0 rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                                Lv. {eq.level}
                              </span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <div
                              className={cn(
                                "text-[10px] font-medium truncate",
                                isTactical
                                  ? "text-[var(--ef-slate)]"
                                  : "text-[var(--text-muted)]"
                              )}
                            >
                              {eq.slot}
                            </div>
                            <div
                              title={eq.name}
                              className="mt-0.5 text-[11.5px] font-medium leading-snug text-[var(--text-primary)] line-clamp-2"
                            >
                              {eq.name}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-3 py-2.5 text-[11.5px] text-[var(--text-muted)]">
                    No Protocol gear equipped on this operator.
                  </div>
                )}
              </div>
            </div>
          </div>
          );
        })()}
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
              const pal = getEndfieldRarityPalette(op.rarity);
              const isSelected = selectedId === op.id && selectedOrigin === "squad";
              return (
                <button
                  key={op.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => selectOperator(op.id, "squad")}
                  style={getInteractiveCardStyle(pal.cssVar, isSelected)}
                  className="surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl text-left"
                >
                  <div
                    className="relative aspect-[4/3.8] w-full overflow-hidden bg-[#131215]"
                    style={{
                      background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${pal.bright} 20%, transparent), #131215 76%)`,
                    }}
                  >
                    <div
                      aria-hidden="true"
                      className="chrome-dither pointer-events-none absolute inset-0 opacity-35"
                      style={{
                        backgroundPosition: ditherPosition(op.id),
                      }}
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[2px]"
                      style={{ backgroundColor: pal.bright }}
                    />
                    <PortraitFrame
                      src={op.avatar_rt_url || op.illustration_url || op.avatar_sq_url}
                      fallbackSrc={op.avatar_sq_url || op.illustration_url}
                      alt={op.name}
                      variant="bust"
                      focalPosition={op.avatar_rt_url || op.illustration_url ? "50% 12%" : "50% 50%"}
                      accentColor={pal.bright}
                      hoverScale
                      className="relative z-10 h-full w-full !bg-transparent"
                    />
                    <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex items-center justify-between gap-1">
                      <span
                        className="tabular-nums-ui rounded-[5px] bg-[#131215]/86 px-1.5 py-0.5 text-[10px] font-semibold leading-none ring-1 ring-white/10"
                        style={{ color: pal.bright }}
                      >
                        {op.rarity}★
                      </span>
                      <span className="font-mono-tech tabular-nums-ui rounded-[5px] bg-[#131215]/86 px-1.5 py-0.5 text-[10px] font-medium leading-none text-[#ece7df] ring-1 ring-white/10">
                        Lv. {op.level}
                      </span>
                    </div>
                    <div className="pointer-events-none absolute inset-x-3 bottom-2 z-20">
                      <div className="text-[14px] font-medium text-[#ece7df] truncate">
                        {op.name}
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-1.5">
                        <span className="text-[10.5px] text-[#c5beb4] truncate">
                          {[op.profession, op.property].filter(Boolean).join(" · ")}
                        </span>
                        <ProgressionPips
                          count={op.potential_level}
                          max={5}
                          shape="bar"
                          color={pal.bright}
                          label={`P${op.potential_level}`}
                          onPhoto
                          compact
                        />
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-3 py-2 text-[11px]">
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
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
              Reserve operators ({restOps.length})
            </h3>
            {restOps.length > 10 && (
              <button
                type="button"
                onClick={() => setShowAllOps((v) => !v)}
                className="btn-press text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                {showAllOps ? "Show fewer" : `Show all ${restOps.length}`}
              </button>
            )}
          </div>

          {renderOperatorInspector("reserve")}

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
            {visibleRest.map((op) => {
              const pal = getEndfieldRarityPalette(op.rarity);
              const isSelected = selectedId === op.id && selectedOrigin === "reserve";
              return (
                <button
                  key={op.id}
                  type="button"
                  aria-pressed={isSelected}
                  title={
                    op.weapon
                      ? `${op.name} · ${op.weapon.name} Lv. ${op.weapon.level}`
                      : op.name
                  }
                  onClick={() => selectOperator(op.id, "reserve")}
                  style={getInteractiveCardStyle(pal.cssVar, isSelected)}
                  className="surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl text-left"
                >
                  <div
                    className="relative aspect-[3/3.5] w-full overflow-hidden bg-[#131215]"
                    style={{
                      background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${pal.bright} 20%, transparent), #131215 76%)`,
                    }}
                  >
                    <div
                      aria-hidden="true"
                      className="chrome-dither pointer-events-none absolute inset-0 opacity-35"
                      style={{
                        backgroundPosition: ditherPosition(op.id),
                      }}
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[2px]"
                      style={{ backgroundColor: pal.bright }}
                    />
                    <PortraitFrame
                      src={op.avatar_rt_url || op.illustration_url || op.avatar_sq_url}
                      fallbackSrc={op.avatar_sq_url || op.illustration_url}
                      alt={op.name}
                      variant="bust"
                      focalPosition={op.avatar_rt_url || op.illustration_url ? "50% 12%" : "50% 50%"}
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
                      <span className="font-mono-tech tabular-nums-ui rounded-[5px] bg-[#131215]/88 px-1.5 py-0.5 text-[10px] font-medium leading-none text-[#ece7df] ring-1 ring-white/10">
                        Lv. {op.level}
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
                      <span
                        className={cn(
                          "font-mono-tech tabular-nums-ui shrink-0 text-[10.5px] font-bold leading-none",
                          op.potential_level === 0 && "text-[var(--text-muted)]"
                        )}
                        style={
                          op.potential_level > 0
                            ? { color: pal.cssVar }
                            : undefined
                        }
                      >
                        P{op.potential_level}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1.5 text-[10.5px] min-w-0">
                      <span className="truncate text-[var(--text-muted)]">
                        {[op.profession, op.property].filter(Boolean).join(" · ")}
                      </span>
                      <span className="tabular-nums-ui shrink-0 text-[var(--text-secondary)]">
                        E{op.evolve_phase}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {restOps.length > 10 && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                Showing {visibleRest.length} of {restOps.length} reserve operators
              </span>
              <button
                type="button"
                onClick={() => setShowAllOps((v) => !v)}
                className="btn-press rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11.5px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
              >
                {showAllOps
                  ? "Show fewer operators"
                  : `Show all ${restOps.length} reserve operators`}
              </button>
            </div>
          )}
        </section>
      )}

      {/* 4. Talos-II Domains */}
      {hasDomains && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-secondary)]">
              <Compass aria-hidden="true" className="h-3.5 w-3.5 text-[var(--ef-ochre)]" />
              <span>Talos-II domains</span>
            </h3>
            <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
              {profile.domains.length} {profile.domains.length === 1 ? "region" : "regions"}
              {totalZones > 0 && ` · ${totalZones} ${totalZones === 1 ? "zone" : "zones"}`}
            </span>
          </div>

          <div
            className={cn(
              "grid gap-3.5 items-start",
              profile.domains.length === 1 ? "grid-cols-1" : "grid-cols-1 xl:grid-cols-2"
            )}
          >
            {profile.domains.map((dom) => {
              const key = dom.domain_id || dom.name;
              const zones = dom.zones ?? [];
              const expanded = Boolean(expandedDomainIds[key]);
              const pct = computeDomainCompletion(dom);
              const isComplete = pct !== null && pct >= 100;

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
                <div
                  key={key}
                  className="surface-card relative rounded-xl overflow-hidden flex flex-col"
                >
                  {/* Top accent hairline */}
                  <div
                    aria-hidden="true"
                    className="h-[2px] w-full shrink-0"
                    style={{
                      backgroundColor: isComplete
                        ? "var(--tone-success)"
                        : "var(--ef-ochre)",
                    }}
                  />

                  {/* Subtle top-right radial ochre wash */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background:
                        "radial-gradient(280px 140px at 94% 0%, color-mix(in srgb, var(--ef-ochre) 10%, transparent), transparent 72%)",
                    }}
                  />

                  {/* Header band */}
                  <div className="relative z-10 p-4 pb-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="font-display text-[17px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                          {dom.name}
                        </span>
                        <span className="tabular-nums-ui rounded-md bg-[var(--ef-ochre)]/14 px-2 py-0.5 text-[11px] font-medium text-[var(--ef-ochre)]">
                          Region Lv. {dom.level}
                        </span>
                      </div>

                      {pct !== null && (
                        <span
                          className={cn(
                            "font-display tabular-nums-ui shrink-0 text-[22px] font-semibold leading-none",
                            isComplete
                              ? "text-[var(--tone-success)]"
                              : "text-[var(--ef-ochre)]"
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
                        className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]"
                      >
                        <div
                          className="h-full rounded-full transition-[width] duration-300"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: isComplete
                              ? "var(--tone-success)"
                              : "var(--ef-ochre)",
                          }}
                        />
                      </div>
                    )}
                  </div>

                  {/* Visual Exploration Metric Tiles */}
                  {domainMetrics.length > 0 && (
                    <div className="relative z-10 grid grid-cols-2 sm:grid-cols-3 gap-1.5 px-4 pb-3.5">
                      {domainMetrics.map((m) => {
                        const hasTotal = m.total != null && m.total > 0;
                        const isMaxed = hasTotal && m.count >= m.total!;
                        const fillPct = hasTotal
                          ? Math.min(100, Math.round((m.count / m.total!) * 100))
                          : 0;
                        return (
                          <div
                            key={m.label}
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-2.5 py-2"
                          >
                            <div className="flex items-baseline justify-between gap-1.5">
                              <span className="text-[10.5px] text-[var(--text-muted)] truncate">
                                {m.label}
                              </span>
                              <span
                                className={cn(
                                  "tabular-nums-ui shrink-0 text-[12px] font-semibold",
                                  isMaxed
                                    ? "text-[var(--tone-success)]"
                                    : "text-[var(--text-primary)]"
                                )}
                              >
                                {formatMetricRatio(m.count, m.total)}
                              </span>
                            </div>
                            {hasTotal && (
                              <div className="mt-1.5 h-[3px] w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                                <div
                                  className="h-full rounded-full transition-[width] duration-300"
                                  style={{
                                    width: `${fillPct}%`,
                                    backgroundColor: isMaxed
                                      ? "var(--tone-success)"
                                      : "var(--ef-ochre)",
                                  }}
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Settlement Outposts Strip */}
                  {dom.settlements.length > 0 && (
                    <div className="relative z-10 border-t border-[var(--border-subtle)] bg-[var(--bg-recessed)]/55 px-4 py-3 space-y-2">
                      <div className="text-[10.5px] font-medium text-[var(--text-muted)]">
                        Settlement outposts
                      </div>
                      <div className="space-y-1.5">
                        {dom.settlements.map((st) => {
                          const hasMoney = st.money_max != null && st.money_max > 0;
                          const remain = st.remain_money ?? 0;
                          const moneyPct = hasMoney
                            ? Math.min(100, Math.round((remain / st.money_max!) * 100))
                            : 0;
                          return (
                            <div
                              key={st.id || st.name}
                              className="flex items-center gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2"
                            >
                              <SafeIcon
                                src={st.officer_avatar_url}
                                alt={st.officer_name || st.name}
                                fallbackText={st.officer_name || st.name}
                                fit="cover"
                                className="h-7 w-7 shrink-0 rounded-lg border border-[var(--border-hairline)] bg-[#131215] object-top"
                              />
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                                    {st.name}
                                  </span>
                                  <div className="flex shrink-0 items-center gap-2">
                                    {hasMoney && (
                                      <span className="tabular-nums-ui text-[10.5px] text-[var(--text-muted)]">
                                        {formatCompactMoney(remain)} /{" "}
                                        {formatCompactMoney(st.money_max!)}
                                      </span>
                                    )}
                                    <span className="tabular-nums-ui rounded bg-[var(--ef-ochre)]/14 px-1.5 py-0.5 text-[10px] font-medium text-[var(--ef-ochre)]">
                                      Lv. {st.level}
                                    </span>
                                  </div>
                                </div>
                                {hasMoney && (
                                  <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                                    <div
                                      className="h-full rounded-full transition-[width] duration-300"
                                      style={{
                                        width: `${moneyPct}%`,
                                        backgroundColor:
                                          remain >= st.money_max!
                                            ? "var(--tone-success)"
                                            : "var(--ef-ochre)",
                                      }}
                                    />
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Expandable Zone Breakdown Footer */}
                  {zones.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => toggleDomain(key)}
                        aria-expanded={expanded}
                        className="btn-press relative z-10 w-full border-t border-[var(--border-hairline)] px-4 py-2.5 flex items-center justify-between text-[11.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]/60 hover:text-[var(--text-primary)]"
                      >
                        <span className="tabular-nums-ui">
                          {zones.length} zone breakdown
                        </span>
                        <ChevronDown
                          aria-hidden="true"
                          className={cn(
                            "h-3.5 w-3.5 text-[var(--text-muted)] transition-transform duration-200",
                            expanded ? "rotate-180" : ""
                          )}
                        />
                      </button>

                      <div
                        className="collapsible-grid"
                        data-open={expanded}
                        aria-hidden={!expanded}
                        // @ts-expect-error React 19 inert attribute support
                        inert={!expanded ? "" : undefined}
                      >
                        <div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3.5 bg-[var(--bg-recessed)] border-t border-[var(--border-hairline)]">
                            {zones.map((z) => {
                              const zPct = computeZoneCompletion(z);
                              const zComplete = zPct !== null && zPct >= 100;
                              const zoneMetrics = [
                                { label: "Chests", ...z.chests },
                                { label: "Puzzles", ...z.puzzles },
                                { label: "Aurylene", ...z.pieces },
                                { label: "Gear", ...z.equip_chests },
                                { label: "Boxes", ...z.blackboxes },
                                { label: "Tr-Stars", ...z.trstars },
                              ].filter((m) => m.count > 0 || m.total > 0);

                              return (
                                <div
                                  key={z.level_id || z.name}
                                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 space-y-2"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span
                                      title={z.name}
                                      className="text-[12px] font-medium text-[var(--text-primary)] truncate"
                                    >
                                      {z.name}
                                    </span>
                                    {zPct !== null && (
                                      <span
                                        className={cn(
                                          "tabular-nums-ui shrink-0 text-[11px] font-semibold",
                                          zComplete
                                            ? "text-[var(--tone-success)]"
                                            : "text-[var(--text-secondary)]"
                                        )}
                                      >
                                        {zPct}%
                                      </span>
                                    )}
                                  </div>

                                  {zPct !== null && (
                                    <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                                      <div
                                        className="h-full rounded-full transition-[width] duration-300"
                                        style={{
                                          width: `${zPct}%`,
                                          backgroundColor: zComplete
                                            ? "var(--tone-success)"
                                            : "var(--ef-ochre)",
                                        }}
                                      />
                                    </div>
                                  )}

                                  {zoneMetrics.length > 0 && (
                                    <div className="tabular-nums-ui flex flex-wrap gap-1">
                                      {zoneMetrics.map((m) => {
                                        const full = m.total > 0 && m.count >= m.total;
                                        return (
                                          <span
                                            key={m.label}
                                            className={cn(
                                              "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px]",
                                              full
                                                ? "bg-[var(--tone-success)]/12 text-[var(--tone-success)]"
                                                : "bg-[var(--bg-recessed)] text-[var(--text-muted)]"
                                            )}
                                          >
                                            <span>{m.label}</span>
                                            <span
                                              className={cn(
                                                "font-semibold",
                                                full
                                                  ? "text-[var(--tone-success)]"
                                                  : "text-[var(--text-secondary)]"
                                              )}
                                            >
                                              {formatMetricRatio(m.count, m.total)}
                                            </span>
                                          </span>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 5. Dijiang Deck (Spaceship Modules) */}
      {hasRooms && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-secondary)]">
              <Cpu aria-hidden="true" className="h-3.5 w-3.5 text-[var(--ef-slate)]" />
              <span>Dijiang deck</span>
            </h3>
            <span className="tabular-nums-ui rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
              {totalStationed} stationed · {profile.spaceship_rooms.length}{" "}
              {profile.spaceship_rooms.length === 1 ? "module" : "modules"}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {profile.spaceship_rooms.map((rm) => {
              const crewList = rm.crew ?? [];
              const roomAccent = getDijiangRoomAccent(rm.name);
              const isReception = rm.room_type === 3 || rm.name.toLowerCase().includes("reception");
              const { active: activeShift, standby: standbyShift } = splitDijiangShifts(crewList);
              const activeStamina =
                activeShift.length > 0
                  ? Math.round(
                      activeShift.reduce(
                        (s, c) => s + normalizeStaminaPct(c.physical_strength),
                        0
                      ) / activeShift.length
                    )
                  : null;
              const standbyStamina =
                standbyShift.length > 0
                  ? Math.round(
                      standbyShift.reduce(
                        (s, c) => s + normalizeStaminaPct(c.physical_strength),
                        0
                      ) / standbyShift.length
                    )
                  : null;

              const renderCrewTile = (member: EndfieldRoomCrew, isStandby: boolean) => {
                const staminaPct = normalizeStaminaPct(member.physical_strength);
                const staminaColor = isStandby
                  ? "var(--ef-slate)"
                  : staminaPct <= 25
                  ? "var(--tone-warning)"
                  : "var(--tone-success)";
                const targetId = resolveCrewTargetId(member);
                const isSelected =
                  targetId !== null &&
                  selectedId === targetId &&
                  selectedOrigin === "crew";
                const crewTitle = `${member.name} · ${isStandby ? "Auto-swap standby" : "On shift"} · Stamina ${staminaPct}% · Trust ${member.favorability}`;

                const tileInner = (
                  <>
                    <div
                      className={cn(
                        "relative h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[#131215]",
                        isStandby && "opacity-80"
                      )}
                    >
                      <SafeIcon
                        src={member.avatar_url}
                        alt={member.name}
                        fallbackText={member.name}
                        fit="cover"
                        className="h-full w-full object-top"
                      />
                      <div
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 h-[2.5px] bg-[#131215]/75"
                      >
                        <div
                          className="h-full"
                          style={{
                            width: `${staminaPct}%`,
                            backgroundColor: staminaColor,
                          }}
                        />
                      </div>
                    </div>
                    <span
                      className={cn(
                        "mt-1.5 w-full text-[11px] font-medium leading-[1.2] truncate",
                        isStandby ? "text-[var(--text-muted)]" : "text-[var(--text-primary)]"
                      )}
                    >
                      {member.name}
                    </span>
                  </>
                );

                return targetId ? (
                  <button
                    key={`${rm.id}-${member.char_id}`}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => selectOperator(targetId, "crew")}
                    style={getInteractiveCardStyle("var(--ef-ochre)", isSelected, {
                      subtle: true,
                    })}
                    title={crewTitle}
                    className={cn(
                      "surface-card btn-press flex flex-col items-center rounded-lg p-1.5 text-center",
                      isStandby && "!bg-[var(--bg-recessed)]/85"
                    )}
                  >
                    {tileInner}
                  </button>
                ) : (
                  <div
                    key={`${rm.id}-${member.char_id}`}
                    title={crewTitle}
                    className="flex flex-col items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-1.5 text-center"
                  >
                    {tileInner}
                  </div>
                );
              };

              return (
                <div
                  key={rm.id || rm.name}
                  className="surface-card rounded-xl overflow-hidden flex flex-col"
                >
                  {/* Room-coded top hairline */}
                  <div
                    aria-hidden="true"
                    className="h-[2px] w-full shrink-0"
                    style={{ backgroundColor: roomAccent }}
                  />

                  {/* Module Header */}
                  <div className="px-3.5 py-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                      {rm.name}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="tabular-nums-ui rounded-md bg-[var(--ef-ochre)]/14 px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--ef-ochre)]">
                        Lv. {rm.level}
                      </span>
                      <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                        {standbyShift.length > 0
                          ? `${activeShift.length} + ${standbyShift.length}`
                          : crewList.length > 0
                          ? `${rm.crew_count} crew`
                          : isReception
                          ? "Liaison"
                          : "0 crew"}
                      </span>
                    </div>
                  </div>

                  {/* Module Crew Body */}
                  <div className="p-3 flex-1 flex flex-col gap-2.5">
                    {crewList.length > 0 ? (
                      <>
                        {/* Active Shift */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[10.5px]">
                            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                              <span
                                aria-hidden="true"
                                className="h-1.5 w-1.5 rounded-full bg-[var(--tone-success)]"
                              />
                              <span>On shift</span>
                            </span>
                            {activeStamina !== null && (
                              <span
                                className={cn(
                                  "tabular-nums-ui font-medium",
                                  activeStamina <= 25
                                    ? "text-[var(--tone-warning)]"
                                    : "text-[var(--tone-success)]"
                                )}
                              >
                                {activeStamina}% stamina
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            {activeShift.map((m) => renderCrewTile(m, false))}
                          </div>
                        </div>

                        {/* Auto-Swap Standby Shift */}
                        {standbyShift.length > 0 && (
                          <div className="space-y-1.5 border-t border-dashed border-[var(--border-subtle)] pt-2.5">
                            <div className="flex items-center justify-between text-[10.5px]">
                              <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
                                <span
                                  aria-hidden="true"
                                  className="h-1.5 w-1.5 rounded-full bg-[var(--ef-slate)]"
                                />
                                <span>Auto-swap standby</span>
                              </span>
                              {standbyStamina !== null && (
                                <span className="tabular-nums-ui text-[var(--text-muted)]">
                                  {standbyStamina}% ready
                                </span>
                              )}
                            </div>
                            <div className="grid grid-cols-3 gap-2">
                              {standbyShift.map((m) => renderCrewTile(m, true))}
                            </div>
                          </div>
                        )}
                      </>
                    ) : isReception ? (
                      <div className="flex flex-1 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--bg-recessed)]/45 px-3 py-5 text-center">
                        <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                          Clue &amp; liaison hub
                        </span>
                        <span className="text-[10.5px] text-[var(--text-muted)]">
                          Assigned crew isn&apos;t reported by SKPort
                        </span>
                      </div>
                    ) : (
                      <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--bg-recessed)]/50 px-3 py-5 text-center text-[11.5px] text-[var(--text-muted)]">
                        No operators stationed
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {renderOperatorInspector("crew")}
        </section>
      )}
    </div>
  );
}
