import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "../lib/utils";

export interface SegmentedOption<T extends string> {
  id: T;
  label: string;
  badge?: string;
}

interface SegmentedControlProps<T extends string> {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (next: T) => void;
  variant?: "subtle" | "primary";
  fullWidth?: boolean;
  size?: "sm" | "md";
  className?: string;
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  variant = "subtle",
  fullWidth = false,
  size = "sm",
  className,
}: SegmentedControlProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState<{
    left: number;
    width: number;
    ready: boolean;
  }>({ left: 0, width: 0, ready: false });

  useLayoutEffect(() => {
    const update = () => {
      const btn = itemRefs.current[value];
      if (!btn) return;
      setIndicator((prev) => ({
        left: btn.offsetLeft,
        width: btn.offsetWidth,
        ready: prev.ready || true,
      }));
    };

    update();
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [value, options]);

  return (
    <div
      ref={containerRef}
      role="tablist"
      className={cn(
        "relative inline-flex items-center rounded-lg border border-[var(--border-hairline)] p-0.5 select-none",
        variant === "primary" ? "bg-[var(--bg-canvas)]" : "bg-[var(--bg-surface)]",
        fullWidth ? "flex w-full" : "",
        className
      )}
    >
      {/* Gliding active highlight pill */}
      {indicator.width > 0 && (
        <span
          aria-hidden="true"
          style={{
            transform: `translate3d(${indicator.left}px, 0, 0)`,
            width: `${indicator.width}px`,
            transition:
              "transform 230ms var(--ease-drawer), width 230ms var(--ease-drawer)",
          }}
          className={cn(
            "pointer-events-none absolute top-0.5 bottom-0.5 left-0 rounded-md",
            variant === "primary"
              ? "bg-[var(--btn-primary-bg)] shadow-sm"
              : "bg-[var(--bg-hover)] border border-[var(--border-strong)]/60"
          )}
        />
      )}

      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            ref={(node) => {
              itemRefs.current[opt.id] = node;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.id)}
            className={cn(
              "btn-press relative z-10 inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors duration-150",
              fullWidth ? "flex-1" : "",
              size === "md" ? "h-8 px-3 text-[12.5px]" : "px-3 py-1.5 text-[12px]",
              active
                ? variant === "primary"
                  ? "text-[var(--btn-primary-text)]"
                  : "text-[var(--text-primary)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            )}
          >
            <span>{opt.label}</span>
            {opt.badge && (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.04em] leading-none",
                  active && variant === "primary"
                    ? "bg-amber-500/25 text-amber-300"
                    : "border border-amber-500/30 bg-amber-500/10 text-amber-500"
                )}
              >
                {opt.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
