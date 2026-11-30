import type { CSSProperties, ReactNode } from "react";
import { cn } from "../../lib/utils";

export type WidgetDitherCorner = "tr" | "br" | "bl" | "tl" | "none";

const CORNER_DITHER_CONFIG: Record<
  Exclude<WidgetDitherCorner, "none">,
  { className: string; mask: string }
> = {
  tr: {
    className: "right-0 top-0 h-28 max-h-[75%] w-56 max-w-[75%] opacity-[0.30]",
    mask: "radial-gradient(ellipse 85% 80% at 100% 0%, black 0%, rgba(0, 0, 0, 0.48) 44%, transparent 78%)",
  },
  br: {
    className: "right-0 bottom-0 h-28 max-h-[75%] w-56 max-w-[75%] opacity-[0.30]",
    mask: "radial-gradient(ellipse 82% 80% at 100% 100%, black 0%, rgba(0, 0, 0, 0.48) 44%, transparent 78%)",
  },
  bl: {
    className: "left-0 bottom-0 h-28 max-h-[75%] w-56 max-w-[75%] opacity-[0.30]",
    mask: "radial-gradient(ellipse 82% 80% at 0% 100%, black 0%, rgba(0, 0, 0, 0.48) 44%, transparent 78%)",
  },
  tl: {
    className: "left-0 top-0 h-28 max-h-[75%] w-52 max-w-[72%] opacity-[0.26]",
    mask: "radial-gradient(ellipse 85% 80% at 0% 0%, black 0%, rgba(0, 0, 0, 0.48) 44%, transparent 78%)",
  },
};

const CALM_STATE_DITHER_MASK =
  "radial-gradient(ellipse 88% 84% at 50% 50%, rgba(0, 0, 0, 0.36) 0%, rgba(0, 0, 0, 0.92) 56%, transparent 100%)";

function hashDitherOffset(seed: string): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const x = (h >>> 0) % 240;
  const y = (((h >>> 8) ^ (h >>> 16)) >>> 0) % 240;
  return `${x}px ${y}px`;
}

export interface WidgetSizeProps {
  cols?: number;
  rows?: number;
}

export interface WidgetConfigProps {
  config?: Record<string, unknown>;
}

export interface WidgetFrameProps {
  title: string;
  icon?: ReactNode;
  badge?: ReactNode;
  actions?: ReactNode;
  onTitleClick?: () => void;
  className?: string;
  bodyClassName?: string;
  ditherCorner?: WidgetDitherCorner;
  ditherOffset?: string;
  ditherClassName?: string;
  children: ReactNode;
}

export function WidgetFrame({
  title,
  icon,
  badge,
  actions,
  onTitleClick,
  className,
  bodyClassName,
  ditherCorner = "none",
  ditherOffset,
  ditherClassName,
  children,
}: WidgetFrameProps) {
  const cornerSpec =
    ditherCorner !== "none" ? CORNER_DITHER_CONFIG[ditherCorner] : null;
  const ditherStyle: CSSProperties | undefined = cornerSpec
    ? {
        maskImage: cornerSpec.mask,
        WebkitMaskImage: cornerSpec.mask,
        backgroundPosition: ditherOffset ?? hashDitherOffset(title),
      }
    : undefined;

  return (
    <div
      className={cn(
        "surface-card relative rounded-xl p-4 h-full flex flex-col overflow-hidden",
        className
      )}
    >
      {cornerSpec && (
        <div
          aria-hidden="true"
          className={cn(
            "chrome-dither pointer-events-none absolute",
            cornerSpec.className,
            ditherClassName
          )}
          style={ditherStyle}
        />
      )}

      <div className="relative z-10 mb-2.5 flex shrink-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {icon && (
            <span
              aria-hidden="true"
              className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[var(--text-muted)] [&_svg]:h-3.5 [&_svg]:w-3.5"
            >
              {icon}
            </span>
          )}
          {onTitleClick ? (
            <button
              type="button"
              onClick={onTitleClick}
              className="btn-press truncate text-left text-[13px] font-medium text-[var(--text-primary)] decoration-[var(--border-strong)] underline-offset-2 hover:underline"
            >
              {title}
            </button>
          ) : (
            <h3 className="truncate text-[13px] font-medium text-[var(--text-primary)]">
              {title}
            </h3>
          )}
          {badge && <span className="shrink-0">{badge}</span>}
        </div>
        {actions && (
          <div className="flex shrink-0 items-center gap-1.5">{actions}</div>
        )}
      </div>

      <div
        className={cn("relative z-10 flex min-h-0 flex-1 flex-col", bodyClassName)}
      >
        {children}
      </div>
    </div>
  );
}

export interface WidgetCalmStateProps {
  title: string;
  subtitle?: string;
  motif?: string;
  action?: ReactNode;
  className?: string;
  dither?: boolean;
  ditherOffset?: string;
  ditherClassName?: string;
}

export function WidgetCalmState({
  title,
  subtitle,
  motif = "· ∘ ┄┄┄┄┄ ∘ ·",
  action,
  className,
  dither = true,
  ditherOffset,
  ditherClassName,
}: WidgetCalmStateProps) {
  return (
    <div
      className={cn(
        "relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden rounded-lg px-3 py-2 text-center",
        className
      )}
    >
      {dither && (
        <div
          aria-hidden="true"
          className={cn(
            "chrome-dither pointer-events-none absolute inset-0 opacity-[0.34]",
            ditherClassName
          )}
          style={{
            maskImage: CALM_STATE_DITHER_MASK,
            WebkitMaskImage: CALM_STATE_DITHER_MASK,
            backgroundPosition: ditherOffset ?? hashDitherOffset(title),
          }}
        />
      )}
      <div
        aria-hidden="true"
        className="font-mono-tech relative z-10 select-none text-[10.5px] tracking-[0.16em] text-[var(--text-subtle)]"
      >
        {motif}
      </div>
      <div className="relative z-10 mt-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]">
        {title}
      </div>
      {subtitle && (
        <p className="relative z-10 mt-0.5 max-w-[300px] text-[11.5px] leading-snug text-[var(--text-muted)]">
          {subtitle}
        </p>
      )}
      {action && <div className="relative z-10 mt-2">{action}</div>}
    </div>
  );
}

export function formatEtaShort(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "Now";
  const total = Math.floor(seconds);
  if (total < 60) return "<1m";
  if (total < 3600) {
    return `${Math.floor(total / 60)}m`;
  }
  if (total < 86400) {
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  return h > 0 ? `${d}d ${h}h` : `${d}d`;
}
