import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ClipboardPaste,
  Clock,
  Compass,
  Disc3,
  Info,
  Link2,
  LogIn,
  Mail,
  Package,
  RefreshCw,
  Rocket,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Swords,
  Trophy,
  Unlink,
  Users,
} from "./icons";
import { toast } from "sonner";
import {
  disconnectWuwa,
  fetchWuwaProfile,
  getWuwaConveneCache,
  getWuwaStatus,
  openWuwaGeetest,
  syncWuwaConvene,
  wuwaLogin,
  type WuwaConveneBanner,
  type WuwaConveneSummary,
  type WuwaProfile,
  type WuwaStatus,
} from "../lib/tauri";
import { useVisibleInterval } from "../lib/liveStores";
import { cn, formatRelativeTimestamp } from "../lib/utils";
import { GameEnergyIcon } from "./GameEnergyIcon";
import { HalcyonSelect, type SelectOption } from "./HalcyonSelect";
import { SecretField } from "./SecretField";
import { SegmentedControl } from "./SegmentedControl";
import { ThinkingOrb } from "./ThinkingOrb";
import {
  DossierHeaderShell,
  ProfileEmptyState,
  ProfileSkeleton,
  ProfileTabPanel,
  useTabDirection,
  type DossierStatCell,
} from "./profiles/ProfilePrimitives";

const WUWA_ACCENT = "var(--wuwa-accent)";
const WUWA_ACCENT_HEX = "#6db8ae";
const WUWA_GOLD = "var(--wuwa-gold)";
const WUWA_PURPLE = "var(--wuwa-purple)";

const WUWA_ELEMENT_ACCENTS: Record<number, { color: string; label: string }> = {
  1: { color: "#7eb5d6", label: "Glacio" },
  2: { color: "#d67d6b", label: "Fusion" },
  3: { color: "#ab8fd6", label: "Electro" },
  4: { color: "#74bfa9", label: "Aero" },
  5: { color: "#d6be6a", label: "Spectro" },
  6: { color: "#bf82c7", label: "Havoc" },
};

const WUWA_DITHER_TR_MASK =
  "radial-gradient(ellipse 86% 84% at 100% 0%, black 0%, rgba(0, 0, 0, 0.48) 44%, transparent 78%)";
const WUWA_DITHER_BR_MASK =
  "radial-gradient(ellipse 84% 84% at 100% 100%, black 0%, rgba(0, 0, 0, 0.46) 44%, transparent 78%)";

const WUWA_REGION_OPTIONS: SelectOption[] = [
  { value: "", label: "Auto-detect region", sublabel: "Recommended — matches your Kuro Pass server" },
  { value: "America", label: "America", sublabel: "NA / SA" },
  { value: "Europe", label: "Europe", sublabel: "EU" },
  { value: "Asia", label: "Asia", sublabel: "JP / KR / Asia" },
  { value: "SEA", label: "Southeast Asia (SEA)", sublabel: "SEA" },
  { value: "HMT", label: "HK / MO / TW (HMT)", sublabel: "HMT" },
];

const WUWA_SOFT_PITY = 66;
const WAVEPLATE_REGEN_SEC = 360; // 1 Waveplate every 6 minutes
const STORED_WAVEPLATE_REGEN_SEC = 720; // 1 Crystal Solvent overflow every 12 minutes
const WEEKLY_CHALLENGE_MAX = 3;

type WuwaSubTab = "overview" | "convene";
const WUWA_TAB_ORDER: readonly WuwaSubTab[] = ["overview", "convene"];

/* ===========================
   HELPERS
=========================== */

function formatErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) return err.message.trim();
  if (typeof err === "string" && err.trim()) return err.trim();
  return fallback;
}

function isCancelledError(msg: string): boolean {
  const low = msg.toLowerCase();
  return low.includes("cancel") || low.includes("closed");
}

function formatDurationShort(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  if (s <= 0) return "Full";
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, "0")}m`;
  if (mins > 0) return `${mins}m ${String(secs).padStart(2, "0")}s`;
  return `${secs}s`;
}

function formatFullAtClock(remainingSec: number, nowMs: number): string | null {
  if (remainingSec <= 0) return null;
  const target = new Date(nowMs + remainingSec * 1000);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date(nowMs);
  const sameDay =
    target.getFullYear() === now.getFullYear() &&
    target.getMonth() === now.getMonth() &&
    target.getDate() === now.getDate();
  const timeStr = target.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  return sameDay ? `Full today at ${timeStr}` : `Full tomorrow at ${timeStr}`;
}

function formatJoinDate(createTime: number): string | null {
  if (!createTime || createTime <= 0) return null;
  const ms = createTime > 1_000_000_000_000 ? createTime : createTime * 1000;
  const dt = new Date(ms);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function computeRemainingSec(
  recoverTs: number,
  fetchedAtIso: string,
  nowMs: number
): number {
  if (!recoverTs || recoverTs <= 0) return 0;
  const nowSec = Math.floor(nowMs / 1000);
  // Support Unix timestamp (seconds or ms) as well as relative duration seconds
  if (recoverTs > 1_000_000_000_000) {
    return Math.max(0, Math.floor((recoverTs - nowMs) / 1000));
  }
  if (recoverTs > 1_000_000_000) {
    return Math.max(0, recoverTs - nowSec);
  }
  const fetchedMs = Date.parse(fetchedAtIso);
  const elapsedSec = Number.isNaN(fetchedMs)
    ? 0
    : Math.max(0, Math.floor((nowMs - fetchedMs) / 1000));
  return Math.max(0, recoverTs - elapsedSec);
}

function computeLiveEnergy(
  baseCurrent: number,
  maxEnergy: number,
  recoverTs: number,
  fetchedAtIso: string,
  regenStepSec: number,
  nowMs: number
): { current: number; remainingSec: number; nextPointSec: number } {
  const safeMax = Math.max(1, maxEnergy);
  if (baseCurrent >= safeMax) {
    return { current: safeMax, remainingSec: 0, nextPointSec: 0 };
  }
  const remainingSec = computeRemainingSec(recoverTs, fetchedAtIso, nowMs);
  if (recoverTs > 0) {
    if (remainingSec <= 0) {
      return { current: safeMax, remainingSec: 0, nextPointSec: 0 };
    }
    const missing = Math.ceil(remainingSec / regenStepSec);
    const projected = Math.max(baseCurrent, Math.min(safeMax, safeMax - missing));
    const nextPointSec = remainingSec % regenStepSec || regenStepSec;
    return { current: projected, remainingSec, nextPointSec };
  }

  // Fallback projection using elapsed time since fetch
  const fetchedMs = Date.parse(fetchedAtIso);
  const elapsedSec = Number.isNaN(fetchedMs)
    ? 0
    : Math.max(0, Math.floor((nowMs - fetchedMs) / 1000));
  const gained = Math.floor(elapsedSec / regenStepSec);
  const projected = Math.min(safeMax, baseCurrent + gained);
  const stillMissing = Math.max(0, safeMax - projected);
  const estRemaining =
    stillMissing > 0
      ? stillMissing * regenStepSec - (elapsedSec % regenStepSec)
      : 0;
  const nextPointSec =
    stillMissing > 0 ? regenStepSec - (elapsedSec % regenStepSec) : 0;
  return {
    current: projected,
    remainingSec: Math.max(0, estRemaining),
    nextPointSec: Math.max(0, nextPointSec),
  };
}

interface RarityTierRow {
  key: string;
  label: string;
  count: number;
  color: string;
}

const CHEST_TIER_META: Record<
  string,
  { label: string; order: number; color: string }
> = {
  "1": { label: "Basic", order: 1, color: "var(--text-muted)" },
  "2": { label: "Standard", order: 2, color: "var(--tone-success)" },
  "3": { label: "Advanced", order: 3, color: "var(--wuwa-purple)" },
  "4": { label: "Premium", order: 4, color: "var(--wuwa-gold)" },
  basic: { label: "Basic", order: 1, color: "var(--text-muted)" },
  standard: { label: "Standard", order: 2, color: "var(--tone-success)" },
  advanced: { label: "Advanced", order: 3, color: "var(--wuwa-purple)" },
  premium: { label: "Premium", order: 4, color: "var(--wuwa-gold)" },
};

function sumCountMap(map?: Record<string, number> | null): number {
  if (!map || typeof map !== "object") return 0;
  let total = 0;
  for (const val of Object.values(map)) {
    if (typeof val === "number" && Number.isFinite(val)) {
      total += Math.max(0, val);
    }
  }
  return total;
}

function buildChestRows(
  chests?: Record<string, number> | null,
  basicChests?: Record<string, number> | null
): RarityTierRow[] {
  const merged = new Map<string, { label: string; order: number; color: string; count: number }>();

  const ingest = (source?: Record<string, number> | null, prefixFallback?: string) => {
    if (!source || typeof source !== "object") return;
    for (const [rawKey, rawVal] of Object.entries(source)) {
      const count = typeof rawVal === "number" && Number.isFinite(rawVal) ? Math.max(0, rawVal) : 0;
      const norm = rawKey.trim().toLowerCase();
      const meta = CHEST_TIER_META[norm];
      const label = meta ? meta.label : prefixFallback ? `${prefixFallback} ${rawKey}` : rawKey;
      const key = meta ? meta.label.toLowerCase() : norm;
      const prev = merged.get(key);
      if (prev) {
        prev.count += count;
      } else {
        merged.set(key, {
          label,
          order: meta?.order ?? 10,
          color: meta?.color ?? WUWA_ACCENT,
          count,
        });
      }
    }
  };

  ingest(chests);
  ingest(basicChests);

  return Array.from(merged.entries())
    .sort((a, b) => a[1].order - b[1].order || a[1].label.localeCompare(b[1].label))
    .map(([key, item]) => ({
      key,
      label: item.label,
      count: item.count,
      color: item.color,
    }));
}

function buildTidalRows(map?: Record<string, number> | null): RarityTierRow[] {
  if (!map || typeof map !== "object") return [];
  return Object.entries(map)
    .map(([rawKey, rawVal]) => {
      const norm = rawKey.trim().toLowerCase();
      const meta = CHEST_TIER_META[norm];
      const count = typeof rawVal === "number" && Number.isFinite(rawVal) ? Math.max(0, rawVal) : 0;
      return {
        key: rawKey,
        label: meta ? meta.label : rawKey,
        order: meta?.order ?? 10,
        color: meta?.color ?? WUWA_ACCENT,
        count,
      };
    })
    .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label))
    .map(({ key, label, count, color }) => ({ key, label, count, color }));
}

function getBannerBadge(poolType: number): { label: string; color: string } {
  switch (poolType) {
    case 1:
      return { label: "Featured Resonator", color: WUWA_GOLD };
    case 2:
      return { label: "Featured Weapon", color: WUWA_ACCENT };
    case 3:
      return { label: "Standard Resonator", color: WUWA_PURPLE };
    case 4:
      return { label: "Standard Weapon", color: "var(--tone-info)" };
    case 5:
      return { label: "Novice", color: "var(--text-muted)" };
    case 6:
      return { label: "Choice", color: "var(--text-muted)" };
    default:
      return { label: `Pool ${poolType}`, color: "var(--text-muted)" };
  }
}

function pullBadgeTone(pity: number): string {
  if (pity <= 35) return "text-[var(--tone-success)] bg-[var(--tone-success)]/12";
  if (pity >= WUWA_SOFT_PITY) return "text-[var(--tone-error)] bg-[var(--tone-error)]/12";
  return "text-[var(--text-secondary)] bg-[var(--bg-elevated)]";
}

/* ===========================
   1. KURO PASS CONNECT CARD (SETTINGS & INLINE)
=========================== */

export interface WuwaConnectCardProps {
  status?: WuwaStatus | null;
  syncing?: boolean;
  onStatusChange?: (status: WuwaStatus, profile?: WuwaProfile | null) => void;
  onDisconnect?: () => Promise<void>;
  onRefresh?: () => void;
  compact?: boolean;
}

export function WuwaConnectCard({
  status: statusProp,
  syncing = false,
  onStatusChange,
  onDisconnect,
  onRefresh,
  compact = false,
}: WuwaConnectCardProps) {
  const [localStatus, setLocalStatus] = useState<WuwaStatus | null>(
    statusProp ?? null
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [region, setRegion] = useState("");
  const [authStep, setAuthStep] = useState<"idle" | "signing-in" | "geetest">(
    "idle"
  );
  const [disconnecting, setDisconnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (statusProp !== undefined) {
      setLocalStatus(statusProp);
      return;
    }
    let active = true;
    getWuwaStatus()
      .then((res) => {
        if (active && mountedRef.current) setLocalStatus(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [statusProp]);

  const effectiveStatus = statusProp !== undefined ? statusProp : localStatus;
  const connected = Boolean(effectiveStatus?.connected);
  const busy = authStep !== "idle";

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setErrorMsg("Enter a valid Kuro Pass email address.");
      return;
    }
    if (!password) {
      setErrorMsg("Enter your Kuro Pass password.");
      return;
    }

    setErrorMsg(null);
    setAuthStep("signing-in");

    try {
      const selectedRegion = region.trim() ? region.trim() : null;
      let res = await wuwaLogin(trimmedEmail, password, selectedRegion, null);

      if (!mountedRef.current) return;

      if (res.needs_geetest) {
        setAuthStep("geetest");
        const geetest = await openWuwaGeetest();
        if (!mountedRef.current) return;
        setAuthStep("signing-in");
        res = await wuwaLogin(trimmedEmail, password, selectedRegion, geetest);
        if (!mountedRef.current) return;
      }

      if (!res.ok) {
        const msg = res.message || "Kuro Pass sign-in failed.";
        setErrorMsg(msg);
        toast.error(msg);
        return;
      }

      setPassword("");
      setErrorMsg(null);

      const nextStatus: WuwaStatus = res.status ?? {
        connected: true,
        uid: res.profile?.uid ?? null,
        name: res.profile?.name ?? null,
        region: res.profile?.region ?? selectedRegion,
        level: res.profile?.level ?? null,
        last_synced: res.profile?.fetched_at ?? new Date().toISOString(),
        has_convene_cache: effectiveStatus?.has_convene_cache ?? false,
      };
      setLocalStatus(nextStatus);
      onStatusChange?.(nextStatus, res.profile ?? null);
      toast.success(
        nextStatus.name
          ? `Connected to Kuro Pass as ${nextStatus.name}`
          : "Connected to Kuro Pass"
      );
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = formatErrorMessage(err, "Could not sign in to Kuro Pass.");
      if (isCancelledError(msg)) {
        toast.info("Verification cancelled.");
      } else {
        setErrorMsg(msg);
        toast.error(msg);
      }
    } finally {
      if (mountedRef.current) {
        setAuthStep("idle");
      }
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      if (onDisconnect) {
        await onDisconnect();
      } else {
        await disconnectWuwa();
      }
      if (!mountedRef.current) return;
      const cleared: WuwaStatus = {
        connected: false,
        uid: null,
        name: null,
        region: null,
        level: null,
        last_synced: null,
        has_convene_cache: effectiveStatus?.has_convene_cache ?? false,
      };
      setLocalStatus(cleared);
      onStatusChange?.(cleared, null);
      toast.success("Disconnected Kuro Pass account");
    } catch (err) {
      if (!mountedRef.current) return;
      toast.error(formatErrorMessage(err, "Could not disconnect Kuro Pass."));
    } finally {
      if (mountedRef.current) setDisconnecting(false);
    }
  };

  return (
    <section className="surface-card relative rounded-xl overflow-hidden">
      <div
        aria-hidden="true"
        className={cn(
          "chrome-dither pointer-events-none absolute right-0 top-0 h-28 w-56 max-w-[65%]",
          connected ? "opacity-25" : "opacity-[0.34]"
        )}
        style={{
          maskImage: WUWA_DITHER_TR_MASK,
          WebkitMaskImage: WUWA_DITHER_TR_MASK,
          backgroundPosition: "112px 64px",
        }}
      />

      <div className="relative z-10 flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)]">
            <span
              aria-hidden="true"
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: WUWA_ACCENT }}
            />
            <span className="truncate">Wuthering Waves (Kuro Pass)</span>
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            Live Waveplates, Pioneer Podcast, and Solaris-3 dossier via Kuro's official Global launcher API.
          </p>
        </div>

        {connected && (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[11.5px] text-[var(--tone-success)]">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Connected
          </span>
        )}
      </div>

      {connected && effectiveStatus ? (
        <div className="relative z-10 p-5 space-y-4">
          <div
            style={{
              borderColor: `color-mix(in srgb, ${WUWA_ACCENT} 42%, transparent)`,
            }}
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border bg-[var(--bg-hover)]/80 px-3.5 py-2.5 text-[12.5px]"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: WUWA_ACCENT }}
              />
              <span className="font-medium text-[var(--text-primary)] truncate">
                {effectiveStatus.name || "Rover"}
              </span>
              {effectiveStatus.uid && (
                <span className="font-mono-tech text-[11px] text-[var(--text-subtle)]">
                  UID {effectiveStatus.uid}
                </span>
              )}
            </div>

            <div className="tabular-nums-ui flex flex-wrap items-center gap-2.5 text-[11.5px] text-[var(--text-muted)] shrink-0">
              {effectiveStatus.level != null && effectiveStatus.level > 0 && (
                <span>Union Lv. {effectiveStatus.level}</span>
              )}
              {effectiveStatus.region && (
                <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
                  {effectiveStatus.region}
                </span>
              )}
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                style={{
                  color: WUWA_ACCENT,
                  backgroundColor: "var(--wuwa-accent-soft)",
                }}
              >
                <CheckCircle2 className="h-2.5 w-2.5" />
                Active
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              {onRefresh && (
                <button
                  type="button"
                  disabled={syncing}
                  onClick={onRefresh}
                  className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  <RefreshCw
                    className={cn("h-3 w-3", syncing ? "animate-spin" : "")}
                  />
                  <span>{syncing ? "Syncing…" : "Sync now"}</span>
                </button>
              )}
              {effectiveStatus.last_synced && (
                <span className="text-[11px] text-[var(--text-subtle)]">
                  Updated {formatRelativeTimestamp(effectiveStatus.last_synced)}
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={disconnecting}
              onClick={() => void handleDisconnect()}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 text-[12px] text-[var(--danger-text)] hover:bg-[var(--danger-hover)] disabled:opacity-45"
            >
              <Unlink className="h-3 w-3" />
              <span>{disconnecting ? "Disconnecting…" : "Disconnect"}</span>
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className={cn("relative z-10 space-y-3.5", compact ? "p-4" : "p-5")}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="wuwa-kuro-email"
                className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-secondary)]"
              >
                <Mail className="h-3 w-3 text-[var(--text-subtle)]" />
                <span>Kuro Pass Email</span>
              </label>
              <input
                id="wuwa-kuro-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={busy}
                autoComplete="username"
                placeholder="rover@example.com"
                className="h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none transition-colors focus:border-[var(--border-strong)] disabled:opacity-50"
              />
            </div>

            <div className="space-y-1.5">
              <span className="block text-[11.5px] font-medium text-[var(--text-secondary)]">
                Password
              </span>
              <SecretField
                value={password}
                onChange={setPassword}
                kind="token"
                size="md"
                placeholder="Kuro Pass password"
                ariaLabel="Kuro Pass password"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="space-y-1.5 w-full sm:w-auto">
              <span className="block text-[11.5px] font-medium text-[var(--text-secondary)]">
                Region <span className="font-normal text-[var(--text-subtle)]">(optional)</span>
              </span>
              <HalcyonSelect
                value={region}
                onChange={setRegion}
                options={WUWA_REGION_OPTIONS}
                searchable={false}
                placeholder="Auto-detect region"
                className="sm:w-[220px]"
              />
            </div>

            <div className="flex items-center gap-2">
              {authStep === "geetest" ? (
                <div
                  style={{
                    borderColor: `color-mix(in srgb, ${WUWA_ACCENT} 42%, transparent)`,
                    backgroundColor: "var(--wuwa-accent-soft)",
                  }}
                  className="inline-flex h-9 items-center gap-2 rounded-lg border px-3.5 text-[12px] font-medium text-[var(--text-primary)]"
                >
                  <ThinkingOrb variant="braille" color={WUWA_ACCENT_HEX} />
                  <span>Complete verification in popup…</span>
                </div>
              ) : (
                <button
                  type="submit"
                  disabled={busy || !email.trim() || !password}
                  className="btn-press btn-tactile inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[12.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
                >
                  {authStep === "signing-in" ? (
                    <>
                      <ThinkingOrb variant="braille" color="#131215" />
                      <span>Signing in…</span>
                    </>
                  ) : (
                    <>
                      <LogIn className="h-3.5 w-3.5" />
                      <span>Sign in with Kuro Pass</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)]/80 px-3 py-2 text-[12px] text-[var(--danger-text)]">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-3 py-2 text-[11.5px] text-[var(--text-muted)]">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--tone-success)]" />
            <span>
              Password is never stored — only session token is kept locally.
            </span>
          </div>
        </form>
      )}
    </section>
  );
}

/* ===========================
   2. LIVE WAVEPLATES & CRYSTAL SOLVENT CARD
=========================== */

function WaveplatesCard({
  profile,
  nowMs,
}: {
  profile: WuwaProfile;
  nowMs: number;
}) {
  const maxPrimary = profile.max_waveplates > 0 ? profile.max_waveplates : 240;
  const maxStored =
    profile.max_stored_waveplates > 0 ? profile.max_stored_waveplates : 480;

  const primary = computeLiveEnergy(
    profile.waveplates,
    maxPrimary,
    profile.waveplates_recover_ts,
    profile.fetched_at,
    WAVEPLATE_REGEN_SEC,
    nowMs
  );

  const stored = computeLiveEnergy(
    profile.stored_waveplates,
    maxStored,
    profile.stored_waveplates_recover_ts,
    profile.fetched_at,
    STORED_WAVEPLATE_REGEN_SEC,
    nowMs
  );

  const primaryPct = Math.min(100, Math.round((primary.current / maxPrimary) * 100));
  const storedPct = Math.min(100, Math.round((stored.current / maxStored) * 100));
  const isFull = primary.current >= maxPrimary;
  const isNearCap = !isFull && primaryPct >= 90;
  const fullAtLabel = formatFullAtClock(primary.remainingSec, nowMs);

  const primaryColor = isFull
    ? "var(--tone-warning)"
    : isNearCap
    ? "var(--tone-warning)"
    : WUWA_ACCENT;

  return (
    <section className="surface-card-lifted relative overflow-hidden rounded-xl">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(460px 180px at 8% 0%, color-mix(in srgb, ${WUWA_ACCENT} 12%, transparent), transparent 72%)`,
        }}
      />
      <div
        aria-hidden="true"
        className="chrome-dither pointer-events-none absolute right-0 top-0 h-28 w-52 max-w-[60%] opacity-[0.30]"
        style={{
          maskImage: WUWA_DITHER_TR_MASK,
          WebkitMaskImage: WUWA_DITHER_TR_MASK,
          backgroundPosition: "36px 96px",
        }}
      />

      <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
        {/* Primary Waveplates */}
        <div className="lg:col-span-7 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg"
                style={{
                  color: WUWA_ACCENT,
                  backgroundColor: "var(--wuwa-accent-soft)",
                }}
              >
                <GameEnergyIcon gameId="WutheringWaves" className="h-4 w-4" />
              </span>
              <div>
                <h3 className="text-[13.5px] font-medium text-[var(--text-primary)] leading-tight">
                  Waveplates
                </h3>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Regenerates 1 every 6m
                </div>
              </div>
            </div>

            <span
              className={cn(
                "tabular-nums-ui inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium",
                isFull
                  ? "bg-[var(--tone-warning)]/14 text-[var(--tone-warning)]"
                  : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
              )}
            >
              <Clock className="h-3 w-3 shrink-0 opacity-80" />
              <span>
                {isFull
                  ? "Capped (overflowing)"
                  : `Full in ${formatDurationShort(primary.remainingSec)}`}
              </span>
            </span>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="tabular-nums-ui flex items-baseline gap-1.5">
                <span
                  className="font-display text-[28px] font-semibold leading-none tracking-[-0.03em]"
                  style={{ color: primaryColor }}
                >
                  {primary.current}
                </span>
                <span className="text-[13.5px] text-[var(--text-muted)]">
                  / {maxPrimary}
                </span>
              </div>

              <div className="tabular-nums-ui text-[11.5px] text-[var(--text-muted)]">
                {isFull
                  ? "Spend to avoid overflow"
                  : fullAtLabel ??
                    `+1 in ${formatDurationShort(primary.nextPointSec)}`}
              </div>
            </div>

            <div
              role="progressbar"
              aria-label="Waveplates"
              aria-valuenow={primary.current}
              aria-valuemin={0}
              aria-valuemax={maxPrimary}
              className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)]/80"
            >
              <div
                className="h-full rounded-full transition-[width] duration-300 ease-[var(--ease-out)]"
                style={{
                  width: `${primaryPct}%`,
                  backgroundColor: primaryColor,
                }}
              />
            </div>
          </div>
        </div>

        {/* Crystal Solvent / Stored Waveplates */}
        <div className="lg:col-span-5 p-4 sm:p-5 flex flex-col justify-between gap-3 bg-[var(--bg-recessed)]/55">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                Crystal Solvent
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Reserve overflow · 1 per 12m
              </div>
            </div>
            <span className="tabular-nums-ui rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
              {storedPct}%
            </span>
          </div>

          <div className="space-y-2">
            <div className="tabular-nums-ui flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1.5">
                <span className="font-display text-[22px] font-semibold leading-none text-[var(--text-primary)]">
                  {stored.current}
                </span>
                <span className="text-[12px] text-[var(--text-muted)]">
                  / {maxStored}
                </span>
              </div>
              <span className="text-[11px] text-[var(--text-subtle)]">
                {stored.current >= maxStored
                  ? "Reserve full"
                  : isFull && stored.remainingSec > 0
                  ? `Full in ${formatDurationShort(stored.remainingSec)}`
                  : "Accumulates when capped"}
              </span>
            </div>

            <div
              role="progressbar"
              aria-label="Crystal Solvent reserve"
              aria-valuenow={stored.current}
              aria-valuemin={0}
              aria-valuemax={maxStored}
              className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)]/80"
            >
              <div
                className="h-full rounded-full transition-[width] duration-300 ease-[var(--ease-out)]"
                style={{
                  width: `${storedPct}%`,
                  backgroundColor: WUWA_PURPLE,
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ===========================
   3. DAILY & WEEKLY TELEMETRY STRIP
=========================== */

function TelemetryStrip({ profile }: { profile: WuwaProfile }) {
  const maxAct =
    profile.max_activity_points > 0 ? profile.max_activity_points : 100;
  const actPct = Math.min(100, Math.round((profile.activity_points / maxAct) * 100));
  const dailyDone = profile.activity_points >= maxAct;

  const weeklyLeft = Math.max(0, profile.weekly_challenge_left);
  const weeklyClaimed = Math.max(0, WEEKLY_CHALLENGE_MAX - weeklyLeft);
  const weeklyDone = weeklyLeft === 0;

  const bp = profile.battle_pass;
  const bpWeekLimit = bp && bp.week_exp_limit > 0 ? bp.week_exp_limit : 10000;
  const bpWeekPct = bp
    ? Math.min(100, Math.round((bp.week_exp / bpWeekLimit) * 100))
    : 0;
  const bpWeekDone = bp ? bp.week_exp >= bpWeekLimit : false;

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
      {/* Daily Activity */}
      <section className="surface-card rounded-xl p-4 flex flex-col justify-between gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-primary)]">
            <CheckCircle2
              className="h-3.5 w-3.5 shrink-0"
              style={{ color: dailyDone ? "var(--tone-success)" : WUWA_ACCENT }}
            />
            <span>Daily Activity</span>
          </span>
          <span
            className={cn(
              "rounded-md px-2 py-0.5 text-[10.5px] font-medium",
              dailyDone
                ? "bg-[var(--tone-success)]/14 text-[var(--tone-success)]"
                : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
            )}
          >
            {dailyDone ? "Complete" : `${Math.max(0, maxAct - profile.activity_points)} left`}
          </span>
        </div>

        <div className="space-y-2">
          <div className="tabular-nums-ui flex items-baseline gap-1.5">
            <span
              className="font-display text-[22px] font-semibold leading-none"
              style={{ color: dailyDone ? "var(--tone-success)" : "var(--text-primary)" }}
            >
              {profile.activity_points}
            </span>
            <span className="text-[12px] text-[var(--text-muted)]">/ {maxAct}</span>
          </div>

          <div
            role="progressbar"
            aria-label="Daily Activity"
            aria-valuenow={profile.activity_points}
            aria-valuemin={0}
            aria-valuemax={maxAct}
            className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]"
          >
            <div
              className="h-full rounded-full transition-[width] duration-300 ease-[var(--ease-out)]"
              style={{
                width: `${actPct}%`,
                backgroundColor: dailyDone ? "var(--tone-success)" : WUWA_ACCENT,
              }}
            />
          </div>
        </div>
      </section>

      {/* Weekly Boss Challenges */}
      <section className="surface-card rounded-xl p-4 flex flex-col justify-between gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-primary)]">
            <Swords
              className="h-3.5 w-3.5 shrink-0"
              style={{ color: weeklyDone ? "var(--tone-success)" : WUWA_GOLD }}
            />
            <span>Weekly Challenges</span>
          </span>
          <span
            className={cn(
              "rounded-md px-2 py-0.5 text-[10.5px] font-medium",
              weeklyDone
                ? "bg-[var(--tone-success)]/14 text-[var(--tone-success)]"
                : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
            )}
          >
            {weeklyDone ? "All claimed" : `${weeklyLeft} remaining`}
          </span>
        </div>

        <div className="space-y-2.5">
          <div className="tabular-nums-ui flex items-baseline gap-1.5">
            <span
              className="font-display text-[22px] font-semibold leading-none"
              style={{ color: weeklyDone ? "var(--tone-success)" : "var(--text-primary)" }}
            >
              {weeklyLeft}
            </span>
            <span className="text-[12px] text-[var(--text-muted)]">
              / {WEEKLY_CHALLENGE_MAX} left
            </span>
          </div>

          <div className="flex items-center gap-1.5" aria-hidden="true">
            {Array.from({ length: WEEKLY_CHALLENGE_MAX }).map((_, idx) => {
              const claimed = idx < weeklyClaimed;
              return (
                <span
                  key={idx}
                  className="h-1.5 flex-1 rounded-full transition-colors"
                  style={{
                    backgroundColor: claimed
                      ? "var(--tone-success)"
                      : "var(--bg-elevated)",
                  }}
                />
              );
            })}
          </div>
        </div>
      </section>

      {/* Pioneer Podcast (Battle Pass) */}
      <section className="surface-card rounded-xl p-4 flex flex-col justify-between gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-primary)]">
            <Trophy className="h-3.5 w-3.5 shrink-0" style={{ color: WUWA_GOLD }} />
            <span>Pioneer Podcast</span>
          </span>
          {bp ? (
            <span
              className={cn(
                "tabular-nums-ui rounded-md px-2 py-0.5 text-[10.5px] font-medium",
                bp.is_open
                  ? "bg-[var(--wuwa-accent-soft)] text-[var(--wuwa-accent)]"
                  : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
              )}
            >
              {bp.is_open ? "Active" : "Ended"}
            </span>
          ) : (
            <span className="rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[10.5px] text-[var(--text-subtle)]">
              Unavailable
            </span>
          )}
        </div>

        {bp ? (
          <div className="space-y-2">
            <div className="tabular-nums-ui flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1.5">
                <span className="font-display text-[22px] font-semibold leading-none text-[var(--text-primary)]">
                  Lv. {bp.level}
                </span>
                {bp.exp_limit > 0 && (
                  <span className="text-[11px] text-[var(--text-subtle)]">
                    ({bp.exp}/{bp.exp_limit} XP)
                  </span>
                )}
              </div>
              <span
                className={cn(
                  "text-[11px]",
                  bpWeekDone
                    ? "font-medium text-[var(--tone-success)]"
                    : "text-[var(--text-muted)]"
                )}
              >
                {bp.week_exp.toLocaleString()} / {bpWeekLimit.toLocaleString()} wk
              </span>
            </div>

            <div
              role="progressbar"
              aria-label="Pioneer Podcast weekly XP"
              aria-valuenow={bp.week_exp}
              aria-valuemin={0}
              aria-valuemax={bpWeekLimit}
              className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]"
            >
              <div
                className="h-full rounded-full transition-[width] duration-300 ease-[var(--ease-out)]"
                style={{
                  width: `${bpWeekPct}%`,
                  backgroundColor: bpWeekDone ? "var(--tone-success)" : WUWA_GOLD,
                }}
              />
            </div>
          </div>
        ) : (
          <div className="text-[12px] text-[var(--text-muted)]">
            No active Battle Pass telemetry reported.
          </div>
        )}
      </section>
    </div>
  );
}

/* ===========================
   4. SOLARIS-3 EXPLORATION & COLLECTION DOSSIER
=========================== */

function ExplorationDossier({ profile }: { profile: WuwaProfile }) {
  const chestRows = useMemo(
    () => buildChestRows(profile.chests, profile.basic_chests),
    [profile.chests, profile.basic_chests]
  );
  const totalChests = useMemo(
    () => chestRows.reduce((acc, r) => acc + r.count, 0),
    [chestRows]
  );

  const tidalRows = useMemo(
    () => buildTidalRows(profile.tidal_heritages),
    [profile.tidal_heritages]
  );
  const totalTidal = useMemo(
    () => tidalRows.reduce((acc, r) => acc + r.count, 0),
    [tidalRows]
  );

  const joinDate = formatJoinDate(profile.create_time);

  return (
    <section className="surface-card relative overflow-hidden rounded-xl">
      <div
        aria-hidden="true"
        className="chrome-dither pointer-events-none absolute right-0 bottom-0 h-28 w-52 max-w-[60%] opacity-[0.26]"
        style={{
          maskImage: WUWA_DITHER_BR_MASK,
          WebkitMaskImage: WUWA_DITHER_BR_MASK,
          backgroundPosition: "168px 48px",
        }}
      />

      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 sm:px-5 py-3">
        <div className="flex items-center gap-2">
          <Compass className="h-3.5 w-3.5 shrink-0" style={{ color: WUWA_ACCENT }} />
          <h3 className="text-[13px] font-medium text-[var(--text-primary)]">
            Solaris-3 Exploration &amp; Collection
          </h3>
        </div>
        {joinDate && (
          <span className="text-[11px] text-[var(--text-subtle)]">
            Awakened {joinDate} · {profile.active_days.toLocaleString()} active days
          </span>
        )}
      </div>

      <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
        {/* Account & Collection Totals */}
        <div className="lg:col-span-4 p-4 sm:p-5 space-y-3">
          <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-subtle)]">
            Collection
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="surface-strip rounded-lg px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <Users className="h-3 w-3 shrink-0" style={{ color: WUWA_ACCENT }} />
                <span>Resonators</span>
              </div>
              <div className="font-display tabular-nums-ui mt-1 text-[20px] font-semibold leading-none text-[var(--text-primary)]">
                {profile.character_count.toLocaleString()}
              </div>
            </div>

            <div className="surface-strip rounded-lg px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <Sparkles className="h-3 w-3 shrink-0" style={{ color: WUWA_GOLD }} />
                <span>Sonance Caskets</span>
              </div>
              <div className="font-display tabular-nums-ui mt-1 text-[20px] font-semibold leading-none text-[var(--text-primary)]">
                {profile.sonance_casket_count.toLocaleString()}
              </div>
            </div>

            <div className="surface-strip rounded-lg px-3 py-2.5">
              <div className="text-[11px] text-[var(--text-muted)]">
                Active Days
              </div>
              <div className="font-display tabular-nums-ui mt-1 text-[18px] font-semibold leading-none text-[var(--text-primary)]">
                {profile.active_days.toLocaleString()}
              </div>
            </div>

            <div className="surface-strip rounded-lg px-3 py-2.5">
              <div className="text-[11px] text-[var(--text-muted)]">
                SOL3 Phase
              </div>
              <div className="font-display tabular-nums-ui mt-1 text-[18px] font-semibold leading-none text-[var(--text-primary)]">
                {profile.world_level > 0 ? `Phase ${profile.world_level}` : "—"}
              </div>
            </div>
          </div>
        </div>

        {/* Supply Chests by Rarity */}
        <div className="lg:col-span-4 p-4 sm:p-5 space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-subtle)]">
              <Package className="h-3 w-3 shrink-0" />
              <span>Supply Chests</span>
            </span>
            <span className="tabular-nums-ui text-[13px] font-semibold text-[var(--text-primary)]">
              {totalChests.toLocaleString()}
            </span>
          </div>

          {chestRows.length > 0 ? (
            <div className="space-y-2">
              {chestRows.map((row) => {
                const share =
                  totalChests > 0 ? Math.round((row.count / totalChests) * 100) : 0;
                return (
                  <div key={row.key} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: row.color }}
                        />
                        <span className="text-[var(--text-secondary)] truncate">
                          {row.label}
                        </span>
                      </span>
                      <span className="tabular-nums-ui font-medium text-[var(--text-primary)] shrink-0">
                        {row.count.toLocaleString()}
                      </span>
                    </div>
                    <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.max(row.count > 0 ? 3 : 0, share)}%`,
                          backgroundColor: row.color,
                          opacity: 0.82,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="m-0 text-[12px] text-[var(--text-muted)]">
              No supply chest breakdown reported yet.
            </p>
          )}
        </div>

        {/* Tidal Heritages */}
        <div className="lg:col-span-4 p-4 sm:p-5 space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-subtle)]">
              Tidal Heritages
            </span>
            <span className="tabular-nums-ui text-[13px] font-semibold text-[var(--text-primary)]">
              {totalTidal.toLocaleString()}
            </span>
          </div>

          {tidalRows.length > 0 ? (
            <div className="space-y-2">
              {tidalRows.map((row) => {
                const share =
                  totalTidal > 0 ? Math.round((row.count / totalTidal) * 100) : 0;
                return (
                  <div key={row.key} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: row.color }}
                        />
                        <span className="text-[var(--text-secondary)] truncate">
                          {row.label}
                        </span>
                      </span>
                      <span className="tabular-nums-ui font-medium text-[var(--text-primary)] shrink-0">
                        {row.count.toLocaleString()}
                      </span>
                    </div>
                    <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.max(row.count > 0 ? 3 : 0, share)}%`,
                          backgroundColor: row.color,
                          opacity: 0.82,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="m-0 text-[12px] text-[var(--text-muted)]">
              No Tidal Heritage records reported yet.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

/* ===========================
   5. CONVENE & PITY TRACKER TAB
=========================== */

function ConveneBannerCard({ banner }: { banner: WuwaConveneBanner }) {
  const hardPity = banner.hard_pity > 0 ? banner.hard_pity : 80;
  const pct = Math.min(100, Math.round((banner.pity_5 / hardPity) * 100));
  const softPct = Math.min(98, Math.max(2, (WUWA_SOFT_PITY / hardPity) * 100));
  const inSoftPity = banner.pity_5 >= WUWA_SOFT_PITY;
  const badge = getBannerBadge(banner.pool_type);
  const fiveStars = banner.five_stars ?? [];
  const isSparse = fiveStars.length === 0;

  return (
    <article className="surface-card relative flex flex-col justify-between overflow-hidden rounded-xl">
      <span
        aria-hidden="true"
        className="block h-[2px] w-full shrink-0"
        style={{
          backgroundColor: inSoftPity ? "var(--tone-warning)" : badge.color,
          opacity: 0.82,
        }}
      />

      {isSparse && (
        <div
          aria-hidden="true"
          className="chrome-dither pointer-events-none absolute right-0 bottom-0 h-24 w-44 max-w-[75%] opacity-25"
          style={{
            maskImage: WUWA_DITHER_BR_MASK,
            WebkitMaskImage: WUWA_DITHER_BR_MASK,
            backgroundPosition: `${(banner.pool_type * 59) % 240}px ${(banner.pool_type * 97) % 240}px`,
          }}
        />
      )}

      <div className="relative z-10 p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-[13px] font-medium text-[var(--text-primary)] truncate">
              {banner.name || badge.label}
            </h3>
            <div className="tabular-nums-ui mt-0.5 text-[11px] text-[var(--text-muted)]">
              {banner.total_pulls.toLocaleString()} pull
              {banner.total_pulls === 1 ? "" : "s"}
              {banner.avg_pity_5 != null && (
                <span> · Avg 5★ {banner.avg_pity_5.toFixed(1)}</span>
              )}
            </div>
          </div>

          <span
            className="shrink-0 rounded-md px-2 py-0.5 text-[10px] font-medium"
            style={{
              color: inSoftPity ? "var(--tone-warning)" : badge.color,
              backgroundColor: inSoftPity
                ? "color-mix(in srgb, var(--tone-warning) 15%, transparent)"
                : `color-mix(in srgb, ${badge.color} 14%, transparent)`,
            }}
          >
            {inSoftPity ? "Soft Pity" : badge.label.split(" ")[0]}
          </span>
        </div>

        {/* 5-star & 4-star pity counters */}
        <div className="space-y-2">
          <div className="tabular-nums-ui flex items-baseline justify-between gap-2">
            <div>
              <span
                className={cn(
                  "font-display text-[24px] font-semibold leading-none tracking-[-0.025em]",
                  inSoftPity
                    ? "text-[var(--tone-warning)]"
                    : "text-[var(--text-primary)]"
                )}
              >
                {banner.pity_5}
              </span>
              <span className="ml-1 text-[11.5px] text-[var(--text-subtle)]">
                / {hardPity} 5★
              </span>
            </div>

            <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
              4★ {banner.pity_4}/10
            </span>
          </div>

          <div
            className="relative h-1.5 w-full rounded-full bg-[var(--bg-canvas)]/80"
            title={`Soft pity begins at ${WUWA_SOFT_PITY}/${hardPity}`}
          >
            <div className="h-full w-full overflow-hidden rounded-full">
              <div
                className="h-full rounded-full transition-[width] duration-300 ease-[var(--ease-out)]"
                style={{
                  width: `${pct}%`,
                  backgroundColor: inSoftPity
                    ? "var(--tone-warning)"
                    : badge.color,
                }}
              />
            </div>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-[-1px] bottom-[-1px] w-px bg-[var(--text-subtle)]/65"
              style={{ left: `${softPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Recent 5-star pull pills */}
      <div className="relative z-10 border-t border-[var(--border-subtle)] bg-[var(--bg-recessed)]/50 px-4 py-2.5">
        {fiveStars.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {fiveStars.slice(0, 6).map((pull, idx) => (
              <span
                key={`${pull.resource_id}-${pull.time}-${idx}`}
                title={`${pull.name} at ${pull.pity} pity (${pull.time})`}
                className={cn(
                  "tabular-nums-ui inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-medium",
                  pullBadgeTone(pull.pity)
                )}
              >
                <span className="max-w-[128px] truncate">{pull.name}</span>
                <span className="opacity-80">{pull.pity}</span>
              </span>
            ))}
          </div>
        ) : (
          <div className="text-[11px] text-[var(--text-subtle)]">
            No 5★ pulls recorded in this pool yet.
          </div>
        )}
      </div>
    </article>
  );
}

function ConveneTabSection({
  convene,
  syncing,
  onSync,
}: {
  convene: WuwaConveneSummary | null;
  syncing: boolean;
  onSync: (manualUrl?: string | null) => Promise<void>;
}) {
  const [manualOpen, setManualOpen] = useState(false);
  const [manualUrl, setManualUrl] = useState("");

  const visibleBanners = useMemo(() => {
    if (!convene?.banners?.length) return [];
    const ordered = [...convene.banners].sort((a, b) => a.pool_type - b.pool_type);
    return ordered.filter((b) => b.total_pulls > 0 || b.pool_type <= 4);
  }, [convene]);

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        toast.info("Your clipboard is empty");
        return;
      }
      setManualUrl(text.trim());
      toast.success("Pasted Convene URL from clipboard");
    } catch {
      toast.error("Couldn't read clipboard — press Ctrl+V instead");
    }
  };

  const handleManualSync = async () => {
    const trimmed = manualUrl.trim();
    if (!trimmed) {
      toast.error("Paste your Convene history URL first");
      return;
    }
    await onSync(trimmed);
  };

  const hasData = Boolean(convene && convene.total_pulls > 0 && visibleBanners.length > 0);

  return (
    <div className="space-y-4">
      {/* Action Header Bar */}
      <section className="surface-card relative overflow-hidden rounded-xl p-4">
        <div
          aria-hidden="true"
          className="chrome-dither pointer-events-none absolute right-0 top-0 h-24 w-48 max-w-[60%] opacity-[0.26]"
          style={{
            maskImage: WUWA_DITHER_TR_MASK,
            WebkitMaskImage: WUWA_DITHER_TR_MASK,
            backgroundPosition: "84px 128px",
          }}
        />

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: WUWA_ACCENT }}
              />
              <h3 className="text-[13.5px] font-medium text-[var(--text-primary)]">
                Convene History &amp; Pity
              </h3>
              {convene?.player_id && (
                <span className="font-mono-tech rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
                  UID {convene.player_id}
                </span>
              )}
              {convene?.region && (
                <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-muted)]">
                  {convene.region}
                </span>
              )}
            </div>
            <p className="mt-1 m-0 text-[12px] text-[var(--text-muted)]">
              {convene?.synced_at
                ? `${convene.total_pulls.toLocaleString()} total pulls · Synced ${formatRelativeTimestamp(convene.synced_at)}`
                : "Reads your local Client.log — works standalone even without signing into Kuro Pass."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={syncing}
              onClick={() => void onSync(null)}
              className="btn-press btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-45"
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", syncing ? "animate-spin" : "")}
              />
              <span>{syncing ? "Syncing…" : "Sync from Client.log"}</span>
            </button>

            <button
              type="button"
              onClick={() => setManualOpen((v) => !v)}
              aria-expanded={manualOpen}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>Manual URL</span>
              <ChevronDown
                className={cn(
                  "h-3 w-3 transition-transform duration-150",
                  manualOpen ? "rotate-180" : ""
                )}
              />
            </button>
          </div>
        </div>

        {/* Collapsible manual Convene URL paste box */}
        <div className="collapsible-grid" data-open={manualOpen}>
          <div>
            <div className="surface-strip relative z-10 mt-3 rounded-lg p-3 space-y-2">
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <input
                  type="text"
                  value={manualUrl}
                  onChange={(e) => setManualUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleManualSync();
                    }
                  }}
                  aria-label="Wuthering Waves Convene history URL"
                  placeholder="https://aki-gm-resources-oversea.aki-game.net/aki/gacha/index.html#/record?..."
                  className="font-mono-tech h-8 flex-1 min-w-[200px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
                />
                <button
                  type="button"
                  onClick={() => void handlePaste()}
                  className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <ClipboardPaste className="h-3.5 w-3.5" />
                  <span>Paste</span>
                </button>
                <button
                  type="button"
                  disabled={syncing || !manualUrl.trim()}
                  onClick={() => void handleManualSync()}
                  className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[11.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
                >
                  <span>Sync URL</span>
                </button>
              </div>
              <p className="m-0 text-[11px] text-[var(--text-subtle)]">
                Tip: Open <strong className="font-medium text-[var(--text-secondary)]">Convene → History</strong> in-game first so Wuthering Waves writes a fresh link to <span className="font-mono-tech">Client.log</span>.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Banners or Empty State */}
      {hasData ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {visibleBanners.map((banner) => (
            <ConveneBannerCard key={banner.pool_type} banner={banner} />
          ))}
        </div>
      ) : (
        <ProfileEmptyState
          variant="empty"
          title="No Convene history synced yet"
          description="Open your in-game Convene History page once on PC, then click Sync from Client.log above — or paste your Convene URL manually to track 5★ & 4★ pity across all banners."
          onRetry={() => void onSync(null)}
          retrying={syncing}
        />
      )}
    </div>
  );
}

/* ===========================
   6. MAIN DEDICATED PROFILE VIEW
=========================== */

export interface WuwaProfileViewProps {
  status?: WuwaStatus | null;
  profile?: WuwaProfile | null;
  syncing?: boolean;
  onStatusChange?: (status: WuwaStatus, profile?: WuwaProfile | null) => void;
  onRefresh?: () => Promise<void> | void;
  onDisconnect?: () => Promise<void>;
  onOpenSettings?: () => void;
}

export function WuwaProfileView({
  status: statusProp,
  profile: profileProp,
  syncing: syncingProp = false,
  onStatusChange,
  onRefresh,
  onDisconnect,
  onOpenSettings,
}: WuwaProfileViewProps) {
  const [subTab, setSubTab] = useState<WuwaSubTab>("overview");
  const tabDirection = useTabDirection(subTab, WUWA_TAB_ORDER);

  const [localStatus, setLocalStatus] = useState<WuwaStatus | null>(
    statusProp ?? null
  );
  const [localProfile, setLocalProfile] = useState<WuwaProfile | null>(
    profileProp ?? null
  );
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);

  const [convene, setConvene] = useState<WuwaConveneSummary | null>(null);
  const [syncingConvene, setSyncingConvene] = useState(false);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const mountedRef = useRef(true);
  const profileReqIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      profileReqIdRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (statusProp !== undefined) setLocalStatus(statusProp);
  }, [statusProp]);

  useEffect(() => {
    if (profileProp !== undefined) setLocalProfile(profileProp);
  }, [profileProp]);

  const effectiveStatus = statusProp !== undefined ? statusProp : localStatus;
  const effectiveProfile = profileProp !== undefined ? profileProp : localProfile;
  const isConnected = Boolean(effectiveStatus?.connected || effectiveProfile?.connected);
  const isSyncingProfile = syncingProp || loadingProfile;

  // Visibility-aware 15s regen ticker (only runs while connected & profile is present)
  useVisibleInterval(
    () => {
      setNowMs(Date.now());
    },
    isConnected && effectiveProfile ? 15_000 : null,
    true
  );

  const loadProfile = useCallback(
    async (force: boolean) => {
      const reqId = ++profileReqIdRef.current;
      setLoadingProfile(true);
      setProfileError(null);
      try {
        const res = await fetchWuwaProfile(force);
        if (!mountedRef.current || reqId !== profileReqIdRef.current) return;
        setLocalProfile(res);
        setNowMs(Date.now());
        if (res.connected) {
          const nextStatus: WuwaStatus = {
            connected: true,
            uid: res.uid || effectiveStatus?.uid || null,
            name: res.name || effectiveStatus?.name || null,
            region: res.region || effectiveStatus?.region || null,
            level: res.level || effectiveStatus?.level || null,
            last_synced: res.fetched_at || effectiveStatus?.last_synced || null,
            has_convene_cache: Boolean(convene || effectiveStatus?.has_convene_cache),
          };
          setLocalStatus(nextStatus);
          onStatusChange?.(nextStatus, res);
        }
      } catch (err) {
        if (!mountedRef.current || reqId !== profileReqIdRef.current) return;
        setProfileError(
          formatErrorMessage(err, "Could not load Wuthering Waves profile.")
        );
      } finally {
        if (mountedRef.current && reqId === profileReqIdRef.current) {
          setLoadingProfile(false);
        }
      }
    },
    [convene, effectiveStatus, onStatusChange]
  );

  // Initial load: Convene cache (always standalone) + status/profile if uncontrolled
  useEffect(() => {
    let active = true;

    getWuwaConveneCache()
      .then((cached) => {
        if (active && mountedRef.current && cached) {
          setConvene(cached);
        }
      })
      .catch(() => {});

    if (statusProp === undefined) {
      getWuwaStatus()
        .then((st) => {
          if (!active || !mountedRef.current) return;
          setLocalStatus(st);
          if (st.connected && profileProp === undefined) {
            void loadProfile(false);
          }
        })
        .catch(() => {});
    } else if (statusProp?.connected && !profileProp && profileProp !== undefined) {
      // Parent owns status & profile, trigger initial fetch only if local fallback needed
    } else if (statusProp?.connected && profileProp === undefined) {
      void loadProfile(false);
    }

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRefresh = async () => {
    if (onRefresh) {
      await onRefresh();
      if (mountedRef.current) setNowMs(Date.now());
      return;
    }
    await loadProfile(true);
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      if (onDisconnect) {
        await onDisconnect();
      } else {
        await disconnectWuwa();
      }
      if (!mountedRef.current) return;
      const cleared: WuwaStatus = {
        connected: false,
        uid: null,
        name: null,
        region: null,
        level: null,
        last_synced: null,
        has_convene_cache: Boolean(convene),
      };
      setLocalStatus(cleared);
      setLocalProfile(null);
      setProfileError(null);
      onStatusChange?.(cleared, null);
      toast.success("Disconnected Kuro Pass account");
    } catch (err) {
      if (!mountedRef.current) return;
      toast.error(formatErrorMessage(err, "Could not disconnect Kuro Pass."));
    } finally {
      if (mountedRef.current) setDisconnecting(false);
    }
  };

  const handleConnected = (nextStatus: WuwaStatus, nextProfile?: WuwaProfile | null) => {
    setLocalStatus(nextStatus);
    if (nextProfile) {
      setLocalProfile(nextProfile);
      setNowMs(Date.now());
    } else if (nextStatus.connected && profileProp === undefined) {
      void loadProfile(true);
    }
    onStatusChange?.(nextStatus, nextProfile ?? null);
  };

  const handleSyncConvene = async (manualUrl?: string | null) => {
    setSyncingConvene(true);
    try {
      const summary = await syncWuwaConvene(manualUrl ?? null);
      if (!mountedRef.current) return;
      setConvene(summary);
      toast.success(
        `Synced ${summary.total_pulls.toLocaleString()} Convene pull${
          summary.total_pulls === 1 ? "" : "s"
        }`
      );
    } catch (err) {
      if (!mountedRef.current) return;
      toast.error(
        formatErrorMessage(
          err,
          "Couldn't find a Convene URL in Client.log. Open Convene History in-game first or paste the URL manually."
        )
      );
    } finally {
      if (mountedRef.current) setSyncingConvene(false);
    }
  };

  const dossierStats = useMemo<DossierStatCell[]>(() => {
    if (!effectiveProfile) return [];
    const totalChests =
      sumCountMap(effectiveProfile.chests) + sumCountMap(effectiveProfile.basic_chests);
    const totalTidal = sumCountMap(effectiveProfile.tidal_heritages);
    return [
      { label: "Resonators", value: effectiveProfile.character_count, accent: WUWA_ACCENT },
      { label: "Sonance Caskets", value: effectiveProfile.sonance_casket_count },
      { label: "Supply Chests", value: totalChests },
      { label: "Tidal Heritages", value: totalTidal },
      { label: "Active Days", value: effectiveProfile.active_days },
    ];
  }, [effectiveProfile]);

  const headerMeta = useMemo(() => {
    if (!effectiveProfile) return [];
    const items: { label: string; value: string }[] = [];
    if (effectiveProfile.active_days > 0) {
      items.push({
        label: "Active",
        value: `${effectiveProfile.active_days.toLocaleString()}d`,
      });
    }
    const joined = formatJoinDate(effectiveProfile.create_time);
    if (joined) {
      items.push({ label: "Joined", value: joined });
    }
    if (effectiveProfile.fetched_at) {
      items.push({
        label: "Synced",
        value: formatRelativeTimestamp(effectiveProfile.fetched_at),
      });
    }
    return items;
  }, [effectiveProfile]);

  const tabOptions = useMemo(
    () =>
      [
        { id: "overview" as const, label: "Overview" },
        {
          id: "convene" as const,
          label: "Convene & Pity",
          badge:
            convene && convene.total_pulls > 0
              ? convene.total_pulls.toLocaleString()
              : undefined,
        },
      ] as const,
    [convene]
  );

  return (
    <div className="mt-4 space-y-5 pb-6">
      {/* Dossier Header when connected & profile is loaded */}
      {isConnected && effectiveProfile && (
        <DossierHeaderShell
          name={effectiveProfile.name || effectiveStatus?.name || "Rover"}
          uid={effectiveProfile.uid || effectiveStatus?.uid || undefined}
          avatarUrl={effectiveProfile.avatar_url}
          avatarFallback={effectiveProfile.name || "RV"}
          backdropUrl={effectiveProfile.banner_portrait_url ?? undefined}
          backdropFit="portrait"
          accentColor={
            (effectiveProfile.avatar_element_id &&
              WUWA_ELEMENT_ACCENTS[effectiveProfile.avatar_element_id]?.color) ||
            WUWA_ACCENT
          }
          ditherCorner
          badges={
            <>
              {effectiveProfile.region && (
                <span
                  className="rounded-md px-2 py-0.5 text-[11px] font-medium"
                  style={{
                    color: WUWA_ACCENT,
                    backgroundColor: "var(--wuwa-accent-soft)",
                  }}
                >
                  {effectiveProfile.region}
                </span>
              )}
              {effectiveProfile.level > 0 && (
                <span className="tabular-nums-ui rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                  Union Lv. {effectiveProfile.level}
                </span>
              )}
              {effectiveProfile.world_level > 0 && (
                <span className="tabular-nums-ui rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
                  SOL3 Phase {effectiveProfile.world_level}
                </span>
              )}
              {effectiveProfile.stale && (
                <span className="rounded-md bg-[var(--tone-warning)]/14 px-2 py-0.5 text-[10.5px] font-medium text-[var(--tone-warning)]">
                  Cached
                </span>
              )}
            </>
          }
          meta={headerMeta}
          rightSlot={
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={isSyncingProfile}
                onClick={() => void handleRefresh()}
                className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-45"
              >
                <RefreshCw
                  className={cn("h-3.5 w-3.5", isSyncingProfile ? "animate-spin" : "")}
                />
                <span>{isSyncingProfile ? "Syncing…" : "Refresh"}</span>
              </button>
              <button
                type="button"
                disabled={disconnecting}
                onClick={() => void handleDisconnect()}
                title="Disconnect Kuro Pass"
                aria-label="Disconnect Kuro Pass"
                className="btn-press inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)] disabled:opacity-45"
              >
                <Unlink className="h-3.5 w-3.5" />
              </button>
            </div>
          }
          stats={dossierStats}
        />
      )}

      {/* Sub-tabs: Overview & Convene & Pity (Convene usable even before Kuro Pass sign-in) */}
      <SegmentedControl
        value={subTab}
        onChange={setSubTab}
        variant="underline"
        accentColor={WUWA_ACCENT}
        options={tabOptions}
      />

      {subTab === "overview" ? (
        <ProfileTabPanel tabKey="wuwa-overview" direction={tabDirection} className="space-y-4">
          {!isConnected ? (
            <div className="space-y-3">
              <WuwaConnectCard
                status={effectiveStatus}
                syncing={isSyncingProfile}
                onStatusChange={handleConnected}
                onDisconnect={handleDisconnect}
                onRefresh={() => void handleRefresh()}
              />
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-4 py-3 text-[12px] text-[var(--text-muted)]">
                <span>
                  Just want pull history? Track Convene 5★/4★ pity directly from your local{" "}
                  <span className="font-mono-tech text-[var(--text-secondary)]">Client.log</span>{" "}
                  without signing in.
                </span>
                <button
                  type="button"
                  onClick={() => setSubTab("convene")}
                  className="btn-press inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                >
                  <Sparkles className="h-3 w-3" style={{ color: WUWA_ACCENT }} />
                  <span>Open Convene &amp; Pity</span>
                </button>
              </div>
            </div>
          ) : !effectiveProfile && isSyncingProfile ? (
            <ProfileSkeleton endgameCols={3} rosterCols={4} />
          ) : !effectiveProfile ? (
            <ProfileEmptyState
              variant="error"
              title="Wuthering Waves dossier unavailable"
              description={
                profileError ||
                "Could not fetch live telemetry from Kuro's Global launcher API. Try refreshing or re-authenticating in Settings."
              }
              onRetry={() => void handleRefresh()}
              retrying={isSyncingProfile}
              onOpenSettings={onOpenSettings}
            />
          ) : (
            <>
              {effectiveProfile.error && (
                <div className="rounded-xl border border-[var(--tone-warning)]/25 bg-[var(--tone-warning)]/10 px-4 py-2.5 text-[12px] text-[var(--tone-warning)]">
                  Showing cached data — {effectiveProfile.error}
                </div>
              )}

              <WaveplatesCard profile={effectiveProfile} nowMs={nowMs} />
              <TelemetryStrip profile={effectiveProfile} />
              <ExplorationDossier profile={effectiveProfile} />
              {(effectiveProfile.bike || effectiveProfile.music) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {effectiveProfile.bike && (
                    <section className="surface-card relative overflow-hidden rounded-xl p-4">
                      <div
                        aria-hidden="true"
                        className="chrome-dither pointer-events-none absolute right-0 top-0 h-24 w-44 max-w-[70%] opacity-[0.26]"
                        style={{
                          maskImage: WUWA_DITHER_TR_MASK,
                          WebkitMaskImage: WUWA_DITHER_TR_MASK,
                          backgroundPosition: "84px 36px",
                        }}
                      />
                      <div className="relative z-10 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2 text-[12.5px] font-medium text-[var(--text-primary)]">
                            <Rocket className="h-3.5 w-3.5" style={{ color: WUWA_ACCENT }} />
                            <span>Expedition Motorbike</span>
                          </span>
                          <span className="tabular-nums-ui rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                            Lv. {effectiveProfile.bike.level}
                          </span>
                        </div>
                        {effectiveProfile.bike.next_exp > 0 && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                              <span>Upgrade XP</span>
                              <span className="tabular-nums-ui text-[var(--text-secondary)]">
                                {effectiveProfile.bike.exp.toLocaleString()} /{" "}
                                {effectiveProfile.bike.next_exp.toLocaleString()}
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-recessed)]">
                              <div
                                className="h-full rounded-full transition-[width] duration-300"
                                style={{
                                  width: `${Math.min(
                                    100,
                                    Math.round(
                                      (effectiveProfile.bike.exp /
                                        Math.max(1, effectiveProfile.bike.next_exp)) *
                                        100
                                    )
                                  )}%`,
                                  backgroundColor: WUWA_ACCENT_HEX,
                                }}
                              />
                            </div>
                          </div>
                        )}
                        <div className="flex items-center gap-3 text-[11.5px] text-[var(--text-muted)]">
                          <span className="tabular-nums-ui">
                            <strong className="font-medium text-[var(--text-primary)]">
                              {effectiveProfile.bike.skins_count}
                            </strong>{" "}
                            skin{effectiveProfile.bike.skins_count === 1 ? "" : "s"}
                          </span>
                          <span className="text-[var(--border-strong)]">·</span>
                          <span className="tabular-nums-ui">
                            <strong className="font-medium text-[var(--text-primary)]">
                              {effectiveProfile.bike.stickers_count}
                            </strong>{" "}
                            decal{effectiveProfile.bike.stickers_count === 1 ? "" : "s"}
                          </span>
                        </div>
                      </div>
                    </section>
                  )}

                  {effectiveProfile.music && (
                    <section className="surface-card relative overflow-hidden rounded-xl p-4">
                      <div
                        aria-hidden="true"
                        className="chrome-dither pointer-events-none absolute right-0 bottom-0 h-24 w-44 max-w-[70%] opacity-[0.26]"
                        style={{
                          maskImage: WUWA_DITHER_BR_MASK,
                          WebkitMaskImage: WUWA_DITHER_BR_MASK,
                          backgroundPosition: "162px 114px",
                        }}
                      />
                      <div className="relative z-10 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2 text-[12.5px] font-medium text-[var(--text-primary)]">
                            <Disc3 className="h-3.5 w-3.5" style={{ color: WUWA_PURPLE }} />
                            <span>Melody Box</span>
                          </span>
                          <span className="tabular-nums-ui rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                            {effectiveProfile.music.completed_albums} /{" "}
                            {effectiveProfile.music.total_albums} albums
                          </span>
                        </div>
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                            <span>Tracks collected</span>
                            <span className="tabular-nums-ui text-[var(--text-secondary)]">
                              {effectiveProfile.music.collected_tracks} /{" "}
                              {effectiveProfile.music.total_tracks} (
                              {Math.round(
                                (effectiveProfile.music.collected_tracks /
                                  Math.max(1, effectiveProfile.music.total_tracks)) *
                                  100
                              )}
                              %)
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-recessed)]">
                            <div
                              className="h-full rounded-full transition-[width] duration-300"
                              style={{
                                width: `${Math.min(
                                  100,
                                  Math.round(
                                    (effectiveProfile.music.collected_tracks /
                                      Math.max(1, effectiveProfile.music.total_tracks)) *
                                      100
                                  )
                                )}%`,
                                backgroundColor: "var(--wuwa-purple)",
                              }}
                            />
                          </div>
                        </div>
                        <div className="text-[11.5px] text-[var(--text-muted)]">
                          Solaris-3 soundtrack records unlocked across{" "}
                          <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                            {effectiveProfile.music.total_albums}
                          </span>{" "}
                          albums
                        </div>
                      </div>
                    </section>
                  )}
                </div>
              )}
            </>
          )}
        </ProfileTabPanel>
      ) : (
        <ProfileTabPanel tabKey="wuwa-convene" direction={tabDirection}>
          <ConveneTabSection
            convene={convene}
            syncing={syncingConvene}
            onSync={handleSyncConvene}
          />
        </ProfileTabPanel>
      )}

      {/* Quiet bottom colophon footnote (matching Morimens' anti-script policy notice) */}
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3 text-[11.5px] text-[var(--text-subtle)]">
        <span className="inline-flex items-center gap-2">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
          <span>
            Launcher &amp; companion viewer only — automated runners are disabled to respect Kuro Games&apos; Wuthering Waves Fair Play Policy and protect your account from bans.
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
          <Info className="h-3 w-3 shrink-0 opacity-80" />
          <span>Read-only Global Launcher API &amp; local Client.log</span>
        </span>
      </footer>
    </div>
  );
}
