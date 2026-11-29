import { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Link2,
  RefreshCw,
  ShieldAlert,
  Unlink,
  X,
} from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { toast } from "sonner";
import {
  isTauriEnv,
  type MorimensAwakener,
  type MorimensCardSlot,
  type MorimensChallengeCycle,
  type MorimensNotesResponse,
  type MorimensProfile,
  type MorimensStatus,
} from "../lib/tauri";
import { cn } from "../lib/utils";
import {
  PortraitFrame,
  ProfileSkeleton,
  SafeIcon,
} from "./profiles/ProfilePrimitives";

const MORIMENS_ACCENT = "var(--tone-morimens)";

function openExternal(url: string) {
  if (isTauriEnv()) {
    openUrl(url).catch(() => window.open(url, "_blank", "noopener,noreferrer"));
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

function formatCountdown(endTimeSec: number, fallbackEndsIn: number): {
  label: string;
  urgent: boolean;
} {
  const nowSec = Math.floor(Date.now() / 1000);
  const diff = endTimeSec > 0 ? endTimeSec - nowSec : fallbackEndsIn;
  if (diff <= 0) return { label: "Resetting", urgent: true };
  const days = Math.floor(diff / 86400);
  const hours = Math.floor((diff % 86400) / 3600);
  const mins = Math.floor((diff % 3600) / 60);
  if (days > 0) {
    return { label: `Resets in ${days}d ${hours}h`, urgent: days < 2 };
  }
  if (hours > 0) {
    return { label: `Resets in ${hours}h ${mins}m`, urgent: true };
  }
  return { label: `Resets in ${mins}m`, urgent: true };
}

interface RealmPalette {
  /** Adaptive CSS variable for light & dark surfaces */
  cssVar: string;
  /** Bright hex explicitly for dark `#131215` photo scrim overlays */
  bright: string;
}

function getRealmPalette(realm: string): RealmPalette {
  switch (realm.toLowerCase()) {
    case "chaos":
      return { cssVar: "var(--realm-chaos)", bright: "#d6b46a" };
    case "aequor":
      return { cssVar: "var(--realm-aequor)", bright: "#75a3cf" };
    case "caro":
      return { cssVar: "var(--realm-caro)", bright: "#cf7d84" };
    case "ultra":
      return { cssVar: "var(--realm-ultra)", bright: "#a696d6" };
    default:
      return { cssVar: "var(--tone-morimens)", bright: MORIMENS_ACCENT };
  }
}

function getChallengeAccent(id: string): RealmPalette {
  const low = id.toLowerCase();
  if (low.includes("dzone") || low.includes("tide")) {
    return { cssVar: "var(--realm-chaos)", bright: "#d6b46a" };
  }
  if (low.includes("dive") || low.includes("pdive")) {
    return { cssVar: "var(--realm-aequor)", bright: "#75a3cf" };
  }
  if (low.includes("rail")) {
    return { cssVar: "var(--realm-ultra)", bright: "#a696d6" };
  }
  return { cssVar: "var(--tone-morimens)", bright: MORIMENS_ACCENT };
}

function formatRarityTone(rarity: string): {
  text: string;
  bg: string;
  adaptiveColor: string;
} {
  switch (rarity.toLowerCase()) {
    case "genesis":
      return {
        text: "#e6c77e",
        bg: "rgba(214, 180, 106, 0.2)",
        adaptiveColor: "var(--realm-chaos)",
      };
    case "ssr":
      return {
        text: "#c7b6ec",
        bg: "rgba(166, 150, 214, 0.2)",
        adaptiveColor: "var(--realm-ultra)",
      };
    default:
      return {
        text: "#c5beb4",
        bg: "rgba(158, 152, 144, 0.16)",
        adaptiveColor: "var(--text-secondary)",
      };
  }
}

function formatEnlightenmentBadge(potency: number): string {
  if (potency <= 0) return "E0";
  if (potency <= 3) return `E${potency}`;
  return `+${potency}`;
}

function formatTalentKind(kind: string): string {
  switch (kind.toLowerCase()) {
    case "unique":
      return "Unique";
    case "madness":
      return "Madness";
    case "soulforge":
      return "Soulforge";
    case "gnostic":
      return "Gnostic";
    default:
      return kind;
  }
}

function formatLastOnline(unixSec: number): string | null {
  if (!unixSec || unixSec <= 0) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  const diff = nowSec - unixSec;
  if (diff < 0) return "Recently active";
  if (diff < 3600) {
    const mins = Math.max(1, Math.floor(diff / 60));
    return `Active ${mins}m ago`;
  }
  if (diff < 86400) {
    const hrs = Math.floor(diff / 3600);
    return `Active ${hrs}h ago`;
  }
  const days = Math.floor(diff / 86400);
  return days === 1 ? "Active yesterday" : `Active ${days}d ago`;
}

function classifyCard(card: MorimensCardSlot): "exalt" | "basic" | "command" {
  if (card.cost !== null && card.cost >= 50) return "exalt";
  if (card.cost === 1 && /strike|defen[cs]e/i.test(card.name)) return "basic";
  return "command";
}

/* ===========================
   SETTINGS CONNECT CARD
=========================== */

export function MorimensConnectCard({
  status,
  syncing,
  onConnect,
  onDisconnect,
  onRefresh,
}: {
  status: MorimensStatus | null;
  syncing: boolean;
  onConnect: (uid: string) => Promise<void>;
  onDisconnect: () => Promise<void>;
  onRefresh: () => void;
}) {
  const [uidInput, setUidInput] = useState("");
  const [saving, setSaving] = useState(false);
  const connected = Boolean(status?.connected);

  const handleSave = async () => {
    const trimmed = uidInput.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      await onConnect(trimmed);
      setUidInput("");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="surface-card rounded-xl overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-3.5">
        <div>
          <h2 className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)]">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: MORIMENS_ACCENT }}
            />
            <span>Morimens (Eremora)</span>
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            Public profile lookup by UID via eremora.com — no login, token, or cookies required.
          </p>
        </div>

        {connected && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={syncing}
              onClick={onRefresh}
              className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              <RefreshCw
                aria-hidden="true"
                className={cn("h-3 w-3", syncing ? "animate-spin" : "")}
              />
              <span>{syncing ? "Syncing…" : "Refresh"}</span>
            </button>
            <button
              type="button"
              onClick={() => onDisconnect()}
              className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2.5 text-[11.5px] text-[var(--danger-text)] hover:bg-[var(--danger-hover)]"
            >
              <Unlink aria-hidden="true" className="h-3 w-3" />
              <span>Disconnect</span>
            </button>
          </div>
        )}
      </div>

      {connected && status?.account ? (
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <PortraitFrame
              src={status.account.avatar_url}
              alt={status.account.name}
              fallbackText="MR"
              variant="avatar"
              isCroppedFace
              accentColor="var(--tone-morimens)"
              className="h-9 w-9 shrink-0 rounded-lg"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                  {status.account.name}
                </span>
                <span className="tabular-nums-ui rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
                  Lv. {status.account.level}
                </span>
              </div>
              <div className="font-mono-tech text-[11px] text-[var(--text-muted)]">
                UID {status.account.uid}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => openExternal(`https://eremora.com/u/${status.account!.uid}`)}
            className="btn-press inline-flex h-7.5 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <span>Open on Eremora</span>
            <ExternalLink aria-hidden="true" className="h-3 w-3" />
          </button>
        </div>
      ) : (
        <div className="p-5 space-y-2.5">
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <input
              type="text"
              value={uidInput}
              onChange={(e) => setUidInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSave();
              }}
              aria-label="Morimens UID or Eremora URL"
              placeholder="Morimens UID (e.g. 101498467) or eremora.com/u/…"
              className="font-mono-tech h-9 flex-1 min-w-[200px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
            />
            <button
              type="button"
              onClick={async () => {
                try {
                  const text = await navigator.clipboard.readText();
                  if (!text.trim()) {
                    toast.info("Your clipboard is empty");
                    return;
                  }
                  setUidInput(text.trim());
                } catch {
                  toast.error("Couldn't read clipboard — press Ctrl+V instead");
                }
              }}
              title="Paste from clipboard"
              className="btn-press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <ClipboardPaste aria-hidden="true" className="h-3.5 w-3.5" />
              <span>Paste</span>
            </button>
            <button
              type="button"
              disabled={saving || !uidInput.trim()}
              onClick={handleSave}
              className="btn-press btn-tactile inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
            >
              <Link2 aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{saving ? "Linking…" : "Link UID"}</span>
            </button>
          </div>
          <p className="m-0 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
            <span>Find your numeric UID on your in-game profile card.</span>
            <button
              type="button"
              onClick={() => openExternal("https://eremora.com")}
              className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <span>Browse eremora.com</span>
              <ExternalLink aria-hidden="true" className="h-3 w-3" />
            </button>
          </p>
        </div>
      )}
    </section>
  );
}

/* ===========================
   SHARED ENLIGHTENMENT PIPS
=========================== */

function EnlightenmentPips({
  unlocked,
  total,
  potency,
  color,
  onPhoto = false,
  compact = false,
}: {
  unlocked: number;
  total: number;
  potency: number;
  color: string;
  onPhoto?: boolean;
  compact?: boolean;
}) {
  const pipCount = Math.min(4, Math.max(3, total || 3));
  const lit = Math.min(pipCount, Math.max(unlocked, Math.min(3, potency)));
  return (
    <span
      className={cn(
        "inline-flex items-center",
        compact ? "gap-1" : "gap-1.5"
      )}
      title={`Enlightenment ${formatEnlightenmentBadge(potency)}`}
    >
      <span className={cn("inline-flex items-center", compact ? "gap-1" : "gap-1.5")}>
        {Array.from({ length: pipCount }).map((_, idx) => {
          const isLit = idx < lit;
          return (
            <span
              key={idx}
              aria-hidden="true"
              className={cn(
                "inline-block rotate-45 rounded-[1px] transition-colors",
                compact ? "h-[5px] w-[5px]" : "h-[6px] w-[6px]"
              )}
              style={
                isLit
                  ? {
                      backgroundColor: color,
                      boxShadow: onPhoto ? `0 0 6px ${color}88` : undefined,
                    }
                  : {
                      border: onPhoto
                        ? "1px solid rgba(236, 231, 223, 0.3)"
                        : "1px solid var(--border-strong)",
                    }
              }
            />
          );
        })}
      </span>
      <span
        className={cn(
          "tabular-nums-ui font-semibold leading-none",
          compact ? "text-[10px]" : "text-[11px]"
        )}
        style={{ color }}
      >
        {formatEnlightenmentBadge(potency)}
      </span>
    </span>
  );
}

/* ===========================
   1. KEEPER DOSSIER HEADER
=========================== */

function KeeperHeaderCard({
  profile,
  copiedUid,
  onCopyUid,
  onToggleSwitchUid,
  onDisconnect,
}: {
  profile: MorimensProfile;
  copiedUid: boolean;
  onCopyUid: (uid: string) => void;
  onToggleSwitchUid: () => void;
  onDisconnect: () => void;
}) {
  const [failedFrameUrl, setFailedFrameUrl] = useState<string | null>(null);

  const frameBroken = Boolean(
    profile.frame_url && failedFrameUrl === profile.frame_url
  );
  const dossierPalette = getRealmPalette(profile.showcase?.realm ?? "");

  const safeNameColor = profile.name_color || undefined;

  const stats = [
    { label: "Collection", value: profile.collection_count },
    { label: "Likes", value: profile.likes },
    { label: "Followers", value: profile.followers },
    { label: "Assists", value: profile.assists },
    { label: "Visitors", value: profile.visitors },
  ];

  return (
    <section className="surface-card-lifted relative overflow-hidden rounded-xl">
      {/* Subtle realm atmospheric wash + corner dither */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(460px 190px at 94% 0%, color-mix(in srgb, ${dossierPalette.cssVar} 14%, transparent), transparent 72%)`,
        }}
      />
      <div
        aria-hidden="true"
        className="chrome-dither pointer-events-none absolute right-0 top-0 h-28 w-56 opacity-40"
        style={{
          maskImage:
            "radial-gradient(ellipse 90% 90% at 100% 0%, black 0%, transparent 78%)",
          WebkitMaskImage:
            "radial-gradient(ellipse 90% 90% at 100% 0%, black 0%, transparent 78%)",
        }}
      />

      <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 px-5 py-4.5">
        <div className="flex items-center gap-4 min-w-0">
          {/* 64px Keeper Avatar with optional Eremora frame overlay */}
          <div className="relative h-16 w-16 shrink-0">
            <PortraitFrame
              src={profile.avatar_url}
              alt={profile.name}
              fallbackText={profile.name}
              variant="avatar"
              isCroppedFace
              accentColor={dossierPalette.cssVar}
              className={cn(
                "h-full w-full",
                profile.frame_url && !frameBroken ? "border-transparent" : ""
              )}
            />
            {profile.frame_url && !frameBroken && (
              <img
                src={profile.frame_url}
                alt=""
                aria-hidden="true"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setFailedFrameUrl(profile.frame_url ?? null)}
                className="pointer-events-none absolute -inset-[5px] h-[calc(100%+10px)] w-[calc(100%+10px)] object-contain"
              />
            )}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                className="font-display text-[23px] font-semibold leading-[1.12] tracking-[-0.025em] text-[var(--text-primary)] truncate"
                style={safeNameColor ? { color: safeNameColor } : undefined}
              >
                {profile.name}
              </h2>
              <span className="tabular-nums-ui rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                Lv. {profile.level}
              </span>
              <button
                type="button"
                onClick={() => onCopyUid(profile.uid)}
                title="Copy UID"
                className="btn-press font-mono-tech inline-flex items-center gap-1 rounded-md bg-[var(--bg-canvas)]/70 px-2 py-0.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <span>UID {profile.uid}</span>
                {copiedUid ? (
                  <Check className="h-2.5 w-2.5 text-[var(--tone-success)]" />
                ) : (
                  <Copy className="h-2.5 w-2.5" />
                )}
              </button>
            </div>

            {profile.note && (
              <p className="mt-1.5 max-w-[60ch] text-[12.5px] leading-snug text-[var(--text-secondary)] truncate">
                “{profile.note}”
              </p>
            )}

            <div className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-0.5 text-[11px] text-[var(--text-subtle)]">
              {profile.frame_name && <span>{profile.frame_name}</span>}
              {profile.birthday && <span>Birthday {profile.birthday}</span>}
              {formatLastOnline(profile.last_online) && (
                <span>{formatLastOnline(profile.last_online)}</span>
              )}
            </div>
          </div>
        </div>

        {/* Right actions */}
        <div className="flex flex-col items-end gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => openExternal(profile.eremora_url)}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <span>Eremora</span>
              <ExternalLink aria-hidden="true" className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={onToggleSwitchUid}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <span>Switch UID</span>
            </button>
            <button
              type="button"
              onClick={onDisconnect}
              aria-label="Disconnect Morimens UID"
              title="Disconnect Morimens UID"
              className="btn-press inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
            >
              <Unlink aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Unboxed inline stat strip (no spreadsheet grid walls) */}
      <div className="relative z-10 flex flex-wrap items-center gap-x-6 gap-y-1.5 border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-5 py-2.5">
        {stats.map((item) => (
          <div key={item.label} className="inline-flex items-baseline gap-1.5">
            <span className="text-[11.5px] text-[var(--text-muted)]">
              {item.label}
            </span>
            <span className="tabular-nums-ui text-[13px] font-medium text-[var(--text-primary)]">
              {item.value.toLocaleString()}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ===========================
   2. SHOWCASE SPOTLIGHT & TEAM QUARTET
=========================== */

function SpotlightAwakenerCard({
  unit,
  isSelected,
  onSelect,
}: {
  unit: MorimensAwakener;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const realm = getRealmPalette(unit.realm);
  const rarity = formatRarityTone(unit.rarity);
  const splash = unit.image_url || unit.mini_url;
  const madness = unit.talents.find((t) => t.kind === "madness")?.level;
  const soulforge = unit.talents.find((t) => t.kind === "soulforge")?.level;
  const gnostic = unit.talents.find((t) => t.kind === "gnostic")?.level;

  return (
    <button
      type="button"
      aria-pressed={isSelected}
      onClick={onSelect}
      style={
        isSelected
          ? { boxShadow: `inset 0 0 0 1.5px ${realm.bright}` }
          : undefined
      }
      className={cn(
        "btn-press group relative flex min-h-[228px] w-full flex-col justify-between overflow-hidden rounded-xl border bg-[#131215] text-left transition-[border-color,box-shadow] duration-150",
        isSelected
          ? "border-transparent"
          : "border-[var(--border-hairline)] hover:border-[var(--border-strong)]"
      )}
    >
      {/* Subtle realm radial aura anchored behind the headshot splash */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(480px 260px at 72% 48%, ${realm.bright}2b, transparent 72%)`,
        }}
      />

      {/* Wide upper-body / headshot splash art spanning the right ~65% of the Showcase banner */}
      {splash && (
        <PortraitFrame
          src={unit.image_url || unit.mini_url}
          fallbackSrc={unit.mini_url}
          alt={unit.name}
          variant="splash"
          focalPosition={unit.image_url ? "50% 28%" : "50% 50%"}
          accentColor={realm.bright}
          hoverScale
          className="absolute inset-y-0 right-0 w-[68%] sm:w-[64%]"
        />
      )}

      {/* Left readability scrim for narrow viewports */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-[56%] bg-gradient-to-r from-[#131215] via-[#131215]/85 to-transparent"
      />

      {/* Left-aligned editorial dossier content */}
      <div className="relative z-10 flex flex-1 flex-col justify-between p-4 sm:p-5 max-w-[66%] sm:max-w-[54%]">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="rounded-md px-2 py-0.5 text-[10.5px] font-medium"
            style={{
              color: rarity.text,
              backgroundColor: rarity.bg,
            }}
          >
            {unit.rarity || "SSR"}
          </span>
          <span className="tabular-nums-ui text-[11px] font-medium text-[#c5beb4]">
            Showcase · Lv. {unit.level}
          </span>
        </div>

        <div className="mt-4">
          <div className="flex items-center gap-2 text-[11.5px] text-[#c5beb4]">
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: realm.bright }}
            />
            <span>{unit.realm}</span>
            {unit.role && <span className="text-[#9e9890]">{unit.role}</span>}
          </div>

          <div className="font-display mt-1 text-[26px] font-semibold leading-[1.08] tracking-[-0.028em] text-[#ece7df]">
            {unit.name}
          </div>

          <div className="mt-2.5">
            <EnlightenmentPips
              unlocked={unit.enlight_unlocked}
              total={unit.enlight_total}
              potency={unit.potency_level}
              color={realm.bright}
              onPhoto
            />
          </div>
        </div>
      </div>

      {/* Integrated matte talent & inspect footer */}
      <div className="tabular-nums-ui relative z-10 flex items-center justify-between gap-2 border-t border-white/10 bg-[#131215]/88 px-4 sm:px-5 py-2 text-[11px]">
        <div className="flex items-center gap-3 text-[#9e9890] min-w-0 truncate">
          {madness !== undefined && <span>Mad {madness}</span>}
          {soulforge !== undefined && <span>SF {soulforge}</span>}
          {gnostic !== undefined && <span>Gno {gnostic}</span>}
        </div>
        <span
          className="inline-flex shrink-0 items-center gap-0.5 font-medium"
          style={{ color: isSelected ? realm.bright : "#c5beb4" }}
        >
          <span>{isSelected ? "Inspecting" : "Inspect deck"}</span>
          <ChevronRight className="h-3 w-3" />
        </span>
      </div>
    </button>
  );
}

function TeamAwakenerCard({
  unit,
  slotLabel,
  isSelected,
  onSelect,
}: {
  unit: MorimensAwakener;
  slotLabel: string;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const realm = getRealmPalette(unit.realm);
  const rarity = formatRarityTone(unit.rarity);
  // Minihead is Eremora's official face-framed close-up crop (never slices off heads/hats)
  const facePortrait = unit.mini_url || unit.image_url;
  const madness = unit.talents.find((t) => t.kind === "madness")?.level;
  const soulforge = unit.talents.find((t) => t.kind === "soulforge")?.level;

  return (
    <button
      type="button"
      aria-pressed={isSelected}
      onClick={onSelect}
      style={
        isSelected
          ? { boxShadow: `inset 0 0 0 1.5px ${realm.cssVar}` }
          : undefined
      }
      className={cn(
        "surface-card btn-press relative flex items-stretch overflow-hidden rounded-xl text-left transition-[border-color,background-color,box-shadow] duration-150",
        isSelected
          ? "bg-[var(--bg-elevated)]"
          : "hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
      )}
    >
      {/* Left 88px face-framed portrait tile */}
      <div className="relative h-[92px] w-[88px] shrink-0 overflow-hidden bg-[#131215] border-r border-[var(--border-hairline)]">
        <PortraitFrame
          src={facePortrait}
          fallbackSrc={unit.image_url}
          alt={unit.name}
          variant="bust"
          focalPosition={unit.mini_url ? "50% 50%" : "50% 18%"}
          accentColor={realm.bright}
          className="h-full w-full"
        />
        <span className="tabular-nums-ui absolute bottom-1.5 left-2 z-10 text-[10.5px] font-medium text-[#ece7df] drop-shadow">
          Lv. {unit.level}
        </span>
      </div>

      {/* Right clean dossier details */}
      <div className="flex flex-1 min-w-0 flex-col justify-between px-3.5 py-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                {unit.name}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: realm.cssVar }}
              />
              <span className="truncate">{unit.realm}</span>
              {unit.role && (
                <span className="truncate text-[10.5px] text-[var(--text-muted)]">
                  {unit.role}
                </span>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <span
              className="rounded px-1.5 py-0.5 text-[10px] font-medium"
              style={{
                color: rarity.adaptiveColor,
                backgroundColor: `color-mix(in srgb, ${rarity.adaptiveColor} 14%, transparent)`,
              }}
            >
              {unit.rarity || "SSR"}
            </span>
          </div>
        </div>

        <div className="mt-2 flex items-center justify-between gap-2">
          <EnlightenmentPips
            unlocked={unit.enlight_unlocked}
            total={unit.enlight_total}
            potency={unit.potency_level}
            color={realm.cssVar}
            compact
          />
          <div className="tabular-nums-ui flex items-center gap-2 text-[10.5px] text-[var(--text-subtle)]">
            {madness !== undefined && <span>M{madness}</span>}
            {soulforge !== undefined && <span>SF{soulforge}</span>}
            <span className="hidden sm:inline text-[10px] opacity-75">
              {slotLabel}
            </span>
          </div>
        </div>
      </div>
    </button>
  );
}

/* ===========================
   3. TACTILE DECK & ENLIGHTENMENT INSPECTOR
=========================== */

function AwakenerDetailPanel({
  unit,
  slotLabel,
  onClose,
}: {
  unit: MorimensAwakener;
  slotLabel: string;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const realm = getRealmPalette(unit.realm);
  const avatar = unit.mini_url || unit.image_url;
  const exaltCards = unit.cards.filter((c) => classifyCard(c) === "exalt");
  const deckCards = unit.cards.filter((c) => classifyCard(c) !== "exalt");
  const enlPct =
    unit.enlight_total > 0
      ? Math.min(100, Math.round((unit.enlight_unlocked / unit.enlight_total) * 100))
      : 0;

  return (
    <div className="animate-panel-enter surface-card-lifted rounded-xl overflow-hidden">
      {/* Subtle top realm hairline */}
      <div
        aria-hidden="true"
        className="h-[2px] w-full"
        style={{ backgroundColor: realm.cssVar, opacity: 0.78 }}
      />

      {/* Inspector header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          {avatar && (
            <PortraitFrame
              src={avatar}
              fallbackSrc={unit.image_url}
              alt={unit.name}
              variant="avatar"
              isCroppedFace={Boolean(unit.mini_url)}
              accentColor={realm.cssVar}
              className="h-8 w-8 shrink-0 rounded-lg"
            />
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-[16px] font-semibold leading-none text-[var(--text-primary)]">
                {unit.name}
              </span>
              <span className="rounded-md bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
                {slotLabel}
              </span>
              <span className="tabular-nums-ui text-[11.5px] text-[var(--text-muted)]">
                Lv. {unit.level}
              </span>
              <span
                className="tabular-nums-ui rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold"
                style={{
                  color: realm.cssVar,
                  backgroundColor: `color-mix(in srgb, ${realm.cssVar} 14%, transparent)`,
                }}
              >
                {formatEnlightenmentBadge(unit.potency_level)}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--text-subtle)]">
              <span className="inline-flex items-center gap-1">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: realm.cssVar }}
                />
                <span>{unit.realm}</span>
              </span>
              {unit.role && <span>{unit.role}</span>}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="btn-press inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <X className="h-3.5 w-3.5" />
          <span>Close</span>
        </button>
      </div>

      {/* Inline talents strip */}
      {unit.talents.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-4 py-2 text-[11.5px]">
          {unit.talents.map((t) => (
            <span key={t.kind} className="tabular-nums-ui inline-flex items-baseline gap-1.5">
              <span className="text-[var(--text-muted)]">
                {formatTalentKind(t.kind)}
              </span>
              <span className="font-medium text-[var(--text-primary)]">
                Lv. {t.level}
              </span>
            </span>
          ))}
        </div>
      )}

      {/* 12-Col Body: Left Enlightenment Constellation Spine, Right Skill Deck */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
        {/* Left: Enlightenment Spine */}
        <div className="lg:col-span-5 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--text-secondary)]">
              Enlightenment
            </span>
            <div className="flex items-center gap-2">
              <div
                role="progressbar"
                aria-label="Enlightenment progress"
                aria-valuenow={unit.enlight_unlocked}
                aria-valuemin={0}
                aria-valuemax={unit.enlight_total}
                className="h-1 w-14 overflow-hidden rounded-full bg-[var(--bg-elevated)]"
              >
                <div
                  className="h-full rounded-full"
                  style={{ width: `${enlPct}%`, backgroundColor: realm.cssVar }}
                />
              </div>
              <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                {unit.enlight_unlocked}/{unit.enlight_total}
              </span>
            </div>
          </div>

          {unit.enlightenment.length > 0 ? (
            <div className="relative pl-5">
              {/* Continuous vertical progression rail */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-[4.5px] top-2 bottom-2 w-px bg-[var(--border-hairline)]"
              />
              <div className="divide-y divide-[var(--border-subtle)]">
                {unit.enlightenment.map((node, idx) => (
                  <div
                    key={`${node.name}-${idx}`}
                    className={cn(
                      "relative py-2.5 first:pt-0.5 last:pb-0.5",
                      node.unlocked ? "" : "opacity-60"
                    )}
                  >
                    {/* Tarot diamond node marker */}
                    <span
                      aria-hidden="true"
                      className="absolute -left-[20px] top-[7px] h-[9px] w-[9px] rotate-45 rounded-[1.5px]"
                      style={
                        node.unlocked
                          ? {
                              backgroundColor: realm.cssVar,
                              boxShadow: `0 0 0 3px color-mix(in srgb, ${realm.cssVar} 18%, transparent)`,
                            }
                          : {
                              backgroundColor: "var(--bg-notes-card)",
                              border: "1.5px solid var(--border-strong)",
                            }
                      }
                    />
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[12px] font-medium text-[var(--text-primary)]">
                        {node.name}
                      </span>
                      <span
                        className={cn(
                          "tabular-nums-ui shrink-0 text-[10.5px]",
                          node.unlocked
                            ? "text-[var(--tone-success)]"
                            : "text-[var(--text-muted)]"
                        )}
                      >
                        {node.unlocked ? "Unlocked" : "Dormant"}
                      </span>
                    </div>
                    {node.desc && (
                      <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                        {node.desc}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-lg bg-[var(--bg-recessed)] px-3 py-3 text-[11.5px] text-[var(--text-muted)]">
              No Enlightenment nodes returned for this Awakener.
            </div>
          )}
        </div>

        {/* Right: Skill Card Deck */}
        <div className="lg:col-span-7 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--text-secondary)]">
              Skill deck
            </span>
            <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
              {unit.cards.length} cards
            </span>
          </div>

          {unit.cards.length === 0 ? (
            <div className="rounded-lg bg-[var(--bg-recessed)] px-3 py-3 text-[11.5px] text-[var(--text-muted)]">
              No skill deck cards returned for this Awakener.
            </div>
          ) : (
            <>
              {/* Featured Exalt banner(s) */}
              {exaltCards.map((card, idx) => (
                <div
                  key={`exalt-${card.name}-${idx}`}
                  className="rounded-lg p-3"
                  style={{
                    background: `linear-gradient(120deg, color-mix(in srgb, ${realm.cssVar} 11%, var(--bg-recessed)), var(--bg-recessed) 72%)`,
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="tabular-nums-ui shrink-0 rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold"
                        style={{
                          color: realm.cssVar,
                          backgroundColor: `color-mix(in srgb, ${realm.cssVar} 16%, transparent)`,
                        }}
                      >
                        {card.cost} Aliemus
                      </span>
                      <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                        {card.name}
                      </span>
                    </div>
                    <span className="tabular-nums-ui shrink-0 text-[11px] font-medium text-[var(--text-secondary)]">
                      Lv. {card.level}
                    </span>
                  </div>
                  {card.desc && (
                    <p className="mt-1.5 text-[11.5px] leading-[1.5] text-[var(--text-muted)]">
                      {card.desc}
                    </p>
                  )}
                </div>
              ))}

              {/* 2-Column Command & Basic Card Deck */}
              {deckCards.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {deckCards.map((card, idx) => {
                    const kind = classifyCard(card);
                    return (
                      <div
                        key={`card-${card.name}-${idx}`}
                        className={cn(
                          "rounded-lg p-2.5",
                          kind === "basic"
                            ? "bg-[var(--bg-recessed)] opacity-85"
                            : "bg-[var(--bg-recessed)]"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={cn(
                                "tabular-nums-ui inline-flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-md px-1 text-[11px] font-semibold",
                                card.cost !== null
                                  ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                                  : "bg-[var(--bg-sidebar)] text-[var(--text-muted)] text-[10px]"
                              )}
                              title={
                                card.cost !== null
                                  ? `${card.cost} Arithmetica`
                                  : "Passive / 0 cost"
                              }
                            >
                              {card.cost !== null ? card.cost : "—"}
                            </span>
                            <span className="text-[12px] font-medium text-[var(--text-primary)] truncate">
                              {card.name}
                            </span>
                          </div>
                          <span className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--text-muted)]">
                            Lv. {card.level}
                          </span>
                        </div>
                        {card.desc && (
                          <p className="mt-1.5 text-[11px] leading-[1.5] text-[var(--text-muted)]">
                            {card.desc}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* ===========================
   4. ATMOSPHERIC CHALLENGE CYCLE CARD
=========================== */

function AwakenerChip({
  name,
  rosterMap,
  teamAvatars,
}: {
  name: string;
  rosterMap: Map<string, MorimensAwakener>;
  teamAvatars?: Record<string, string>;
}) {
  const key = name.trim().toLowerCase();
  const match = rosterMap.get(key);
  const avatarUrl = match?.mini_url || teamAvatars?.[key] || "";
  return (
    <span
      title={name}
      className="flex min-w-0 items-center gap-1.5 rounded-md bg-[var(--bg-recessed)] px-1.5 py-1 text-[10.5px] text-[var(--text-secondary)]"
    >
      <SafeIcon
        src={avatarUrl || null}
        alt=""
        fallbackText={name.trim().charAt(0)}
        fit="cover"
        className="h-4 w-4 shrink-0 rounded-[3px] bg-[var(--bg-icon-well)] object-top"
      />
      <span className="truncate">{name}</span>
    </span>
  );
}

function ChallengeCard({
  challenge,
  expanded,
  onToggle,
}: {
  challenge: MorimensChallengeCycle;
  expanded: boolean;
  onToggle: () => void;
}) {
  const timer = formatCountdown(challenge.end_time, challenge.ends_in);
  const modeAccent = getChallengeAccent(challenge.id);
  const hasDetails =
    challenge.stages.length > 0 || challenge.latest_team.length > 0;
  const scoreRatio =
    challenge.career_best &&
    challenge.career_best > 0 &&
    challenge.latest_score !== null &&
    challenge.latest_score > 0
      ? Math.min(100, Math.round((challenge.latest_score / challenge.career_best) * 100))
      : null;

  return (
    <div
      style={
        expanded
          ? { boxShadow: `inset 0 0 0 1px ${modeAccent.cssVar}` }
          : undefined
      }
      className={cn(
        "surface-card rounded-xl overflow-hidden flex flex-col transition-[border-color,background-color,box-shadow] duration-150",
        expanded ? "bg-[var(--bg-elevated)]" : ""
      )}
    >
      {/* Mode-tinted top hairline */}
      <span
        aria-hidden="true"
        className="h-[2px] w-full shrink-0"
        style={{ backgroundColor: modeAccent.cssVar, opacity: expanded ? 1 : 0.7 }}
      />

      <div className="p-4 flex flex-col gap-3">
        {/* Title + reset pill */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">
              {challenge.name}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--text-subtle)] truncate">
              {challenge.subtitle}
            </div>
          </div>
          <span
            className={cn(
              "tabular-nums-ui shrink-0 rounded-md px-2 py-0.5 text-[10.5px] font-medium",
              timer.urgent
                ? "bg-[var(--tone-warning)]/14 text-[var(--tone-warning)]"
                : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
            )}
          >
            {timer.label}
          </span>
        </div>

        {/* Hero Best Score + Latest vs Best gauge */}
        <div className="space-y-2">
          {challenge.career_best !== null || challenge.latest_score !== null ? (
            <div className="flex items-baseline justify-between gap-2">
              {challenge.career_best !== null ? (
                <div>
                  <div className="text-[10.5px] text-[var(--text-muted)]">
                    Career best
                  </div>
                  <div
                    className="font-display tabular-nums-ui mt-0.5 text-[25px] font-semibold leading-none tracking-[-0.03em]"
                    style={{ color: modeAccent.cssVar }}
                  >
                    {challenge.id === "railway"
                      ? `Lv. ${challenge.career_best}`
                      : challenge.career_best.toLocaleString()}
                  </div>
                </div>
              ) : (
                <div className="text-[11.5px] text-[var(--text-muted)]">
                  No career best recorded
                </div>
              )}

              {challenge.latest_score !== null && (
                <div className="tabular-nums-ui text-right text-[11.5px] text-[var(--text-muted)]">
                  <div>{challenge.latest_label || "Latest"}</div>
                  <div className="font-medium text-[var(--text-primary)]">
                    {challenge.latest_score.toLocaleString()}
                    {challenge.latest_stages ? ` (${challenge.latest_stages} zones)` : ""}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="text-[12px] text-[var(--text-muted)]">
              No clears recorded yet
            </div>
          )}

          {scoreRatio !== null && (
            <div
              role="progressbar"
              aria-label={`${challenge.name} latest vs best`}
              aria-valuenow={scoreRatio}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]"
            >
              <div
                className="h-full rounded-full transition-[width] duration-300"
                style={{
                  width: `${scoreRatio}%`,
                  backgroundColor: modeAccent.cssVar,
                  opacity: 0.85,
                }}
              />
            </div>
          )}
        </div>
      </div>

      {/* Footer toggle (never stretches sibling cards — opens full-width horizontal drawer below) */}
      {hasDetails && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={onToggle}
          className="btn-press mt-auto flex w-full items-center justify-between border-t border-[var(--border-hairline)] px-4 py-2 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <span>
            {challenge.stages.length > 0
              ? `${challenge.stages.length} recorded clear${challenge.stages.length === 1 ? "" : "s"}`
              : "Latest team"}
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "h-3 w-3 transition-transform duration-200 ease-[var(--ease-out)]",
              expanded ? "rotate-180" : ""
            )}
          />
        </button>
      )}
    </div>
  );
}

function ChallengeClearDrawer({
  challenge,
  rosterMap,
  teamAvatars,
  onClose,
}: {
  challenge: MorimensChallengeCycle;
  rosterMap: Map<string, MorimensAwakener>;
  teamAvatars?: Record<string, string>;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const modeAccent = getChallengeAccent(challenge.id);
  return (
    <div className="animate-panel-enter surface-card-lifted rounded-xl overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: modeAccent.cssVar }}
          />
          <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
            {challenge.name} —{" "}
            {challenge.stages.length > 0
              ? `${challenge.stages.length} recorded clear${challenge.stages.length === 1 ? "" : "s"}`
              : "Latest team"}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="btn-press inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <X aria-hidden="true" className="h-3 w-3" />
          <span>Hide</span>
        </button>
      </div>

      {challenge.stages.length > 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-px bg-[var(--border-hairline)]">
          {challenge.stages.map((st, idx) => (
            <div key={`${st.name}-${idx}`} className="bg-[var(--bg-surface)] p-3.5 space-y-2">
              <div className="flex items-baseline justify-between gap-2 text-[12px]">
                <div className="flex items-baseline gap-1.5 min-w-0">
                  <span className="font-medium text-[var(--text-primary)] truncate">
                    {st.name}
                  </span>
                  {st.rec_level !== null && st.rec_level > 0 && (
                    <span className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--text-subtle)]">
                      Lv. {st.rec_level}
                    </span>
                  )}
                </div>
                <span
                  className="tabular-nums-ui shrink-0 font-semibold"
                  style={{ color: modeAccent.cssVar }}
                >
                  {st.score.toLocaleString()} pts
                </span>
              </div>
              {st.keeper_skill && (
                <div className="inline-flex items-center gap-1.5 rounded bg-[var(--bg-elevated)]/85 px-2 py-0.5 text-[10.5px] text-[var(--text-muted)]">
                  <span className="text-[var(--text-subtle)]">Posse</span>
                  <span className="text-[var(--text-secondary)]">
                    {st.keeper_skill}
                  </span>
                </div>
              )}
              {st.team.length > 0 && (
                <div className="grid grid-cols-2 gap-1.5">
                  {st.team.map((member) => (
                    <AwakenerChip
                      key={member}
                      name={member}
                      rosterMap={rosterMap}
                      teamAvatars={teamAvatars}
                    />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--bg-canvas)]/26 px-4 py-3">
          <div className="grid flex-1 min-w-[260px] grid-cols-2 sm:grid-cols-4 gap-1.5">
            {challenge.latest_team.map((member) => (
              <AwakenerChip
                key={member}
                name={member}
                rosterMap={rosterMap}
                teamAvatars={teamAvatars}
              />
            ))}
          </div>
          {challenge.keeper_skill && (
            <div className="inline-flex items-center gap-1.5 rounded bg-[var(--bg-elevated)]/85 px-2 py-0.5 text-[10.5px] text-[var(--text-muted)]">
              <span className="text-[var(--text-subtle)]">Posse</span>
              <span className="text-[var(--text-secondary)]">
                {challenge.keeper_skill}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ===========================
   5. CHRONICLE & CAREER LEDGER
=========================== */

function ChronicleCareerSection({ profile }: { profile: MorimensProfile }) {
  const hasTop = profile.stats.length > 0;
  const hasStory = profile.story.length > 0;
  const hasExtra = profile.extra_progress.length > 0;
  if (!hasTop && !hasStory && !hasExtra) return null;

  return (
    <section className="space-y-2.5">
      <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
        Chronicle &amp; career
      </h3>

      <div className="surface-card rounded-xl overflow-hidden">
        {/* Top band: Unboxed 4-up Highlights */}
        {hasTop && (
          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 divide-[var(--border-hairline)] bg-[var(--bg-canvas)]/18">
            {profile.stats.map((st, idx) => (
              <div
                key={st.key || st.label}
                className={cn(
                  "px-4 py-3.5",
                  idx >= 4 && "border-t border-[var(--border-hairline)]",
                  idx % 4 !== 0 && "sm:border-l sm:border-[var(--border-hairline)]"
                )}
              >
                <div className="font-display tabular-nums-ui text-[22px] font-semibold leading-tight tracking-[-0.025em] text-[var(--text-primary)]">
                  {st.value.toLocaleString()}
                </div>
                <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                  {st.label}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Lower band: 12-Col Story Chapter Rail + 2-Col Editorial Career Ledger */}
        {(hasStory || hasExtra) && (
          <div
            className={cn(
              "grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]",
              hasTop ? "border-t border-[var(--border-hairline)]" : ""
            )}
          >
            {hasStory && (
              <div className={cn("p-4", hasExtra ? "lg:col-span-5" : "lg:col-span-12")}>
                <div className="mb-3 text-[12px] font-medium text-[var(--text-secondary)]">
                  Story progression
                </div>
                <div className="relative pl-4 space-y-3.5">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-[3px] top-1.5 bottom-1.5 w-px bg-[var(--border-hairline)]"
                  />
                  {profile.story.map((st) => (
                    <div key={st.key || st.label} className="relative">
                      <span
                        aria-hidden="true"
                        className="absolute -left-[16px] top-[5px] h-[7px] w-[7px] rounded-full bg-[var(--tone-morimens)]"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] text-[var(--text-muted)]">
                          {st.label}
                        </span>
                        <span className="font-mono-tech tabular-nums-ui rounded bg-[var(--tone-morimens)]/12 px-1.5 py-0.5 text-[11px] font-medium text-[var(--tone-morimens)]">
                          {st.code}
                        </span>
                      </div>
                      {st.stage && (
                        <div className="mt-0.5 text-[12.5px] text-[var(--text-primary)]">
                          {st.stage}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {hasExtra && (
              <div className={cn("p-4", hasStory ? "lg:col-span-7" : "lg:col-span-12")}>
                <div className="mb-2 text-[12px] font-medium text-[var(--text-secondary)]">
                  Career record
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
                  {profile.extra_progress.map((entry) => (
                    <div
                      key={entry.key}
                      className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] py-2"
                    >
                      <span className="text-[12px] text-[var(--text-muted)] truncate">
                        {entry.label}
                      </span>
                      <span
                        className={cn(
                          "tabular-nums-ui shrink-0 text-[12.5px]",
                          entry.value === 0
                            ? "font-normal text-[var(--text-muted)]"
                            : "font-medium text-[var(--text-primary)]"
                        )}
                      >
                        {entry.value.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/* ===========================
   MAIN MORIMENS PROFILE VIEW
=========================== */

export function MorimensProfileView({
  notes,
  syncing,
  onConnectUid,
  onDisconnect,
  onRefresh,
}: {
  notes: MorimensNotesResponse | null;
  syncing: boolean;
  onConnectUid: (uid: string) => Promise<void>;
  onDisconnect: () => Promise<void>;
  onRefresh: () => void;
}) {
  const [uidInput, setUidInput] = useState("");
  const [linking, setLinking] = useState(false);
  const [editingUid, setEditingUid] = useState(false);
  const [copiedUid, setCopiedUid] = useState(false);
  const [selectedAwakenerKey, setSelectedAwakenerKey] = useState<string | null>(null);
  const [expandedChallengeId, setExpandedChallengeId] = useState<string | null>(null);

  const profile = notes?.profile ?? null;
  const connected = Boolean(notes?.connected);

  const handleLink = async () => {
    const trimmed = uidInput.trim();
    if (!trimmed) return;
    setLinking(true);
    try {
      await onConnectUid(trimmed);
      setUidInput("");
      setEditingUid(false);
    } finally {
      setLinking(false);
    }
  };

  const handleCopyUid = (uid: string) => {
    navigator.clipboard.writeText(uid).then(() => {
      setCopiedUid(true);
      toast.success(`Copied UID ${uid}`);
      setTimeout(() => setCopiedUid(false), 1800);
    });
  };

  const displayedAwakeners = useMemo(() => {
    const list: Array<{
      key: string;
      label: string;
      isShowcase: boolean;
      unit: MorimensAwakener;
    }> = [];
    if (profile?.showcase) {
      list.push({
        key: `showcase-${profile.showcase.id}`,
        label: "Showcase",
        isShowcase: true,
        unit: profile.showcase,
      });
    }
    if (profile?.teams) {
      profile.teams.forEach((unit, idx) => {
        list.push({
          key: `team-${idx}-${unit.id}`,
          label: `Team ${idx + 1}`,
          isShowcase: false,
          unit,
        });
      });
    }
    return list;
  }, [profile]);

  const rosterMap = useMemo(() => {
    const map = new Map<string, MorimensAwakener>();
    for (const entry of displayedAwakeners) {
      const k = entry.unit.name.trim().toLowerCase();
      if (!map.has(k)) map.set(k, entry.unit);
    }
    return map;
  }, [displayedAwakeners]);

  const showcaseEntry = displayedAwakeners.find((a) => a.isShowcase) ?? null;
  const teamEntries = displayedAwakeners.filter((a) => !a.isShowcase);
  const selectedAwakener =
    displayedAwakeners.find((a) => a.key === selectedAwakenerKey) ?? null;

  return (
    <div className="mt-4 space-y-5 pb-6">
      {/* Inline UID Linker when disconnected or switching UID */}
      {(!connected || editingUid) && (
        <section className="surface-card-lifted rounded-xl p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                {editingUid ? "Switch Morimens UID" : "Link your Morimens account"}
              </h2>
              <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                Enter your in-game UID or paste an{" "}
                <span className="font-mono-tech text-[var(--text-secondary)]">
                  eremora.com/u/&lt;uid&gt;
                </span>{" "}
                link to display your Awakeners, Enlightenment builds, career records, and D-Zone progress.
              </p>
            </div>
            {editingUid && (
              <button
                type="button"
                aria-label="Cancel switching UID"
                onClick={() => setEditingUid(false)}
                className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                title="Cancel"
              >
                <X aria-hidden="true" className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={uidInput}
              onChange={(e) => setUidInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleLink();
              }}
              aria-label="Morimens UID or Eremora URL"
              placeholder="e.g. 101498467 or https://eremora.com/u/101498467"
              className="font-mono-tech h-9 flex-1 min-w-[240px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] focus:border-[var(--border-strong)]"
            />
            <button
              type="button"
              disabled={linking || !uidInput.trim()}
              onClick={handleLink}
              className="btn-press btn-tactile inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[12.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
            >
              <Link2 aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{linking ? "Fetching…" : "Link UID"}</span>
            </button>
          </div>
        </section>
      )}

      {/* Error State when connected but Eremora fetch failed */}
      {connected && !profile && notes?.error && (
        <section className="surface-card rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-[var(--tone-error)]">
              Could not sync Eremora profile
            </div>
            <div className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              {notes.error}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={syncing}
              onClick={onRefresh}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
            >
              <RefreshCw
                aria-hidden="true"
                className={cn("h-3 w-3", syncing ? "animate-spin" : "")}
              />
              <span>Retry</span>
            </button>
            <button
              type="button"
              onClick={() => setEditingUid(true)}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <span>Change UID</span>
            </button>
          </div>
        </section>
      )}

      {/* Loading state when connected & fetching first time */}
      {connected && !profile && !notes?.error && (
        <ProfileSkeleton endgameCols={3} rosterCols={4} />
      )}

      {/* Full Connected Occult Tarot Dossier */}
      {profile && (
        <>
          <KeeperHeaderCard
            profile={profile}
            copiedUid={copiedUid}
            onCopyUid={handleCopyUid}
            onToggleSwitchUid={() => setEditingUid((v) => !v)}
            onDisconnect={() => onDisconnect()}
          />

          {/* 2. Asymmetric Showcase Spotlight + 2x2 Displayed Team Stage */}
          {displayedAwakeners.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
                  Keeper roster
                </h3>
                {selectedAwakener ? (
                  <button
                    type="button"
                    onClick={() => setSelectedAwakenerKey(null)}
                    className="btn-press text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    Inspecting {selectedAwakener.unit.name} — clear
                  </button>
                ) : (
                  <span className="text-[11px] text-[var(--text-subtle)]">
                    Select an Awakener to inspect Enlightenment &amp; skill deck
                  </span>
                )}
              </div>

              {showcaseEntry && (
                <SpotlightAwakenerCard
                  unit={showcaseEntry.unit}
                  isSelected={selectedAwakenerKey === showcaseEntry.key}
                  onSelect={() =>
                    setSelectedAwakenerKey(
                      selectedAwakenerKey === showcaseEntry.key
                        ? null
                        : showcaseEntry.key
                    )
                  }
                />
              )}

              {teamEntries.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {teamEntries.map((entry) => (
                    <TeamAwakenerCard
                      key={entry.key}
                      unit={entry.unit}
                      slotLabel={entry.label}
                      isSelected={selectedAwakenerKey === entry.key}
                      onSelect={() =>
                        setSelectedAwakenerKey(
                          selectedAwakenerKey === entry.key ? null : entry.key
                        )
                      }
                    />
                  ))}
                </div>
              )}

              {selectedAwakener && (
                <AwakenerDetailPanel
                  unit={selectedAwakener.unit}
                  slotLabel={selectedAwakener.label}
                  onClose={() => setSelectedAwakenerKey(null)}
                />
              )}
            </section>
          )}

          {/* 3. Atmospheric Challenges & Cycles (compact equal-height row + full-width clear drawer below) */}
          {profile.challenges.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
                  Challenges &amp; cycles
                </h3>
                <button
                  type="button"
                  onClick={() => openExternal(`${profile.eremora_url}/challenges/dzone`)}
                  className="btn-press inline-flex items-center gap-1 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <span>Full clear logs on Eremora</span>
                  <ExternalLink className="h-3 w-3" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 items-stretch">
                {profile.challenges.map((ch) => (
                  <ChallengeCard
                    key={ch.id}
                    challenge={ch}
                    expanded={expandedChallengeId === ch.id}
                    onToggle={() =>
                      setExpandedChallengeId(
                        expandedChallengeId === ch.id ? null : ch.id
                      )
                    }
                  />
                ))}
              </div>

              {(() => {
                const activeChallenge = profile.challenges.find(
                  (c) =>
                    c.id === expandedChallengeId &&
                    (c.stages.length > 0 || c.latest_team.length > 0)
                );
                return activeChallenge ? (
                  <ChallengeClearDrawer
                    challenge={activeChallenge}
                    rosterMap={rosterMap}
                    teamAvatars={profile.team_avatars}
                    onClose={() => setExpandedChallengeId(null)}
                  />
                ) : null;
              })()}
            </section>
          )}

          {/* 4. Unified Chronicle & Career Ledger */}
          <ChronicleCareerSection profile={profile} />
        </>
      )}

      {/* 5. Quiet Bottom Colophon Footnote (keeps above-the-fold focused on Keeper dossier) */}
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3 text-[11.5px] text-[var(--text-subtle)]">
        <span className="inline-flex items-center gap-2">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
          <span>
            Launcher &amp; profile viewer only — automated runners are disabled to respect Morimens&apos; anti-script policy.
          </span>
        </span>
        <button
          type="button"
          onClick={() => openExternal("https://eremora.com")}
          className="inline-flex items-center gap-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          <span>Read-only UID data via Eremora</span>
          <ExternalLink className="h-3 w-3" />
        </button>
      </footer>
    </div>
  );
}
