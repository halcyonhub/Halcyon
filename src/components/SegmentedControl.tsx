import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { instantTransition, pillSpring } from "../lib/motion";
import { cn } from "../lib/utils";
import { useVisualPrefs } from "../lib/preferences";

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
  const isUnderline = variant === "underline";
  const reducedMotion = useReducedMotion();
  const { enableAnimations } = useVisualPrefs();
  const disableMotion = Boolean(reducedMotion || !enableAnimations);

  const listRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const hasMountedRef = useRef(false);
  const [indicator, setIndicator] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);

  const measure = useCallback(() => {
    const btn = btnRefs.current[value];
    if (!btn) return;
    const next = {
      left: btn.offsetLeft,
      top: btn.offsetTop,
      width: btn.offsetWidth,
      height: btn.offsetHeight,
    };
    setIndicator((prev) =>
      prev &&
      prev.left === next.left &&
      prev.top === next.top &&
      prev.width === next.width &&
      prev.height === next.height
        ? prev
        : next
    );
  }, [value]);

  useLayoutEffect(() => {
    measure();
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
    }
  }, [measure, options, variant, size, fullWidth]);

  useEffect(() => {
    const el = listRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);

  return (
    <div
      ref={listRef}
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
      {/* Container-relative sliding pill/underline: immune to scrollTop jumps across tabs */}
      {indicator && (
        <motion.span
          aria-hidden="true"
          initial={false}
          animate={
            isUnderline
              ? { x: indicator.left, width: indicator.width }
              : {
                  x: indicator.left,
                  y: indicator.top,
                  width: indicator.width,
                  height: indicator.height,
                }
          }
          transition={
            disableMotion || !hasMountedRef.current
              ? instantTransition
              : pillSpring
          }
          style={
            isUnderline
              ? { backgroundColor: accentColor || "var(--text-primary)" }
              : undefined
          }
          className={cn(
            "pointer-events-none absolute z-0 left-0",
            isUnderline
              ? "bottom-0 h-[2px] rounded-full"
              : cn(
                  "top-0 rounded-md",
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
              btnRefs.current[opt.id] = node;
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
                    size === "md"
                      ? "h-8 px-3 text-[12.5px]"
                      : "px-3 py-1.5 text-[12px]"
                  ),
              active
                ? "text-[var(--text-primary)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            )}
          >
            <span className="relative z-10">{opt.label}</span>
            {opt.badge && (
              <span
                className={cn(
                  "relative z-10 rounded-full px-1.5 py-0.5 text-[9.5px] font-medium leading-none",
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
