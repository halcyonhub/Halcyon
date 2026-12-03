import { cn } from "../lib/utils";

export function LazySectionFallback({
  variant = "card",
  heightClass = "h-44",
  className,
}: {
  variant?: "profile" | "config" | "card";
  heightClass?: string;
  className?: string;
}) {
  if (variant === "profile") {
    return (
      <div className={cn("space-y-4", className)} aria-hidden="true">
        {/* Compact Flagship Profile Hero Wireframe */}
        <div className="surface-card-lifted overflow-hidden rounded-2xl border border-white/[0.07]">
          <div className="flex items-center gap-4 px-5 py-4">
            <div className="skeleton-box h-14 w-14 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-center gap-2.5">
                <div className="skeleton-box h-4.5 w-36 rounded-md" />
                <div className="skeleton-box h-4 w-16 rounded-md" />
              </div>
              <div className="skeleton-box h-3 w-56 max-w-full rounded-md" />
            </div>
            <div className="hidden sm:flex items-center gap-2">
              <div className="skeleton-box h-7 w-20 rounded-lg" />
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 border-t border-white/[0.06] divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06]">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="px-4 py-3 space-y-1.5">
                <div className="skeleton-box h-2.5 w-16 rounded" />
                <div className="skeleton-box h-4 w-12 rounded" />
              </div>
            ))}
          </div>
        </div>

        {/* Inner profile segmented tab bar */}
        <div className="flex items-center border-b border-white/[0.06] pb-3">
          <div className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-sidebar)] p-1 ring-1 ring-white/[0.05]">
            <div className="skeleton-box h-6 w-20 rounded-md" />
            <div className="skeleton-box h-6 w-24 rounded-md" />
            <div className="skeleton-box h-6 w-20 rounded-md" />
          </div>
        </div>

        {/* 3-card compact summary strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={i}
              className="surface-card rounded-2xl border border-white/[0.07] p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="skeleton-box h-3.5 w-24 rounded" />
                <div className="skeleton-box h-3 w-12 rounded" />
              </div>
              <div className="skeleton-box h-5 w-20 rounded" />
              <div className="skeleton-box h-1.5 w-full rounded-full" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (variant === "config") {
    return (
      <div className={cn("space-y-4", className)} aria-hidden="true">
        {/* Compact toolbar bar */}
        <div className="surface-card flex items-center justify-between gap-3 rounded-2xl border border-white/[0.07] px-5 py-3">
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="skeleton-box h-3.5 w-40 rounded" />
            <div className="skeleton-box h-2.5 w-64 max-w-full rounded" />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="skeleton-box h-7 w-16 rounded-lg" />
            <div className="skeleton-box h-7 w-20 rounded-lg" />
          </div>
        </div>

        {/* 2-column hairline card skeleton */}
        <div className="surface-card overflow-hidden rounded-2xl border border-white/[0.07] grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.06]">
          {[0, 1].map((col) => (
            <div key={col} className="divide-y divide-white/[0.06]">
              {[0, 1, 2].map((row) => (
                <div
                  key={row}
                  className="flex items-center justify-between gap-4 px-5 py-4"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="skeleton-box h-3.5 w-36 rounded" />
                    <div className="skeleton-box h-2.5 w-52 max-w-full rounded" />
                  </div>
                  <div className="skeleton-box h-5 w-9 shrink-0 rounded-full" />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={cn(
        "surface-card w-full overflow-hidden rounded-2xl border border-white/[0.07] divide-y divide-white/[0.06]",
        heightClass,
        className
      )}
    >
      <div className="flex items-center justify-between gap-4 px-5 py-3.5">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="skeleton-box h-3.5 w-36 rounded" />
          <div className="skeleton-box h-2.5 w-56 max-w-full rounded" />
        </div>
        <div className="skeleton-box h-7 w-20 shrink-0 rounded-lg" />
      </div>
      <div className="px-5 py-4 space-y-2.5">
        <div className="skeleton-box h-3 w-full max-w-[420px] rounded" />
        <div className="skeleton-box h-3 w-3/4 max-w-[300px] rounded" />
      </div>
    </div>
  );
}
