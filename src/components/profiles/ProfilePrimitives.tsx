import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  Copy,
  RefreshCw,
  Settings,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../lib/utils";
import { isTauriEnv, type HoyoMonthlyLedger } from "../../lib/tauri";

/* ===========================
   PALETTES (DUAL DARK + LIGHT)
=========================== */

export interface AccentPalette {
  cssVar: string;
  bright: string;
  label: string;
}

export function getGenshinElementPalette(el: string): AccentPalette {
  const k = el.trim().toLowerCase();
  if (k.includes("pyro")) return { cssVar: "var(--gi-pyro)", bright: "#d67d6b", label: "Pyro" };
  if (k.includes("hydro")) return { cssVar: "var(--gi-hydro)", bright: "#6fa6d6", label: "Hydro" };
  if (k.includes("anemo")) return { cssVar: "var(--gi-anemo)", bright: "#74bfa9", label: "Anemo" };
  if (k.includes("electro")) return { cssVar: "var(--gi-electro)", bright: "#ab8fd6", label: "Electro" };
  if (k.includes("dendro")) return { cssVar: "var(--gi-dendro)", bright: "#93bf72", label: "Dendro" };
  if (k.includes("cryo")) return { cssVar: "var(--gi-cryo)", bright: "#8fc4d4", label: "Cryo" };
  return { cssVar: "var(--gi-geo)", bright: "#d6b46a", label: el || "Geo" };
}

export function getHsrCombatTypePalette(el: string): AccentPalette {
  const k = el.trim().toLowerCase();
  if (k.includes("fire")) return { cssVar: "var(--hsr-fire)", bright: "#d67d6b", label: "Fire" };
  if (k.includes("ice")) return { cssVar: "var(--hsr-ice)", bright: "#7eb5d6", label: "Ice" };
  if (k.includes("lightning") || k.includes("thunder")) {
    return { cssVar: "var(--hsr-lightning)", bright: "#ab8fd6", label: "Lightning" };
  }
  if (k.includes("wind")) return { cssVar: "var(--hsr-wind)", bright: "#74bfa9", label: "Wind" };
  if (k.includes("quantum")) return { cssVar: "var(--hsr-quantum)", bright: "#818cd6", label: "Quantum" };
  if (k.includes("imaginary")) return { cssVar: "var(--hsr-imaginary)", bright: "#d6be6a", label: "Imaginary" };
  return { cssVar: "var(--hsr-physical)", bright: "#b8b2a8", label: el || "Physical" };
}

export function getZzzAttributePalette(el: string): AccentPalette {
  const k = el.trim().toLowerCase();
  if (k.includes("fire")) return { cssVar: "var(--zzz-fire)", bright: "#d97c66", label: "Fire" };
  if (k.includes("ice") || k.includes("frost")) return { cssVar: "var(--zzz-ice)", bright: "#78bfd4", label: el || "Ice" };
  if (k.includes("electric")) return { cssVar: "var(--zzz-electric)", bright: "#75a3d9", label: "Electric" };
  if (k.includes("ether") || k.includes("auric")) return { cssVar: "var(--zzz-ether)", bright: "#bf82c7", label: el || "Ether" };
  return { cssVar: "var(--zzz-physical)", bright: "#cfc482", label: el || "Physical" };
}

export function getArknightsRarityPalette(rarity: number): AccentPalette {
  if (rarity >= 6) return { cssVar: "var(--ak-6star)", bright: "#d69b62", label: "6★" };
  if (rarity === 5) return { cssVar: "var(--ak-5star)", bright: "#d6b46a", label: "5★" };
  return { cssVar: "var(--ak-4star)", bright: "#8a9ec7", label: `${rarity}★` };
}

export function getNikkeManufacturerPalette(m: string): AccentPalette {
  const k = m.trim().toLowerCase();
  if (k.includes("elys")) return { cssVar: "var(--nikke-elysion)", bright: "#7e97b8", label: "Elysion" };
  if (k.includes("miss")) return { cssVar: "var(--nikke-missilis)", bright: "#d6b46a", label: "Missilis" };
  if (k.includes("tetr")) return { cssVar: "var(--nikke-tetra)", bright: "#cf889f", label: "Tetra" };
  if (k.includes("pilg")) return { cssVar: "var(--nikke-pilgrim)", bright: "#b496d6", label: "Pilgrim" };
  if (k.includes("abno")) return { cssVar: "var(--nikke-abnormal)", bright: "#7fb5a6", label: "Abnormal" };
  return { cssVar: "var(--nikke-accent)", bright: "#e07589", label: m || "Ark" };
}

export function formatEndgameCountdown(endUnix: number): {
  label: string;
  urgent: boolean;
} {
  if (!endUnix || endUnix <= 0) return { label: "Active cycle", urgent: false };
  const diff = Math.max(0, endUnix - Math.floor(Date.now() / 1000));
  if (diff <= 0) return { label: "Resetting", urgent: true };
  const days = Math.floor(diff / 86400);
  const hrs = Math.floor((diff % 86400) / 3600);
  const mins = Math.floor((diff % 3600) / 60);
  if (days > 0) return { label: `Resets in ${days}d ${hrs}h`, urgent: days < 2 };
  if (hrs > 0) return { label: `Resets in ${hrs}h ${mins}m`, urgent: true };
  return { label: `Resets in ${mins}m`, urgent: true };
}

export async function openProfileExternal(url: string) {
  if (!url) return;
  try {
    if (isTauriEnv()) {
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      await openUrl(url);
      return;
    }
  } catch {
    // fallback below
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

/* ===========================
   DIRECTIONAL TAB TRANSITION
=========================== */

export type TabDirection = "left" | "right" | "fade";

export function useTabDirection<T extends string>(
  activeTab: T,
  order: readonly T[]
): TabDirection {
  const prevRef = useRef<T>(activeTab);
  const dirRef = useRef<TabDirection>("fade");

  if (prevRef.current !== activeTab) {
    const prevIdx = order.indexOf(prevRef.current);
    const nextIdx = order.indexOf(activeTab);
    if (prevIdx >= 0 && nextIdx >= 0 && prevIdx !== nextIdx) {
      dirRef.current = nextIdx > prevIdx ? "right" : "left";
    } else {
      dirRef.current = "fade";
    }
    prevRef.current = activeTab;
  }

  return dirRef.current;
}

export function ProfileTabPanel({
  tabKey,
  direction = "fade",
  className,
  children,
}: {
  tabKey: string;
  direction?: TabDirection;
  className?: string;
  children: ReactNode;
}) {
  const animClass =
    direction === "right"
      ? "animate-tab-enter-right"
      : direction === "left"
      ? "animate-tab-enter-left"
      : "animate-tab-enter-fade";
  return (
    <div key={tabKey} className={cn(animClass, className)}>
      {children}
    </div>
  );
}

/* ===========================
   RESILIENT FACE-SAFE PORTRAIT
=========================== */

export function PortraitFrame({
  src,
  fallbackSrc,
  alt,
  fallbackText,
  variant = "bust",
  shape = "rounded",
  isCroppedFace = false,
  focalPosition,
  scrim,
  accentColor,
  hoverScale = false,
  className,
}: {
  src?: string | null;
  fallbackSrc?: string | null;
  alt: string;
  fallbackText?: string;
  variant?: "avatar" | "bust" | "splash";
  shape?: "rounded" | "circle";
  isCroppedFace?: boolean;
  focalPosition?: string;
  scrim?: boolean;
  accentColor?: string;
  hoverScale?: boolean;
  className?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [failedFallback, setFailedFallback] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const usingFallback = Boolean((!src || failedSrc === src) && fallbackSrc && failedFallback !== fallbackSrc);
  const activeSrc =
    src && failedSrc !== src
      ? src
      : fallbackSrc && failedFallback !== fallbackSrc
      ? fallbackSrc
      : null;
  const showImg = Boolean(activeSrc);
  const isLoaded = activeSrc !== null && loadedSrc === activeSrc;

  useLayoutEffect(() => {
    const el = imgRef.current;
    if (el && activeSrc && el.complete && el.naturalWidth > 0) {
      setLoadedSrc(activeSrc);
    }
  }, [activeSrc]);

  const handleImgError = () => {
    if (activeSrc === src) {
      setFailedSrc(src ?? null);
    } else if (activeSrc === fallbackSrc) {
      setFailedFallback(fallbackSrc ?? null);
    }
  };
  const initials = (fallbackText || alt || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");

  if (variant === "splash") {
    return (
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none relative overflow-hidden bg-transparent",
          className
        )}
        style={{
          maskImage:
            "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 20%, black 46%)",
          WebkitMaskImage:
            "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 20%, black 46%)",
        }}
      >
        {showImg && (
          <img
            ref={imgRef}
            src={activeSrc!}
            alt={alt}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={() => setLoadedSrc(activeSrc)}
            onError={handleImgError}
            style={focalPosition ? { objectPosition: focalPosition } : undefined}
            className={cn(
              "h-full w-full object-cover img-fade-in",
              !focalPosition ? (usingFallback ? "object-center" : "object-[50%_22%]") : "",
              isLoaded ? "opacity-100" : "opacity-0",
              hoverScale ? "portrait-hover-scale" : ""
            )}
          />
        )}
      </div>
    );
  }

  const showScrim = scrim ?? variant === "bust";
  const isPhotoFrame = variant === "bust";

  return (
    <div
      className={cn(
        "relative overflow-hidden",
        isPhotoFrame ? "bg-[#131215]" : "bg-[var(--bg-elevated)]",
        variant === "avatar"
          ? shape === "circle"
            ? "rounded-full ring-1 ring-[var(--border-hairline)]"
            : "rounded-xl border border-[var(--border-hairline)]"
          : "",
        className
      )}
    >
      {showImg ? (
        <img
          ref={imgRef}
          src={activeSrc!}
          alt={alt}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setLoadedSrc(activeSrc)}
          onError={handleImgError}
          style={focalPosition ? { objectPosition: focalPosition } : undefined}
          className={cn(
            "h-full w-full object-cover img-fade-in",
            !focalPosition
              ? isCroppedFace && !usingFallback
                ? "object-center"
                : "object-[50%_18%]"
              : "",
            isLoaded ? "opacity-100" : "opacity-0",
            hoverScale ? "portrait-hover-scale" : ""
          )}
        />
      ) : (
        <div
          className="flex h-full w-full items-center justify-center text-[13px] font-semibold tracking-tight"
          style={{
            color: accentColor ?? "var(--text-subtle)",
            background: isPhotoFrame
              ? accentColor
                ? `radial-gradient(circle at 50% 40%, color-mix(in srgb, ${accentColor} 18%, transparent), #131215 72%)`
                : "#131215"
              : accentColor
              ? `radial-gradient(circle at 50% 40%, color-mix(in srgb, ${accentColor} 14%, transparent), var(--bg-elevated) 75%)`
              : "var(--bg-elevated)",
          }}
        >
          {initials}
        </div>
      )}
      {showScrim && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#131215]/95 via-[#131215]/45 to-transparent"
        />
      )}
    </div>
  );
}

export function SafeIcon({
  src,
  alt,
  fallbackText,
  fit = "contain",
  surface = "default",
  className,
}: {
  src?: string | null;
  alt: string;
  fallbackText?: string;
  fit?: "contain" | "cover";
  surface?: "default" | "dark-glyph";
  className?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImg = Boolean(src) && failedSrc !== src;
  const monogram = (fallbackText || alt || "?")
    .trim()
    .slice(0, 2)
    .toUpperCase();

  if (!showImg) {
    return (
      <span
        aria-label={alt || undefined}
        className={cn(
          "inline-flex items-center justify-center rounded-md bg-[var(--bg-icon-well)] text-[10px] font-medium text-[var(--text-subtle)] select-none",
          className
        )}
      >
        {monogram}
      </span>
    );
  }

  return (
    <img
      src={src!}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(src ?? null)}
      className={cn(
        fit === "cover" ? "object-cover" : "object-contain",
        surface === "dark-glyph" ? "bg-[var(--bg-glyph-well)] p-0.5" : "",
        className
      )}
    />
  );
}

/* ===========================
   DOSSIER HEADER & STAT STRIP
=========================== */

export interface DossierStatCell {
  label: string;
  value: string | number;
  accent?: string;
}

export function DossierStatStrip({
  stats,
  className,
}: {
  stats: DossierStatCell[];
  className?: string;
}) {
  if (stats.length === 0) return null;
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-4 sm:px-5 py-2.5",
        className
      )}
    >
      {stats.map((item) => (
        <div key={item.label} className="min-w-0">
          <div className="text-[10.5px] text-[var(--text-muted)] truncate">
            {item.label}
          </div>
          <div
            className="tabular-nums-ui mt-0.5 text-[14px] font-semibold leading-tight text-[var(--text-primary)] truncate"
            style={item.accent ? { color: item.accent } : undefined}
          >
            {typeof item.value === "number" ? item.value.toLocaleString() : item.value}
          </div>
        </div>
      ))}
    </div>
  );
}

export function DossierHeaderShell({
  name,
  uid,
  avatarUrl,
  avatarFallbackSrc,
  avatarFallback,
  avatarShape = "rounded",
  accentColor,
  backdropUrl,
  backdropFallbackUrl,
  backdropFit = "portrait",
  ditherCorner = false,
  badges,
  signature,
  meta,
  rightSlot,
  stats,
}: {
  name: string;
  uid?: string;
  avatarUrl?: string | null;
  avatarFallbackSrc?: string | null;
  avatarFallback?: string;
  avatarShape?: "rounded" | "circle";
  accentColor: string;
  backdropUrl?: string | null;
  backdropFallbackUrl?: string | null;
  backdropFit?: "portrait" | "banner";
  ditherCorner?: boolean;
  badges?: ReactNode;
  signature?: string | null;
  meta?: { label: string; value: string }[];
  rightSlot?: ReactNode;
  stats?: DossierStatCell[];
}) {
  const [copied, setCopied] = useState(false);
  const [failedBackdrop, setFailedBackdrop] = useState<string | null>(null);
  const [failedBackdropFb, setFailedBackdropFb] = useState<string | null>(null);
  const activeBackdrop =
    backdropUrl && failedBackdrop !== backdropUrl
      ? backdropUrl
      : backdropFallbackUrl && failedBackdropFb !== backdropFallbackUrl
      ? backdropFallbackUrl
      : null;
  const showBackdrop = Boolean(activeBackdrop);

  const handleCopy = async () => {
    if (!uid) return;
    try {
      await navigator.clipboard.writeText(uid);
      setCopied(true);
      toast.success(`Copied UID ${uid}`);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error("Could not copy UID");
    }
  };

  return (
    <section className="surface-card-lifted relative overflow-hidden rounded-xl">
      {/* Subtle atmospheric accent wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(520px 220px at 88% 12%, color-mix(in srgb, ${accentColor} 14%, transparent), transparent 72%)`,
        }}
      />

      {ditherCorner && (
        <div
          aria-hidden="true"
          className="chrome-dither pointer-events-none absolute right-0 top-0 h-28 w-44 opacity-50"
          style={{
            maskImage: "radial-gradient(ellipse at top right, black 20%, transparent 75%)",
            WebkitMaskImage: "radial-gradient(ellipse at top right, black 20%, transparent 75%)",
          }}
        />
      )}

      {/* Optional right-masked backdrop / namecard / secretary art */}
      {showBackdrop && (
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-y-0 right-0 overflow-hidden",
            backdropFit === "banner" ? "w-[64%]" : "w-[52%] opacity-[0.2]"
          )}
          style={{
            opacity: backdropFit === "banner" ? "var(--dossier-banner-opacity)" : undefined,
            maskImage:
              backdropFit === "banner"
                ? "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.32) 46%, black 80%)"
                : "linear-gradient(to right, transparent 0%, black 48%)",
            WebkitMaskImage:
              backdropFit === "banner"
                ? "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.32) 46%, black 80%)"
                : "linear-gradient(to right, transparent 0%, black 48%)",
          }}
        >
          <img
            src={activeBackdrop!}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => {
              if (activeBackdrop === backdropUrl) {
                setFailedBackdrop(backdropUrl ?? null);
              } else if (activeBackdrop === backdropFallbackUrl) {
                setFailedBackdropFb(backdropFallbackUrl ?? null);
              }
            }}
            className={cn(
              "h-full w-full object-cover",
              backdropFit === "banner" ? "object-center" : "object-[50%_20%]"
            )}
          />
        </div>
      )}

      <div className="relative z-10 flex flex-wrap items-start justify-between gap-4 p-4 sm:p-5">
        <div className="flex items-start gap-3.5 min-w-0 flex-1">
          <PortraitFrame
            src={avatarUrl}
            fallbackSrc={avatarFallbackSrc}
            alt={name}
            fallbackText={avatarFallback || name}
            variant="avatar"
            shape={avatarShape}
            isCroppedFace
            accentColor={accentColor}
            className="h-16 w-16 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-[21px] font-semibold leading-tight tracking-[-0.025em] text-[var(--text-primary)] truncate">
                {name}
              </h2>
              {badges}
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11.5px] text-[var(--text-muted)]">
              {uid && (
                <button
                  type="button"
                  onClick={handleCopy}
                  title="Copy UID"
                  className="btn-press font-mono-tech inline-flex items-center gap-1 rounded-md bg-[var(--bg-elevated)]/80 px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <span>UID {uid}</span>
                  {copied ? (
                    <Check className="h-2.5 w-2.5 text-[var(--tone-success)]" />
                  ) : (
                    <Copy className="h-2.5 w-2.5 opacity-70" />
                  )}
                </button>
              )}
              {meta?.map((m) => (
                <span key={m.label} className="inline-flex items-baseline gap-1">
                  <span className="text-[var(--text-subtle)]">{m.label}</span>
                  <span className="text-[var(--text-secondary)]">{m.value}</span>
                </span>
              ))}
            </div>

            {signature && (
              <p className="mt-2 max-w-2xl text-[12px] leading-relaxed text-[var(--text-muted)] line-clamp-2">
                “{signature}”
              </p>
            )}
          </div>
        </div>

        {rightSlot && (
          <div className="flex flex-col items-end gap-2 shrink-0">
            {rightSlot}
          </div>
        )}
      </div>

      {stats && stats.length > 0 && <DossierStatStrip stats={stats} />}
    </section>
  );
}

/* ===========================
   PROGRESSION PIPS (CONSTELLATION / EIDOLON / MINDSCAPE / POTENTIAL)
=========================== */

export function ProgressionPips({
  count,
  max = 6,
  shape = "diamond",
  color,
  label,
  onPhoto = false,
  compact = false,
}: {
  count: number;
  max?: number;
  shape?: "diamond" | "ring" | "film" | "bar";
  color: string;
  label?: string;
  onPhoto?: boolean;
  compact?: boolean;
}) {
  const clamped = Math.max(0, Math.min(max, count));
  return (
    <span className={cn("inline-flex items-center", compact ? "gap-1" : "gap-1.5")}>
      <span className={cn("inline-flex items-center", compact ? "gap-0.5" : "gap-1")}>
        {Array.from({ length: max }).map((_, idx) => {
          const lit = idx < clamped;
          const inactiveBorder = onPhoto
            ? "1px solid rgba(236, 231, 223, 0.32)"
            : "1px solid var(--border-strong)";

          if (shape === "film") {
            return (
              <span
                key={idx}
                aria-hidden="true"
                className={cn(
                  "inline-block rounded-[1px]",
                  compact ? "h-[4px] w-[7px]" : "h-[5px] w-[9px]"
                )}
                style={
                  lit
                    ? { backgroundColor: color }
                    : { backgroundColor: onPhoto ? "rgba(236,231,223,0.18)" : "var(--bg-hover)" }
                }
              />
            );
          }
          if (shape === "bar") {
            return (
              <span
                key={idx}
                aria-hidden="true"
                className={cn(
                  "inline-block rounded-[1px]",
                  compact ? "h-[7px] w-[3px]" : "h-[9px] w-[3.5px]"
                )}
                style={
                  lit
                    ? { backgroundColor: color }
                    : { backgroundColor: onPhoto ? "rgba(236,231,223,0.2)" : "var(--bg-hover)" }
                }
              />
            );
          }
          if (shape === "ring") {
            return (
              <span
                key={idx}
                aria-hidden="true"
                className={cn(
                  "inline-block rounded-full",
                  compact ? "h-[5.5px] w-[5.5px]" : "h-[6.5px] w-[6.5px]"
                )}
                style={
                  lit
                    ? {
                        backgroundColor: color,
                        boxShadow: onPhoto
                          ? `0 0 6px color-mix(in srgb, ${color} 50%, transparent)`
                          : undefined,
                      }
                    : { border: inactiveBorder }
                }
              />
            );
          }
          return (
            <span
              key={idx}
              aria-hidden="true"
              className={cn(
                "inline-block rotate-45 rounded-[1px]",
                compact ? "h-[5px] w-[5px]" : "h-[6px] w-[6px]"
              )}
              style={
                lit
                  ? {
                      backgroundColor: color,
                      boxShadow: onPhoto
                        ? `0 0 6px color-mix(in srgb, ${color} 50%, transparent)`
                        : undefined,
                    }
                  : { border: inactiveBorder }
              }
            />
          );
        })}
      </span>
      {label && (
        <span
          className={cn(
            "tabular-nums-ui font-semibold leading-none",
            compact ? "text-[10px]" : "text-[11px]"
          )}
          style={{ color }}
        >
          {label}
        </span>
      )}
    </span>
  );
}

/* ===========================
   EXPANDABLE INSPECTOR DRAWER
=========================== */

export function InspectorDrawer({
  open,
  title,
  subtitle,
  badge,
  avatarSrc,
  avatarFallbackSrc,
  accentColor,
  headerMeta,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  badge?: ReactNode;
  avatarSrc?: string | null;
  avatarFallbackSrc?: string | null;
  accentColor: string;
  headerMeta?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const drawerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !title || !drawerRef.current) return;
    const reduceMotion =
      document.documentElement.dataset.reduceMotion === "true" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const rect = drawerRef.current.getBoundingClientRect();
    if (rect.top < 60 || rect.bottom > window.innerHeight - 20) {
      drawerRef.current.scrollIntoView({
        behavior: reduceMotion ? "auto" : "smooth",
        block: "nearest",
      });
    }
  }, [open, title]);

  return (
    <div
      ref={drawerRef}
      className="collapsible-grid"
      data-open={open}
      aria-hidden={!open}
      // @ts-expect-error React 19 inert attribute support
      inert={!open ? "" : undefined}
    >
      <div>
        <div className="surface-card-lifted overflow-hidden rounded-xl mt-2.5">
          <span
            aria-hidden="true"
            className="block h-[2px] w-full"
            style={{ backgroundColor: accentColor, opacity: 0.85 }}
          />
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-4 py-3">
            <div className="flex items-center gap-3 min-w-0">
              {(avatarSrc || avatarFallbackSrc) && (
                <PortraitFrame
                  src={avatarSrc}
                  fallbackSrc={avatarFallbackSrc}
                  alt={title}
                  variant="avatar"
                  isCroppedFace
                  accentColor={accentColor}
                  className="h-10 w-10 shrink-0 rounded-lg"
                />
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-[15px] font-semibold text-[var(--text-primary)] truncate">
                    {title}
                  </span>
                  {badge}
                </div>
                {subtitle && (
                  <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)] truncate">
                    {subtitle}
                  </div>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {headerMeta}
              <button
                type="button"
                tabIndex={open ? 0 : -1}
                onClick={onClose}
                className="btn-press inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
                <span>Close</span>
              </button>
            </div>
          </div>
          <div>{children}</div>
        </div>
      </div>
    </div>
  );
}

/* ===========================
   ENDGAME CYCLE GRID + FULL-WIDTH DRAWER
=========================== */

export interface EndgameCycleItem {
  id: string;
  name: string;
  subtitle: string;
  progress: number;
  maxProgress: number;
  progressLabel: string;
  cleared: boolean;
  endTime: number;
  isPrevious?: boolean;
  accentColor: string;
  secondaryMetric?: string;
  hasDetails: boolean;
  detailsLabel?: string;
}

function formatPastEndDate(endUnix: number): string {
  if (!endUnix || endUnix <= 0) return "Previous cycle";
  try {
    const dt = new Date(endUnix * 1000);
    return `Ended ${dt.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
  } catch {
    return "Previous cycle";
  }
}

export function EndgameCycleGrid({
  items,
  expandedId,
  onToggle,
}: {
  items: EndgameCycleItem[];
  expandedId: string | null;
  onToggle: (id: string) => void;
}) {
  if (items.length === 0) return null;
  const colsClass =
    items.length === 1
      ? "grid-cols-1"
      : items.length === 2
      ? "grid-cols-1 sm:grid-cols-2"
      : items.length >= 4
      ? "grid-cols-1 sm:grid-cols-2 xl:grid-cols-4"
      : "grid-cols-1 md:grid-cols-2 xl:grid-cols-3";

  return (
    <div className={cn("grid gap-3 items-stretch", colsClass)}>
      {items.map((item) => {
        const timer = item.isPrevious
          ? { label: formatPastEndDate(item.endTime), urgent: false }
          : formatEndgameCountdown(item.endTime);
        const expanded = expandedId === item.id;
        const hasBar = item.maxProgress > 0;
        const pct = hasBar
          ? Math.min(100, Math.round((item.progress / item.maxProgress) * 100))
          : 0;
        const barColor = item.cleared ? "var(--tone-success)" : item.accentColor;

        return (
          <div
            key={item.id}
            style={
              expanded
                ? { boxShadow: `inset 0 0 0 1px ${item.accentColor}` }
                : undefined
            }
            className={cn(
              "surface-card flex flex-col overflow-hidden rounded-xl transition-[border-color,background-color,box-shadow] duration-150",
              expanded ? "bg-[var(--bg-elevated)]" : ""
            )}
          >
            <span
              aria-hidden="true"
              className="h-[2px] w-full shrink-0"
              style={{ backgroundColor: barColor, opacity: expanded ? 1 : 0.72 }}
            />
            <div className="flex flex-col gap-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">
                    {item.name}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-muted)] truncate">
                    {item.subtitle}
                  </div>
                </div>
                <span
                  className={cn(
                    "tabular-nums-ui shrink-0 rounded-md px-2 py-0.5 text-[10.5px] font-medium",
                    timer.urgent && !item.cleared
                      ? "bg-[var(--tone-warning)]/14 text-[var(--tone-warning)]"
                      : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                  )}
                >
                  {timer.label}
                </span>
              </div>

              <div className="space-y-2">
                <div className="flex items-baseline justify-between gap-2">
                  <div
                    className="font-display tabular-nums-ui text-[22px] font-semibold leading-none tracking-[-0.025em]"
                    style={{ color: barColor }}
                  >
                    {item.progressLabel}
                  </div>
                  {item.secondaryMetric && (
                    <span className="tabular-nums-ui text-[11.5px] font-medium text-[var(--text-secondary)] truncate">
                      {item.secondaryMetric}
                    </span>
                  )}
                </div>
                {hasBar && (
                  <div
                    role="progressbar"
                    aria-label={`${item.name} progress`}
                    aria-valuenow={item.progress}
                    aria-valuemin={0}
                    aria-valuemax={item.maxProgress}
                    className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]"
                  >
                    <div
                      className="h-full rounded-full transition-[width] duration-300 ease-[var(--ease-out)]"
                      style={{ width: `${pct}%`, backgroundColor: barColor, opacity: 0.88 }}
                    />
                  </div>
                )}
              </div>
            </div>

            {item.hasDetails && (
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => onToggle(item.id)}
                className="btn-press mt-auto flex w-full items-center justify-between border-t border-[var(--border-hairline)] px-4 py-2 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <span>{item.detailsLabel || "View clear log"}</span>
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
      })}
    </div>
  );
}

export function EndgameClearDrawer({
  open,
  title,
  accentColor,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  accentColor: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <div
      className="collapsible-grid"
      data-open={open}
      aria-hidden={!open}
      // @ts-expect-error React 19 inert attribute support
      inert={!open ? "" : undefined}
    >
      <div>
        <div className="surface-card-lifted overflow-hidden rounded-xl mt-2.5">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: accentColor }}
              />
              <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                {title}
              </span>
            </div>
            <button
              type="button"
              tabIndex={open ? 0 : -1}
              onClick={onClose}
              className="btn-press inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3 w-3" />
              <span>Hide</span>
            </button>
          </div>
          <div>{children}</div>
        </div>
      </div>
    </div>
  );
}

/* ===========================
   SHARED HOYO MONTHLY LEDGER CARD
=========================== */

const LEDGER_PALETTE_CANDIDATES = [
  { color: "var(--gi-geo)", hue: "gold" },
  { color: "var(--gi-hydro)", hue: "blue" },
  { color: "var(--gi-anemo)", hue: "green" },
  { color: "var(--gi-electro)", hue: "purple" },
  { color: "var(--gi-pyro)", hue: "red" },
  { color: "var(--text-muted)", hue: "neutral" },
];

function accentHueGroup(accentColor: string): string {
  const k = accentColor.toLowerCase();
  if (k.includes("geo") || k.includes("warning") || k.includes("imaginary")) return "gold";
  if (k.includes("lightning") || k.includes("electro") || k.includes("ether")) return "purple";
  if (k.includes("success") || k.includes("anemo") || k.includes("dendro")) return "green";
  if (k.includes("hydro") || k.includes("ice") || k.includes("prts")) return "blue";
  if (k.includes("pyro") || k.includes("fire") || k.includes("zzz-accent") || k.includes("nikke-accent")) return "red";
  return "";
}

function formatCompactLedgerNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 100_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

export function HoyoMonthlyLedgerCard({
  ledger,
  accentColor,
}: {
  ledger: HoyoMonthlyLedger;
  accentColor: string;
}) {
  const primary = ledger.currencies[0];
  const secondary = ledger.currencies.slice(1);
  if (!primary && ledger.breakdown.length === 0) return null;

  const primaryHue = accentHueGroup(accentColor);
  const segPalette = [
    accentColor,
    ...LEDGER_PALETTE_CANDIDATES.filter((c) => c.hue !== primaryHue).map((c) => c.color),
  ];

  const topSources = ledger.breakdown.slice(0, 5);
  const restSources = ledger.breakdown.slice(5);
  const restAmount = restSources.reduce((acc, s) => acc + s.amount, 0);
  const restPercent = restSources.reduce((acc, s) => acc + s.percent, 0);
  const barSegments =
    restSources.length > 0 && (restAmount > 0 || restPercent > 0)
      ? [...topSources, { label: "Other sources", amount: restAmount, percent: restPercent }]
      : topSources;
  const totalPct = barSegments.reduce((s, x) => s + Math.max(0, x.percent), 0);
  const totalAmt = barSegments.reduce((s, x) => s + Math.max(0, x.amount), 0);

  return (
    <section className="surface-card rounded-xl overflow-hidden">
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
        {/* Left: Primary figure + MoM + pulls + secondary currencies */}
        <div className="lg:col-span-5 p-4 flex flex-col justify-between gap-3.5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                {ledger.month_label} income
              </h3>
              {ledger.pulls_equiv !== null && ledger.pulls_equiv > 0 && (
                <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                  ~{ledger.pulls_equiv.toLocaleString()} pull
                  {ledger.pulls_equiv === 1 ? "" : "s"}
                </span>
              )}
            </div>

            {primary && (
              <div className="mt-2 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <span
                  className="font-display tabular-nums-ui text-[26px] font-semibold leading-none tracking-[-0.025em]"
                  style={{ color: accentColor }}
                  title={`${primary.amount.toLocaleString()} ${primary.label}`}
                >
                  {primary.amount.toLocaleString()}
                </span>
                <span className="text-[12px] text-[var(--text-muted)]">
                  {primary.label}
                </span>
                {primary.mom_percent !== null && (
                  <span
                    className={cn(
                      "tabular-nums-ui text-[11px] font-medium",
                      primary.mom_percent > 0
                        ? "text-[var(--tone-success)]"
                        : primary.mom_percent < 0
                        ? "text-[var(--tone-warning)]"
                        : "text-[var(--text-muted)]"
                    )}
                    title={
                      primary.previous_amount !== null
                        ? `Last month: ${primary.previous_amount.toLocaleString()}`
                        : undefined
                    }
                  >
                    {primary.mom_percent > 0
                      ? `+${primary.mom_percent}%`
                      : `${primary.mom_percent}%`}{" "}
                    vs last mo
                  </span>
                )}
              </div>
            )}
          </div>

          {secondary.length > 0 && (
            <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)] pt-2 text-[12px]">
              {secondary.map((cur) => (
                <div
                  key={cur.key}
                  className="flex items-center justify-between gap-2 py-1.5 first:pt-0.5 last:pb-0"
                  title={`${cur.amount.toLocaleString()} ${cur.label}`}
                >
                  <span className="text-[var(--text-muted)] truncate">{cur.label}</span>
                  <div className="tabular-nums-ui flex items-baseline gap-2 shrink-0">
                    <span className="font-medium text-[var(--text-primary)]">
                      {formatCompactLedgerNum(cur.amount)}
                    </span>
                    {cur.mom_percent !== null && (
                      <span
                        className={cn(
                          "text-[10.5px]",
                          cur.mom_percent > 0
                            ? "text-[var(--tone-success)]"
                            : cur.mom_percent < 0
                            ? "text-[var(--tone-warning)]"
                            : "text-[var(--text-muted)]"
                        )}
                      >
                        {cur.mom_percent > 0
                          ? `+${cur.mom_percent}%`
                          : `${cur.mom_percent}%`}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right: Direct-labeled stacked horizontal bar + 2-col breakdown */}
        <div className="lg:col-span-7 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--text-secondary)]">
              Income breakdown
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">
              {ledger.primary_currency_label} by source
            </span>
          </div>

          {barSegments.length > 0 ? (
            <>
              <div
                aria-hidden="true"
                className="flex h-2 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)] gap-[1.5px]"
              >
                {barSegments.map((seg, idx) => {
                  const weight =
                    totalPct > 0
                      ? (Math.max(0, seg.percent) / totalPct) * 100
                      : totalAmt > 0
                      ? (Math.max(0, seg.amount) / totalAmt) * 100
                      : 0;
                  if (weight <= 0) return null;
                  return (
                    <div
                      key={seg.label}
                      title={`${seg.label}: ${seg.amount.toLocaleString()} (${seg.percent}%)`}
                      style={{
                        width: `${weight}%`,
                        backgroundColor: segPalette[idx % segPalette.length],
                      }}
                      className="h-full min-w-[3px] first:rounded-l-full last:rounded-r-full transition-[width] duration-300 ease-[var(--ease-out)]"
                    />
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-1 text-[11.5px]">
                {barSegments.map((seg, idx) => (
                  <div
                    key={seg.label}
                    className="flex items-center justify-between gap-2 py-1"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{
                          backgroundColor: segPalette[idx % segPalette.length],
                        }}
                      />
                      <span className="text-[var(--text-secondary)] truncate">
                        {seg.label}
                      </span>
                    </span>
                    <span className="tabular-nums-ui shrink-0 text-[var(--text-primary)] font-medium">
                      {seg.amount.toLocaleString()}
                      <span className="ml-1.5 text-[10.5px] font-normal text-[var(--text-muted)]">
                        {seg.percent}%
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="py-4 text-[12px] text-[var(--text-muted)]">
              No source breakdown recorded for this month yet.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/* ===========================
   EMPTY STATE & SKELETON
=========================== */

export function ProfileEmptyState({
  variant,
  title,
  description,
  onOpenSettings,
  onRetry,
  retrying = false,
}: {
  variant: "disconnected" | "error" | "empty";
  title: string;
  description: string;
  onOpenSettings?: () => void;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  return (
    <section className="surface-card-lifted rounded-xl px-5 py-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <span
            className={cn(
              "mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
              variant === "error"
                ? "bg-[var(--tone-error)]/12 text-[var(--tone-error)]"
                : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
            )}
          >
            <AlertCircle className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="text-[13.5px] font-medium text-[var(--text-primary)]">
              {title}
            </div>
            <p className="mt-1 max-w-xl text-[12px] leading-relaxed text-[var(--text-muted)]">
              {description}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onRetry && (
            <button
              type="button"
              disabled={retrying}
              onClick={onRetry}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-45"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", retrying ? "animate-spin" : "")} />
              <span>{retrying ? "Syncing…" : "Retry"}</span>
            </button>
          )}
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="btn-press btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
            >
              <Settings className="h-3.5 w-3.5" />
              <span>Open Settings</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

export function ProfileSkeleton({
  endgameCols = 3,
  rosterCols = 4,
}: {
  endgameCols?: 2 | 3 | 4;
  rosterCols?: 3 | 4 | 5;
}) {
  return (
    <div className="space-y-5">
      <div className="surface-card-lifted overflow-hidden rounded-xl">
        <div className="flex items-center gap-4 p-5">
          <div className="skeleton-box h-16 w-16 rounded-full shrink-0" />
          <div className="flex-1 space-y-2">
            <div className="skeleton-box h-5 w-44 rounded-md" />
            <div className="skeleton-box h-3.5 w-64 rounded-md" />
          </div>
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-6 border-t border-[var(--border-hairline)] divide-x divide-[var(--border-hairline)]">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="p-3 space-y-1.5">
              <div className="skeleton-box h-2.5 w-14 rounded" />
              <div className="skeleton-box h-4 w-10 rounded" />
            </div>
          ))}
        </div>
      </div>

      {/* Inner profile underline tab bar skeleton */}
      <div className="flex items-center gap-5 border-b border-[var(--border-hairline)] pb-2.5 px-1">
        <div className="skeleton-box h-3.5 w-16 rounded" />
        <div className="skeleton-box h-3.5 w-16 rounded" />
        <div className="skeleton-box h-3.5 w-14 rounded" />
      </div>

      <div
        className={cn(
          "grid gap-3",
          endgameCols === 2
            ? "grid-cols-1 sm:grid-cols-2"
            : endgameCols === 4
            ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
            : "grid-cols-1 sm:grid-cols-3"
        )}
      >
        {Array.from({ length: endgameCols }).map((_, i) => (
          <div key={i} className="surface-card rounded-xl p-4 space-y-3">
            <div className="skeleton-box h-4 w-28 rounded" />
            <div className="skeleton-box h-6 w-20 rounded" />
            <div className="skeleton-box h-1.5 w-full rounded-full" />
          </div>
        ))}
      </div>

      <div
        className={cn(
          "grid gap-2.5",
          rosterCols === 3
            ? "grid-cols-1 sm:grid-cols-3"
            : rosterCols === 5
            ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5"
            : "grid-cols-2 sm:grid-cols-4"
        )}
      >
        {Array.from({ length: rosterCols }).map((_, i) => (
          <div key={i} className="surface-card rounded-xl overflow-hidden">
            <div className="skeleton-box h-[132px] w-full" />
            <div className="p-3 space-y-1.5">
              <div className="skeleton-box h-3.5 w-24 rounded" />
              <div className="skeleton-box h-3 w-16 rounded" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
