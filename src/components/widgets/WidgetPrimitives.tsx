import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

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
  children,
}: WidgetFrameProps) {
  return (
    <div
      className={cn(
        "surface-card rounded-xl p-4 h-full flex flex-col overflow-hidden",
        className
      )}
    >
      <div className="mb-2.5 flex shrink-0 items-center justify-between gap-2">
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

      <div className={cn("flex min-h-0 flex-1 flex-col", bodyClassName)}>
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
}

export function WidgetCalmState({
  title,
  subtitle,
  motif = "· ∘ ┄┄┄┄┄ ∘ ·",
  action,
  className,
}: WidgetCalmStateProps) {
  return (
    <div
      className={cn(
        "flex min-h-0 flex-1 flex-col items-center justify-center px-3 py-2 text-center",
        className
      )}
    >
      <div
        aria-hidden="true"
        className="font-mono-tech select-none text-[10.5px] tracking-[0.16em] text-[var(--text-subtle)]"
      >
        {motif}
      </div>
      <div className="mt-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]">
        {title}
      </div>
      {subtitle && (
        <p className="mt-0.5 max-w-[300px] text-[11.5px] leading-snug text-[var(--text-muted)]">
          {subtitle}
        </p>
      )}
      {action && <div className="mt-2">{action}</div>}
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
