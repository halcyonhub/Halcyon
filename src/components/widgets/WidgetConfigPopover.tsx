import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { Check, RotateCcw, SlidersHorizontal } from "../icons";
import { snappySpring } from "../../lib/motion";
import { GAMES, cn, type GameId } from "../../lib/utils";

export interface WidgetConfigPopoverProps {
  widgetId: string;
  config?: Record<string, unknown>;
  onChange: (nextConfig: Record<string, unknown>) => void;
  triggerClassName?: string;
}

const GAME_WIDGET_TO_GAME_ID: Record<string, GameId> = {
  game_genshin: "GenshinImpact",
  game_hsr: "StarRail",
  game_zzz: "ZenlessZoneZero",
  game_endfield: "Endfield",
  game_arknights: "Arknights",
  game_nikke: "Nikke",
  game_morimens: "Morimens",
  game_wuwa: "WutheringWaves",
  game_silverpalace: "SilverPalace",
  game_fgo: "FateGrandOrder",
};

const CONFIGURABLE_NON_GAME_WIDGETS = new Set<string>([
  "stamina_tracker",
  "endgame_tracker",
  "pity_tracker",
  "redeem_codes",
  "playtime_pulse",
  "daily_radar",
  "live_screen",
]);

function isAutomatedGameWidget(widgetId: string): boolean {
  if (!widgetId.startsWith("game_")) return false;
  const gameId = GAME_WIDGET_TO_GAME_ID[widgetId];
  if (gameId) {
    return !GAMES[gameId].launcherOnly;
  }
  return (
    widgetId !== "game_morimens" &&
    widgetId !== "game_wuwa" &&
    widgetId !== "game_fgo" &&
    widgetId !== "game_silverpalace"
  );
}

export function widgetHasConfig(widgetId: string): boolean {
  return (
    CONFIGURABLE_NON_GAME_WIDGETS.has(widgetId) ||
    isAutomatedGameWidget(widgetId)
  );
}

export const WIDGET_HAS_CONFIG = widgetHasConfig;

interface ChoiceOption<T extends string | number> {
  value: T;
  label: string;
  hint?: string;
}

function ChoiceGroup<T extends string | number>({
  label,
  value,
  options,
  onSelect,
  layout = "stack",
}: {
  label: string;
  value: T;
  options: readonly ChoiceOption<T>[];
  onSelect: (next: T) => void;
  layout?: "stack" | "pills";
}) {
  return (
    <div className="space-y-1.5">
      <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
        {label}
      </div>

      {layout === "pills" ? (
        <div className="grid grid-cols-3 gap-1 rounded-lg border border-white/[0.05] bg-[var(--bg-canvas)]/75 p-0.5">
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <motion.button
                key={String(opt.value)}
                type="button"
                aria-pressed={active}
                whileTap={{ scale: 0.97 }}
                onClick={() => onSelect(opt.value)}
                className={cn(
                  "rounded-md px-2 py-1.5 text-center text-[11.5px] font-medium transition-colors duration-150",
                  active
                    ? "bg-[var(--seg-active-bg)] text-[var(--text-primary)] shadow-[var(--seg-active-shadow)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                )}
              >
                {opt.label}
              </motion.button>
            );
          })}
        </div>
      ) : (
        <div className="space-y-1">
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <motion.button
                key={String(opt.value)}
                type="button"
                aria-pressed={active}
                whileTap={{ scale: 0.985 }}
                onClick={() => onSelect(opt.value)}
                className={cn(
                  "flex w-full items-center justify-between gap-2.5 rounded-lg border px-2.5 py-1.5 text-left text-[12px] transition-colors duration-150",
                  active
                    ? "border-white/[0.09] bg-[var(--seg-active-bg)] text-[var(--text-primary)] shadow-[var(--seg-active-shadow)]"
                    : "border-transparent bg-[var(--bg-canvas)]/45 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/80 hover:text-[var(--text-primary)]"
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className={cn(
                      "h-1.5 w-1.5 shrink-0 rounded-full transition-colors duration-150",
                      active
                        ? "bg-[var(--text-primary)]"
                        : "bg-[var(--border-strong)]"
                    )}
                  />
                  <span className="min-w-0 truncate font-medium">{opt.label}</span>
                </span>
                {active && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-[var(--text-primary)]" />
                )}
              </motion.button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ToggleField({
  label,
  hint,
  checked,
  onToggle,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onToggle: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 pt-0.5">
      <div className="min-w-0">
        <div className="text-[12px] font-medium text-[var(--text-primary)]">
          {label}
        </div>
        {hint && (
          <div className="mt-0.5 text-[10.5px] leading-snug text-[var(--text-subtle)]">
            {hint}
          </div>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onToggle(!checked)}
        className={cn(
          "btn-press group/sw relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150",
          checked
            ? "border-[var(--switch-on-bg)] bg-[var(--switch-on-bg)] hover:brightness-105"
            : "border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:border-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
        )}
      >
        <span
          className={cn(
            "switch-thumb inline-block h-3.5 w-3.5 rounded-full group-hover/sw:scale-105",
            checked
              ? "translate-x-[18px] bg-[var(--switch-thumb-on)]"
              : "translate-x-[2px] bg-[var(--text-subtle)] group-hover/sw:bg-[var(--text-secondary)]"
          )}
        />
      </button>
    </div>
  );
}

function getWidgetDefaults(widgetId: string): Record<string, unknown> {
  if (isAutomatedGameWidget(widgetId)) {
    return { quickAction: "run" };
  }
  switch (widgetId) {
    case "stamina_tracker":
      return { sort: "soonest", showExtras: true };
    case "endgame_tracker":
      return { filter: "all" };
    case "pity_tracker":
      return { defaultBanner: "character" };
    case "redeem_codes":
      return { hideClaimed: false };
    case "playtime_pulse":
      return { range: "week" };
    case "daily_radar":
      return { filter: "pending" };
    case "live_screen":
      return { autoRefreshSec: 0 };
    default:
      return {};
  }
}

export function WidgetConfigPopover({
  widgetId,
  config,
  onChange,
  triggerClassName,
}: WidgetConfigPopoverProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{
    left: number;
    top?: number;
    bottom?: number;
    openUp: boolean;
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const configurable = widgetHasConfig(widgetId);
  const popoverWidth = 252;

  const computePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const measuredHeight = popoverRef.current?.offsetHeight ?? 190;
    const margin = 8;
    const gap = 6;

    const left = Math.max(
      margin,
      Math.min(rect.right - popoverWidth, window.innerWidth - popoverWidth - margin)
    );

    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openUp =
      spaceBelow < measuredHeight + gap + margin &&
      spaceAbove > spaceBelow;

    setPos(
      openUp
        ? {
            left,
            bottom: window.innerHeight - rect.top + gap,
            openUp: true,
          }
        : {
            left,
            top: rect.bottom + gap,
            openUp: false,
          }
    );
  };

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    computePosition();
  }, [open, widgetId]);

  useEffect(() => {
    if (!open) return;

    const rafId = window.requestAnimationFrame(() => computePosition());

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        (!popoverRef.current || !popoverRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const onScrollOrResize = (e: Event) => {
      if (
        popoverRef.current &&
        e.target instanceof Node &&
        popoverRef.current.contains(e.target)
      ) {
        return;
      }
      computePosition();
    };

    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, true);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("scroll", onScrollOrResize, true);
    };
  }, [open]);

  if (!configurable) return null;

  const current = config ?? {};
  const defaults = getWidgetDefaults(widgetId);

  const patchConfig = (patch: Record<string, unknown>) => {
    onChange({ ...current, ...patch });
  };

  const hasCustomValues = Object.entries(defaults).some(([k, defVal]) => {
    const val = current[k];
    if (val === undefined) return false;
    return val !== defVal;
  });

  const renderFields = () => {
    if (isAutomatedGameWidget(widgetId)) {
      const quickAction =
        current.quickAction === "launch" ? "launch" : "run";
      return (
        <ChoiceGroup
          label="Quick button"
          value={quickAction}
          onSelect={(val) => patchConfig({ quickAction: val })}
          options={[
            { value: "run", label: "Run dailies" },
            { value: "launch", label: "Launch game" },
          ]}
        />
      );
    }

    switch (widgetId) {
      case "stamina_tracker": {
        const sort = current.sort === "game" ? "game" : "soonest";
        const showExtras =
          typeof current.showExtras === "boolean" ? current.showExtras : true;
        return (
          <>
            <ChoiceGroup
              label="Sort"
              value={sort}
              onSelect={(val) => patchConfig({ sort: val })}
              options={[
                { value: "soonest", label: "Soonest to cap" },
                { value: "game", label: "Game order" },
              ]}
            />
            <div className="border-t border-[var(--border-hairline)] pt-2.5">
              <ToggleField
                label="Show extra cues"
                hint="Expeditions, commissions, and teapot notes"
                checked={showExtras}
                onToggle={(next) => patchConfig({ showExtras: next })}
              />
            </div>
          </>
        );
      }

      case "endgame_tracker": {
        const filter = current.filter === "pending" ? "pending" : "all";
        return (
          <ChoiceGroup
            label="Filter"
            value={filter}
            onSelect={(val) => patchConfig({ filter: val })}
            options={[
              { value: "all", label: "All modes" },
              { value: "pending", label: "Uncleared only" },
            ]}
          />
        );
      }

      case "pity_tracker": {
        const defaultBanner =
          current.defaultBanner === "weapon" ||
          current.defaultBanner === "standard"
            ? current.defaultBanner
            : "character";
        return (
          <ChoiceGroup
            label="Default banner"
            layout="pills"
            value={defaultBanner}
            onSelect={(val) => patchConfig({ defaultBanner: val })}
            options={[
              { value: "character", label: "Character" },
              { value: "weapon", label: "Weapon" },
              { value: "standard", label: "Standard" },
            ]}
          />
        );
      }

      case "redeem_codes": {
        const hideClaimed =
          typeof current.hideClaimed === "boolean"
            ? current.hideClaimed
            : false;
        return (
          <ToggleField
            label="Hide claimed codes"
            hint="Only keep codes you have not redeemed yet"
            checked={hideClaimed}
            onToggle={(next) => patchConfig({ hideClaimed: next })}
          />
        );
      }

      case "playtime_pulse": {
        const range =
          current.range === "today" || current.range === "total"
            ? current.range
            : "week";
        return (
          <ChoiceGroup
            label="Default range"
            layout="pills"
            value={range}
            onSelect={(val) => patchConfig({ range: val })}
            options={[
              { value: "today", label: "Today" },
              { value: "week", label: "Week" },
              { value: "total", label: "Total" },
            ]}
          />
        );
      }

      case "daily_radar": {
        const filter = current.filter === "all" ? "all" : "pending";
        return (
          <ChoiceGroup
            label="Filter"
            value={filter}
            onSelect={(val) => patchConfig({ filter: val })}
            options={[
              { value: "pending", label: "Actionable only" },
              { value: "all", label: "Show all" },
            ]}
          />
        );
      }

      case "live_screen": {
        const rawSec = Number(current.autoRefreshSec ?? 0);
        const autoRefreshSec: 0 | 10 | 30 =
          rawSec === 10 ? 10 : rawSec === 30 ? 30 : 0;
        return (
          <ChoiceGroup
            label="Auto-refresh"
            value={autoRefreshSec}
            onSelect={(val) => patchConfig({ autoRefreshSec: val })}
            options={[
              { value: 0, label: "Manual" },
              { value: 10, label: "Every 10s" },
              { value: 30, label: "Every 30s" },
            ]}
          />
        );
      }

      default:
        return null;
    }
  };

  return (
    <>
      <motion.button
        ref={triggerRef}
        type="button"
        aria-label="Widget options"
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Widget options"
        whileTap={{ scale: 0.94 }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className={cn(
          "inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors duration-150",
          open
            ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
            : "text-[var(--text-subtle)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
          triggerClassName
        )}
      >
        <SlidersHorizontal className="h-3.5 w-3.5" />
      </motion.button>

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && pos && (
              <motion.div
                ref={popoverRef}
                role="dialog"
                aria-label="Widget options"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                initial={{
                  opacity: 0,
                  scale: 0.96,
                  y: pos.openUp ? 4 : -4,
                }}
                animate={{
                  opacity: 1,
                  scale: 1,
                  y: 0,
                }}
                exit={{
                  opacity: 0,
                  scale: 0.96,
                  y: pos.openUp ? 3 : -3,
                  transition: { duration: 0.12, ease: "easeOut" },
                }}
                transition={snappySpring}
                style={{
                  position: "fixed",
                  left: `${pos.left}px`,
                  width: `${popoverWidth}px`,
                  ...(pos.openUp
                    ? { bottom: `${pos.bottom}px` }
                    : { top: `${pos.top}px` }),
                  transformOrigin: pos.openUp ? "bottom right" : "top right",
                }}
                className="z-[85] overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] shadow-[inset_0_1px_0_var(--surface-highlight),var(--shadow-popover)]"
              >
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3.5 py-2.5">
                  <span className="text-[12px] font-medium tracking-[-0.01em] text-[var(--text-primary)]">
                    Widget options
                  </span>
                  {hasCustomValues && (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      onClick={() => patchConfig(defaults)}
                      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] text-[var(--text-muted)] transition-colors duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    >
                      <RotateCcw className="h-2.5 w-2.5" />
                      <span>Reset</span>
                    </motion.button>
                  )}
                </div>

                <div className="space-y-3 p-3.5">{renderFields()}</div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
