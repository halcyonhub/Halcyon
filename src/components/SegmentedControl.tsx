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
  variant?: "subtle" | "primary" | "underline";
  accentColor?: string;
  fullWidth?: boolean;
  size?: "sm" | "md";
  className?: string;
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  variant = "subtle",
  accentColor,
  fullWidth = false,
  size = "sm",
  className,
}: SegmentedControlProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const hasMeasuredRef = useRef(false);
  const [indicator, setIndicator] = useState<{
    left: number;
    width: number;
    animate: boolean;
  }>({ left: 0, width: 0, animate: false });

  const optionsKey = options
    .map((o) => `${o.id}:${o.label}:${o.badge ?? ""}`)
    .join("|");

  useLayoutEffect(() => {
    const update = () => {
      const btn = itemRefs.current[value];
      if (!btn) return;
      const nextLeft = btn.offsetLeft;
      const nextWidth = btn.offsetWidth;
      const shouldAnimate = hasMeasuredRef.current;
      hasMeasuredRef.current = true;
      setIndicator((prev) =>
        prev.left === nextLeft &&
        prev.width === nextWidth &&
        prev.animate === shouldAnimate
          ? prev
          : {
              left: nextLeft,
              width: nextWidth,
              animate: shouldAnimate,
            }
      );
    };

    update();
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [value, optionsKey]);

  const isUnderline = variant === "underline";

  return (
    <div
      ref={containerRef}
      role="tablist"
      className={cn(
        "relative max-w-full items-center overflow-x-auto no-scrollbar select-none",
        isUnderline
          ? "flex w-full gap-1 border-b border-[var(--border-hairline)]"
          : cn(
              "inline-flex rounded-lg p-0.5",
              variant === "primary"
                ? "bg-[var(--bg-sidebar)]"
                : "bg-[var(--bg-sidebar)]/90",
              fullWidth ? "flex w-full" : ""
            ),
        className
      )}
    >
      {/* Gliding active highlight pill or underline */}
      {indicator.width > 0 && (
        <span
          aria-hidden="true"
          style={{
            transform: `translate3d(${indicator.left}px, 0, 0)`,
            width: `${indicator.width}px`,
            backgroundColor: isUnderline
              ? accentColor || "var(--text-primary)"
              : undefined,
            transition: indicator.animate
              ? "transform 220ms var(--ease-drawer), width 220ms var(--ease-drawer)"
              : "none",
          }}
          className={cn(
            "pointer-events-none absolute left-0",
            isUnderline
              ? "bottom-0 h-[2px] rounded-full"
              : cn(
                  "top-0.5 bottom-0.5 rounded-md",
                  variant === "primary"
                    ? "bg-[var(--seg-active-bg)] shadow-[var(--seg-active-shadow)]"
                    : "bg-[var(--bg-hover)] shadow-[inset_0_1px_0_var(--surface-highlight)]"
                )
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
              "btn-press relative z-10 inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap font-medium transition-colors duration-150",
              isUnderline
                ? "px-3 pb-2.5 pt-1 text-[12.5px]"
                : cn(
                    "rounded-md",
                    fullWidth ? "flex-1" : "",
                    size === "md" ? "h-8 px-3 text-[12.5px]" : "px-3 py-1.5 text-[12px]"
                  ),
              active
                ? "text-[var(--text-primary)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            )}
          >
            <span>{opt.label}</span>
            {opt.badge && (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[9.5px] font-medium leading-none",
                  active
                    ? "bg-[var(--tone-warning)]/18 text-[var(--tone-warning)]"
                    : "bg-[var(--tone-warning)]/12 text-[var(--tone-warning)]/85"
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
