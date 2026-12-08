import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ShieldAlert,
} from "../icons";
import { cn } from "../../lib/utils";
import { halcyonToast } from "../../lib/halcyonToast";
import {
  deckSpring,
  gentleEase,
  instantTransition,
  pillSpring,
  snappySpring,
} from "../../lib/motion";
import { useVisualPrefs } from "../../lib/preferences";
import { useVisibleInterval } from "../../lib/liveStores";
import {
  AsciiHalftoneAccent,
  CORNER_DITHER_BR_MASK,
  CORNER_DITHER_TR_MASK,
  DossierMetricValue,
  InspectorPagerControls,
  PortraitFrame,
  ProfileDitherOverlay,
  getInteractiveCardStyle,
  hashProfileDitherOffset,
} from "./ProfilePrimitives";

/* ===========================
   SHARED FORMATTING & STATE HELPERS
=========================== */

export function StudioMetaDot({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("text-[var(--text-subtle)]/65", className)}
    >
      ·
    </span>
  );
}

/**
 * Renders an inline dot-separated metadata rail where each middot is paired
 * inside a `whitespace-nowrap` wrapper with its following token so middots
 * never dangle at the end of a wrapped line.
 */
export function ProfileMetaRail({
  items,
  className,
}: {
  items: readonly (ReactNode | false | null | undefined)[];
  className?: string;
}) {
  const visible = items.filter(
    (item): item is ReactNode =>
      item !== null && item !== undefined && item !== false && item !== ""
  );
  if (visible.length === 0) return null;
  return (
    <div
      className={cn(
        "mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-[var(--text-muted)] [text-shadow:0_1px_6px_rgba(12,11,14,0.85)]",
        className
      )}
    >
      {visible.map((item, idx) =>
        idx === 0 ? (
          <span key={idx} className="whitespace-nowrap inline-flex items-center">
            {item}
          </span>
        ) : (
          <span
            key={idx}
            className="whitespace-nowrap inline-flex items-center gap-1.5"
          >
            <StudioMetaDot />
            {item}
          </span>
        )
      )}
    </div>
  );
}

export function formatErrorMessage(err: unknown, fallback: string): string {
  if (typeof err === "string" && err.trim()) return err;
  if (err instanceof Error && err.message.trim()) return err.message;
  return fallback;
}

export function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

export function formatDurationShort(
  totalSeconds: number,
  zeroLabel = "0m"
): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  if (clamped <= 0) return zeroLabel;
  const days = Math.floor(clamped / 86400);
  const hours = Math.floor((clamped % 86400) / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${Math.max(1, mins)}m`;
}

export function toggleStringInList(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
}

/**
 * Shared clipboard copy hook with timed reset & Halcyon Profiles toast feedback.
 */
export function useCopyBuildSummary(
  summary: string | null | undefined,
  options?: {
    resetKey?: string | number | null;
    successTitle?: string;
    successDescription?: string;
    timeoutMs?: number;
  }
) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);
  const resetKey = options?.resetKey;
  const successTitle = options?.successTitle ?? "Build summary copied";
  const successDescription =
    options?.successDescription ?? "Ready to paste into Discord or notes.";
  const timeoutMs = options?.timeoutMs ?? 1600;

  useEffect(() => {
    setCopied(false);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, [resetKey]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const copy = useCallback(async () => {
    if (!summary) return;
    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      halcyonToast.success(successTitle, {
        category: "Profiles",
        description: successDescription,
      });
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setCopied(false);
      }, timeoutMs);
    } catch {
      halcyonToast.error("Could not copy build", {
        category: "Profiles",
        description: "Clipboard access was blocked by the system.",
      });
    }
  }, [summary, successTitle, successDescription, timeoutMs]);

  return { copied, copy };
}

/**
 * Keyboard navigation for Build Studios: Escape closes cleanly when no modal
 * or text input is active, plus optional ArrowLeft / ArrowRight paging.
 */
export function useStudioKeyboardNav(
  active: boolean,
  onClose: () => void,
  options?: {
    guardRef?: RefObject<boolean>;
    onPrev?: () => void;
    onNext?: () => void;
    pagerTotal?: number;
  }
) {
  const guardRef = options?.guardRef;
  const onPrev = options?.onPrev;
  const onNext = options?.onNext;
  const pagerTotal = options?.pagerTotal ?? 0;

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        guardRef?.current ||
        document.querySelector('[role="dialog"]')
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowLeft" && onPrev && pagerTotal > 1) {
        e.preventDefault();
        onPrev();
      } else if (e.key === "ArrowRight" && onNext && pagerTotal > 1) {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, onClose, guardRef, onPrev, onNext, pagerTotal]);
}

/**
 * Visibility-aware live clock tick (ms) for stamina/Waveplate/countdown displays.
 */
export function useLiveClockMs(
  intervalMs: number,
  enabled: boolean,
  resetKey?: string | number | null
): number {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
  }, [resetKey]);

  useVisibleInterval(
    () => {
      setNowMs(Date.now());
    },
    intervalMs,
    enabled
  );

  return nowMs;
}

/* ===========================
   1. FRAMED HERO HEADER SHELL
=========================== */

export interface ProfileHeaderMetric {
  label: string;
  value: string | number;
  accent?: string;
}

export interface ProfileHeaderBannerCandidate {
  src: string;
  isPortrait?: boolean;
}

export interface ProfileHeroHeaderProps {
  accentColor: string;
  accentTintPct?: number;
  ditherSeed: string;
  bannerUrl?: string | null;
  bannerCandidates?: readonly ProfileHeaderBannerCandidate[];
  bannerResetKey?: string | number | null;
  bannerWidthClass?: string;
  bannerObjectPosition?: string;
  bannerOpacityClass?: string;
  bannerScale?: number;
  bannerTransformOrigin?: string;
  bannerMask?: string;
  bannerScrim?: string;
  fallbackRightBackground?: string;
  fallbackRightDitherSeed?: string;
  avatar?: {
    src?: string | null;
    fallbackSrc?: string | null;
    alt: string;
    fallbackText?: string;
    shape?: "rounded" | "circle";
    focalPosition?: string;
    accentColor?: string;
    className?: string;
  };
  avatarNode?: ReactNode;
  title: ReactNode;
  titleStyle?: CSSProperties;
  titleClassName?: string;
  titleExtra?: ReactNode;
  metaRail?: ReactNode;
  quote?: string | null;
  quoteClassName?: string;
  metrics?: readonly ProfileHeaderMetric[];
  rightExtra?: ReactNode;
}

const DEFAULT_HEADER_BANNER_MASK =
  "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.16) 16%, rgba(0,0,0,0.65) 44%, rgba(0,0,0,0.92) 76%, black 100%)";

const DEFAULT_HEADER_BANNER_SCRIM =
  "linear-gradient(to left, rgba(16,15,20,0.88) 0%, rgba(16,15,20,0.68) 48%, rgba(16,15,20,0.28) 78%, transparent 100%)";

export function ProfileHeroHeader({
  accentColor,
  accentTintPct = 12,
  ditherSeed,
  bannerUrl,
  bannerCandidates,
  bannerResetKey,
  bannerWidthClass = "w-[54%]",
  bannerObjectPosition,
  bannerOpacityClass = "opacity-[0.40]",
  bannerScale = 1,
  bannerTransformOrigin = "50% 50%",
  bannerMask = DEFAULT_HEADER_BANNER_MASK,
  bannerScrim = DEFAULT_HEADER_BANNER_SCRIM,
  fallbackRightBackground,
  fallbackRightDitherSeed,
  avatar,
  avatarNode,
  title,
  titleStyle,
  titleClassName,
  titleExtra,
  metaRail,
  quote,
  quoteClassName,
  metrics,
  rightExtra,
}: ProfileHeroHeaderProps) {
  const candidates = useMemo<readonly ProfileHeaderBannerCandidate[]>(() => {
    if (bannerCandidates && bannerCandidates.length > 0) return bannerCandidates;
    const clean = (bannerUrl ?? "").trim();
    return clean ? [{ src: clean, isPortrait: true }] : [];
  }, [bannerCandidates, bannerUrl]);

  const candidatesKey = useMemo(
    () => `${bannerResetKey ?? ""}::${candidates.map((c) => c.src).join("|")}`,
    [bannerResetKey, candidates]
  );

  const [candidateIdx, setCandidateIdx] = useState(0);
  useEffect(() => {
    setCandidateIdx(0);
  }, [candidatesKey]);

  const activeBanner = candidates[candidateIdx] ?? null;

  return (
    <header className="surface-card-lifted relative overflow-hidden rounded-2xl border border-white/[0.07] px-5 py-3.5">
      {/* Soft left atmospheric tint + whisper left-edge dither */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(380px 140px at 14% 50%, color-mix(in srgb, ${accentColor} ${accentTintPct}%, transparent), transparent 74%)`,
        }}
      />
      <ProfileDitherOverlay
        className="inset-y-0 left-0 w-44 opacity-[0.22]"
        style={{
          maskImage:
            "linear-gradient(to right, black 0%, rgba(0,0,0,0.45) 48%, transparent 100%)",
          WebkitMaskImage:
            "linear-gradient(to right, black 0%, rgba(0,0,0,0.45) 48%, transparent 100%)",
          backgroundPosition: hashProfileDitherOffset(ditherSeed),
        }}
      />

      {/* Right-side faded banner art flush to card edge (-inset-y-px -right-px eliminates 1px DPI slivers) */}
      {activeBanner ? (
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute -inset-y-px -right-px overflow-hidden",
            bannerWidthClass
          )}
          style={{
            maskImage: bannerMask,
            WebkitMaskImage: bannerMask,
          }}
        >
          <div
            className="h-full w-full"
            style={
              bannerScale > 1.005
                ? {
                    transform: `scale(${bannerScale})`,
                    transformOrigin: bannerTransformOrigin,
                  }
                : undefined
            }
          >
            <img
              key={activeBanner.src}
              src={activeBanner.src}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setCandidateIdx((i) => i + 1)}
              style={
                bannerObjectPosition
                  ? { objectPosition: bannerObjectPosition }
                  : undefined
              }
              className={cn(
                "h-full w-full object-cover",
                bannerOpacityClass,
                !bannerObjectPosition &&
                  (activeBanner.isPortrait === false
                    ? "object-center"
                    : "object-[50%_20%]")
              )}
            />
          </div>
          <div
            className="absolute inset-0"
            style={{ background: bannerScrim }}
          />
        </div>
      ) : fallbackRightBackground ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-y-px -right-px w-[58%] overflow-hidden"
          style={{ background: fallbackRightBackground }}
        >
          {fallbackRightDitherSeed && (
            <ProfileDitherOverlay
              className="right-0 top-0 h-full w-56 opacity-[0.22]"
              style={{
                maskImage: CORNER_DITHER_TR_MASK,
                WebkitMaskImage: CORNER_DITHER_TR_MASK,
                backgroundPosition: hashProfileDitherOffset(
                  fallbackRightDitherSeed
                ),
              }}
            />
          )}
        </div>
      ) : null}

      <div className="relative z-10 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        {/* Left Identity Block */}
        <div className="flex items-center gap-3.5 min-w-0 flex-1">
          {avatarNode ??
            (avatar ? (
              <PortraitFrame
                src={avatar.src}
                fallbackSrc={avatar.fallbackSrc}
                alt={avatar.alt}
                fallbackText={avatar.fallbackText}
                variant="avatar"
                shape={avatar.shape ?? "rounded"}
                isCroppedFace
                focalPosition={avatar.focalPosition}
                accentColor={avatar.accentColor ?? accentColor}
                className={
                  avatar.className ??
                  "h-[52px] w-[52px] shrink-0 rounded-xl border border-white/[0.12] bg-[#161519]"
                }
              />
            ) : null)}

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
              <h1
                className={cn(
                  "font-display text-[24px] font-semibold tracking-[-0.02em] leading-tight text-[var(--text-primary)] truncate",
                  titleClassName
                )}
                style={titleStyle}
              >
                {title}
              </h1>
              {titleExtra}
            </div>

            {metaRail}

            {quote?.trim() && (
              <p
                className={cn(
                  "mt-1 max-w-2xl truncate text-[12px] italic text-[var(--text-muted)]/90",
                  quoteClassName
                )}
              >
                “{quote.trim()}”
              </p>
            )}
          </div>
        </div>

        {/* Right Hairline Metrics Rail (+ Optional Actions) */}
        {((metrics && metrics.length > 0) || rightExtra) && (
          <div className="flex items-center gap-3.5 shrink-0">
            {metrics && metrics.length > 0 && (
              <div className="flex items-center divide-x divide-white/[0.1] shrink-0 [text-shadow:0_1px_8px_rgba(12,11,14,0.9)]">
                {metrics.map((m) => (
                  <div
                    key={m.label}
                    className="px-3 first:pl-0 last:pr-0 text-left"
                  >
                    <div className="text-[10.5px] font-medium leading-none text-[var(--text-secondary)]/85 whitespace-nowrap">
                      {m.label}
                    </div>
                    <div
                      className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)] whitespace-nowrap"
                      style={m.accent ? { color: m.accent } : undefined}
                    >
                      <DossierMetricValue value={m.value} />
                    </div>
                  </div>
                ))}
              </div>
            )}
            {rightExtra}
          </div>
        )}
      </div>
    </header>
  );
}

/* ===========================
   2. BUILD STUDIO / TABBED BODY VIEW SWITCH
=========================== */

export function ProfileStudioViewSwitch({
  studioActive,
  studioKey,
  bodyKey,
  studioContent,
  bodyContent,
  bodyClassName = "space-y-4",
}: {
  studioActive: boolean;
  studioKey: string;
  bodyKey: string;
  studioContent: ReactNode;
  bodyContent: ReactNode;
  bodyClassName?: string;
}) {
  const { enableAnimations } = useVisualPrefs();
  return (
    <AnimatePresence mode="wait" initial={false}>
      {studioActive ? (
        <motion.div
          key={studioKey}
          initial={
            enableAnimations ? { opacity: 0, y: 10, scale: 0.99 } : false
          }
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={
            enableAnimations
              ? { opacity: 0, y: -6, scale: 0.992 }
              : undefined
          }
          transition={
            enableAnimations
              ? { duration: 0.22, ease: gentleEase }
              : instantTransition
          }
        >
          {studioContent}
        </motion.div>
      ) : (
        <motion.div
          key={bodyKey}
          initial={enableAnimations ? { opacity: 0, y: 6 } : false}
          animate={{ opacity: 1, y: 0 }}
          exit={enableAnimations ? { opacity: 0, y: -6 } : undefined}
          transition={
            enableAnimations
              ? { duration: 0.18, ease: gentleEase }
              : instantTransition
          }
          className={bodyClassName}
        >
          {bodyContent}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ===========================
   3. BUILD STUDIO TOP BAR & DIRECTIONAL ART STAGE
=========================== */

export function BuildStudioTopBar({
  backLabel,
  onBack,
  title,
  meta,
  pagerIndex,
  pagerTotal,
  onPrev,
  onNext,
  buildSummaryText,
  hidePagerWhenSingle = false,
  rightPrefix,
}: {
  backLabel: string;
  onBack: () => void;
  title: ReactNode;
  meta?: ReactNode;
  pagerIndex: number;
  pagerTotal: number;
  onPrev: () => void;
  onNext: () => void;
  buildSummaryText?: string | null;
  hidePagerWhenSingle?: boolean;
  rightPrefix?: ReactNode;
}) {
  const showPager = !hidePagerWhenSingle || pagerTotal > 1;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/[0.07]">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 min-w-0">
        <button
          type="button"
          onClick={onBack}
          className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md px-2 -ml-2 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:bg-white/[0.05] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
          <span>{backLabel}</span>
        </button>

        <span
          aria-hidden="true"
          className="h-4 w-px shrink-0 bg-white/[0.09]"
        />

        <h2 className="font-display text-[20px] font-semibold tracking-[-0.02em] leading-none text-[var(--text-primary)] truncate">
          {title}
        </h2>

        {meta && (
          <div className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--text-muted)]">
            {meta}
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {rightPrefix}
        {showPager && (
          <InspectorPagerControls
            index={pagerIndex}
            total={pagerTotal}
            onPrev={onPrev}
            onNext={onNext}
            buildSummaryText={buildSummaryText}
          />
        )}
      </div>
    </div>
  );
}

/**
 * Overlapped simultaneous directional slide container for Spotlight and Studio art plates.
 * Prevents blank flash during unit transitions while honoring `enableAnimations`.
 */
export function DirectionalArtPlate({
  artKey,
  direction,
  className,
  style,
  rightScrim,
  rightScrimBreakpoint = "lg",
  bottomScrim,
  bottomScrimClassName = "h-36",
  children,
  overlay,
}: {
  artKey: string | number;
  direction: number;
  className?: string;
  style?: CSSProperties;
  rightScrim?: string;
  rightScrimBreakpoint?: "md" | "lg";
  bottomScrim?: string;
  bottomScrimClassName?: string;
  children: ReactNode;
  overlay?: ReactNode;
}) {
  const { enableAnimations } = useVisualPrefs();
  return (
    <div className={cn("relative overflow-hidden", className)} style={style}>
      <AnimatePresence initial={false} custom={direction}>
        <motion.div
          key={artKey}
          custom={direction}
          initial={
            enableAnimations
              ? { opacity: 0, x: direction * 30, scale: 1.035 }
              : false
          }
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={
            enableAnimations
              ? { opacity: 0, x: direction * -24, scale: 0.975 }
              : undefined
          }
          transition={enableAnimations ? deckSpring : instantTransition}
          className="absolute inset-0 z-10"
        >
          {children}
        </motion.div>
      </AnimatePresence>

      {rightScrim && (
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-0 z-20 hidden",
            rightScrimBreakpoint === "md" ? "md:block" : "lg:block"
          )}
          style={{ background: rightScrim }}
        />
      )}

      {bottomScrim && (
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-x-0 bottom-0 z-20",
            bottomScrimClassName
          )}
          style={{ background: bottomScrim }}
        />
      )}

      {overlay}
    </div>
  );
}

export const STUDIO_BOTTOM_SCRIM =
  "linear-gradient(to top, rgba(16,15,20,0.96) 0%, rgba(16,15,20,0.78) 46%, rgba(16,15,20,0.28) 76%, transparent 100%)";

export const SPOTLIGHT_BOTTOM_SCRIM =
  "linear-gradient(to top, var(--bg-surface) 0%, color-mix(in srgb, var(--bg-surface) 58%, transparent) 44%, transparent 100%)";

export const SPOTLIGHT_RIGHT_SCRIM =
  "linear-gradient(to right, transparent 40%, color-mix(in srgb, var(--bg-surface) 54%, transparent) 72%, var(--bg-surface) 98%)";

export const STUDIO_RIGHT_SCRIM =
  "linear-gradient(to right, transparent 60%, color-mix(in srgb, var(--bg-notes-card) 68%, transparent) 84%, var(--bg-notes-card) 100%)";

/**
 * Animated right-hand sheet panel for Spotlight and Build Studio views with
 * optional corner dither bloom and ASCII halftone ornament.
 */
export function DirectionalSheetPanel({
  sheetKey,
  direction,
  ditherSeed,
  ditherClassName = "right-0 top-0 h-32 w-56 max-w-[52%] opacity-[0.24]",
  asciiVariant,
  asciiClassName = "absolute right-6 bottom-[56px] hidden sm:block text-right opacity-90",
  duration = 0.21,
  className,
  children,
}: {
  sheetKey: string | number;
  direction: number;
  ditherSeed?: string;
  ditherClassName?: string;
  asciiVariant?: "corner" | "rail" | "cosmos";
  asciiClassName?: string;
  duration?: number;
  className?: string;
  children: ReactNode;
}) {
  const { enableAnimations, showDitherTextures } = useVisualPrefs();
  return (
    <motion.div
      key={sheetKey}
      initial={enableAnimations ? { opacity: 0, x: direction * 14 } : false}
      animate={{ opacity: 1, x: 0 }}
      transition={
        enableAnimations
          ? { duration, ease: gentleEase }
          : instantTransition
      }
      className={cn(
        "relative overflow-hidden",
        showDitherTextures && "surface-dot-grid",
        className
      )}
    >
      {ditherSeed && (
        <ProfileDitherOverlay
          className={ditherClassName}
          style={{
            maskImage: CORNER_DITHER_TR_MASK,
            WebkitMaskImage: CORNER_DITHER_TR_MASK,
            backgroundPosition: hashProfileDitherOffset(ditherSeed),
          }}
        />
      )}
      {asciiVariant && (
        <AsciiHalftoneAccent variant={asciiVariant} className={asciiClassName} />
      )}
      {children}
    </motion.div>
  );
}

/* ===========================
   4. SPOTLIGHT FOOTER & SELECTOR STRIP
=========================== */

export function SpotlightActionFooter({
  inspectLabel = "Inspect full build",
  onInspect,
  copySummary,
  copied,
  onCopy,
  trailingLabel,
  onTrailingAction,
  className,
}: {
  inspectLabel?: string;
  onInspect: () => void;
  copySummary?: string | null;
  copied?: boolean;
  onCopy?: () => void;
  trailingLabel?: string;
  onTrailingAction?: () => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative z-10 border-t border-white/[0.06] pt-3 flex flex-wrap items-center justify-between gap-2",
        className
      )}
    >
      <button
        type="button"
        onClick={onInspect}
        className="btn-tactile btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)]"
      >
        <span>{inspectLabel}</span>
        <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
      </button>

      {(copySummary || trailingLabel) && (
        <div className="flex items-center gap-1.5">
          {copySummary && onCopy && (
            <button
              type="button"
              onClick={onCopy}
              title="Copy concise build summary to clipboard"
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-medium text-[var(--text-muted)] transition-colors hover:bg-white/[0.05] hover:text-[var(--text-primary)]"
            >
              {copied ? (
                <Check
                  aria-hidden="true"
                  className="h-3.5 w-3.5 text-[var(--tone-success)]"
                />
              ) : (
                <Copy aria-hidden="true" className="h-3.5 w-3.5" />
              )}
              <span>{copied ? "Copied" : "Copy build"}</span>
            </button>
          )}
          {trailingLabel && onTrailingAction && (
            <button
              type="button"
              onClick={onTrailingAction}
              className="btn-press inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-[11.5px] font-medium text-[var(--text-muted)] transition-colors hover:bg-white/[0.05] hover:text-[var(--text-primary)]"
            >
              <span>{trailingLabel}</span>
              <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Interactive selector tile with the shared hollow glowing `layoutId` focus ring.
 * Works for horizontal squad/assistant cards (Arknights, NIKKE, Endfield, Morimens)
 * and vertical compact class slots (FGO 9-slot strip).
 */
export function SpotlightSelectorButton({
  active,
  accentColor,
  layoutId,
  title,
  onClick,
  className,
  children,
}: {
  active: boolean;
  accentColor: string;
  layoutId: string;
  title?: string;
  onClick: () => void;
  className?: string;
  children: ReactNode;
}) {
  const { enableAnimations } = useVisualPrefs();
  return (
    <motion.button
      type="button"
      role="option"
      aria-selected={active}
      whileHover={enableAnimations ? { y: -1.5 } : undefined}
      whileTap={enableAnimations ? { scale: 0.985 } : undefined}
      transition={snappySpring}
      title={title}
      onClick={onClick}
      style={
        active
          ? {
              backgroundColor: `color-mix(in srgb, ${accentColor} 11%, var(--bg-elevated))`,
            }
          : undefined
      }
      className={cn(
        "group relative rounded-xl border transition-[background-color,border-color,color] duration-200",
        active
          ? "z-20 border-transparent text-[var(--text-primary)]"
          : "z-0 border-white/[0.06] bg-[var(--bg-surface)]/80 text-[var(--text-secondary)] hover:border-white/[0.14] hover:bg-[var(--bg-elevated)]",
        className
      )}
    >
      {active && (
        <motion.span
          layoutId={layoutId}
          aria-hidden="true"
          transition={enableAnimations ? pillSpring : instantTransition}
          style={{
            backgroundColor: "transparent",
            boxShadow: `inset 0 0 0 1.5px color-mix(in srgb, ${accentColor} 76%, transparent), 0 0 16px -4px color-mix(in srgb, ${accentColor} 34%, transparent)`,
          }}
          className="pointer-events-none absolute inset-0 z-20 rounded-xl"
        />
      )}
      {children}
    </motion.button>
  );
}

/* ===========================
   5. HAIRLINE SUMMARY KPI STRIP
=========================== */

export interface HairlineSummaryCell {
  key?: string;
  label: string;
  value: string | number;
  sub?: string;
  accent?: string;
  title?: string;
  onClick?: (() => void) | null;
}

export function HairlineSummaryStrip({
  ariaLabel,
  ditherSeed,
  cells,
  gridClassName,
  valueClassName = "text-[17px]",
  dotGrid = false,
  className,
}: {
  ariaLabel: string;
  ditherSeed: string;
  cells: readonly HairlineSummaryCell[];
  gridClassName?: string;
  valueClassName?: string;
  dotGrid?: boolean;
  className?: string;
}) {
  const { showDitherTextures } = useVisualPrefs();
  if (cells.length === 0) return null;

  const defaultGrid =
    cells.length >= 6
      ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-6"
      : cells.length === 5
      ? "grid-cols-2 sm:grid-cols-5"
      : "grid-cols-2 sm:grid-cols-4";

  return (
    <section
      aria-label={ariaLabel}
      className={cn(
        "surface-card relative rounded-2xl overflow-hidden border border-white/[0.06]",
        dotGrid && showDitherTextures && "surface-dot-grid",
        className
      )}
    >
      <ProfileDitherOverlay
        className="right-0 bottom-0 h-16 w-40 max-w-[45%] opacity-[0.18]"
        style={{
          maskImage: CORNER_DITHER_BR_MASK,
          WebkitMaskImage: CORNER_DITHER_BR_MASK,
          backgroundPosition: hashProfileDitherOffset(ditherSeed),
        }}
      />
      <div
        className={cn(
          "relative z-10 grid divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06]",
          gridClassName ?? defaultGrid
        )}
      >
        {cells.map((cell) => {
          const inner = (
            <>
              <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[var(--text-subtle)] truncate">
                <span className="truncate">{cell.label}</span>
                {cell.onClick && (
                  <ArrowUpRight
                    aria-hidden="true"
                    className="h-3 w-3 shrink-0 opacity-60 transition-opacity group-hover:opacity-100"
                  />
                )}
              </div>
              <div
                className={cn(
                  "font-display tabular-nums-ui mt-1 font-semibold leading-tight tracking-[-0.02em] truncate",
                  valueClassName
                )}
                style={{ color: cell.accent ?? "var(--text-primary)" }}
              >
                <DossierMetricValue value={cell.value} />
              </div>
              {cell.sub && (
                <div className="tabular-nums-ui mt-1 text-[10.5px] text-[var(--text-muted)] truncate">
                  {cell.sub}
                </div>
              )}
            </>
          );
          const cellKey = cell.key ?? cell.label;
          return cell.onClick ? (
            <button
              key={cellKey}
              type="button"
              title={cell.title}
              onClick={cell.onClick}
              className="group btn-press relative z-10 px-4 py-3 min-w-0 text-left transition-colors hover:bg-white/[0.03]"
            >
              {inner}
            </button>
          ) : (
            <div
              key={cellKey}
              title={cell.title}
              className="relative z-10 px-4 py-3 min-w-0"
            >
              {inner}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* ===========================
   6. ROSTER PAGINATION, EMPTY FILTER STRIP & PORTRAIT CARD SHELL
=========================== */

export function RosterPaginationBar({
  page,
  pageSize,
  totalCount,
  onPageChange,
  itemSuffix,
  leadingIcon,
}: {
  page: number;
  pageSize: number;
  totalCount: number;
  onPageChange: (nextPage: number) => void;
  itemSuffix?: string;
  leadingIcon?: ReactNode;
}) {
  const pageCount = Math.max(1, Math.ceil(totalCount / pageSize));
  if (pageCount <= 1) return null;
  const safePage = Math.min(Math.max(0, page), pageCount - 1);
  const start = safePage * pageSize + 1;
  const end = Math.min((safePage + 1) * pageSize, totalCount);

  return (
    <div className="flex items-center justify-between pt-1 text-[11.5px] text-[var(--text-muted)]">
      <span className="tabular-nums-ui inline-flex items-center gap-1.5">
        {leadingIcon}
        <span>
          Showing {start}–{end} of {totalCount.toLocaleString()}
          {itemSuffix ? ` ${itemSuffix}` : ""}
        </span>
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={safePage === 0}
          onClick={() => onPageChange(Math.max(0, safePage - 1))}
          className="btn-press inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[11px] transition-colors disabled:opacity-40 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
        >
          <ChevronLeft aria-hidden="true" className="h-3.5 w-3.5" />
          <span>Prev</span>
        </button>
        <span className="tabular-nums-ui px-1.5 text-[11px]">
          {safePage + 1} / {pageCount}
        </span>
        <button
          type="button"
          disabled={safePage >= pageCount - 1}
          onClick={() => onPageChange(Math.min(pageCount - 1, safePage + 1))}
          className="btn-press inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[11px] transition-colors disabled:opacity-40 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
        >
          <span>Next</span>
          <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

export function RosterEmptyFilterStrip({
  message,
  onClear,
  clearLabel = "Clear filters",
  clearIcon,
  className,
}: {
  message: string;
  onClear?: () => void;
  clearLabel?: string;
  clearIcon?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "surface-strip flex items-center justify-between rounded-xl px-4 py-5 text-[12px] text-[var(--text-muted)]",
        className
      )}
    >
      <span>{message}</span>
      {onClear && (
        <button
          type="button"
          onClick={onClear}
          className="btn-press inline-flex items-center gap-1 text-[var(--text-primary)] underline-offset-2 hover:underline"
        >
          {clearIcon}
          <span>{clearLabel}</span>
        </button>
      )}
    </div>
  );
}

export function RosterPortraitCardShell({
  accentCssVar,
  accentBright,
  title,
  onClick,
  aspectClassName = "aspect-[3/3.5]",
  src,
  fallbackSrc,
  alt,
  focalPosition = "50% 12%",
  topLeftBadge,
  topRightBadge,
  portraitBottomOverlay,
  footer,
}: {
  accentCssVar: string;
  accentBright: string;
  title?: string;
  onClick: () => void;
  aspectClassName?: string;
  src?: string | null;
  fallbackSrc?: string | null;
  alt: string;
  focalPosition?: string;
  topLeftBadge?: ReactNode;
  topRightBadge?: ReactNode;
  portraitBottomOverlay?: ReactNode;
  footer: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      style={getInteractiveCardStyle(accentCssVar, false)}
      className="surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl border-white/[0.06] text-left"
    >
      <div
        className={cn(
          "relative w-full overflow-hidden bg-[#131215]",
          aspectClassName
        )}
        style={{
          background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${accentBright} 20%, transparent), #131215 76%)`,
        }}
      >
        <PortraitFrame
          src={src}
          fallbackSrc={fallbackSrc}
          alt={alt}
          variant="bust"
          focalPosition={focalPosition}
          scrim={false}
          accentColor={accentBright}
          hoverScale
          className="relative z-10 h-full w-full !bg-transparent"
        />
        {(topLeftBadge || topRightBadge) && (
          <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex items-center justify-between gap-1">
            {topLeftBadge ?? <span />}
            {topRightBadge ?? <span />}
          </div>
        )}
        {portraitBottomOverlay}
      </div>

      <div className="border-t border-white/[0.06] bg-[var(--bg-recessed)] px-2.5 py-2 space-y-1">
        {footer}
      </div>
    </button>
  );
}

/* ===========================
   7. COLOPHON FOOTER & WARNING BANNER
=========================== */

export function ProfileWarningBanner({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-[var(--tone-warning)]/25 bg-[var(--tone-warning)]/10 px-4 py-2.5 text-[12px] text-[var(--tone-warning)]">
      {children}
    </div>
  );
}

export function ProfileColophonFooter({
  notice,
  right,
}: {
  notice: ReactNode;
  right?: ReactNode;
}) {
  return (
    <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3 text-[11.5px] text-[var(--text-subtle)]">
      <span className="inline-flex items-center gap-2">
        <ShieldAlert aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        <span>{notice}</span>
      </span>
      {right}
    </footer>
  );
}
