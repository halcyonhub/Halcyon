import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { Popover } from "@base-ui/react/popover";
import { useVirtualizer } from "@tanstack/react-virtual";
import { AnimatePresence, motion } from "motion/react";
import useMeasure from "react-use-measure";
import { Check, ChevronDown, Search, X } from "./icons";
import { SegmentedControl } from "./SegmentedControl";
import { gentleEase, instantTransition, snappySpring } from "../lib/motion";
import { useVisualPrefs } from "../lib/preferences";
import { cn } from "../lib/utils";

const VIRTUALIZE_SELECT_THRESHOLD = 80;
const VIRTUALIZE_DOMAIN_ROWS_THRESHOLD = 40;

export interface SelectOption {
  value: string;
  label: string;
  sublabel?: string;
  group?: string;
}

interface HalcyonSelectProps {
  value: string;
  options: SelectOption[];
  placeholder?: string;
  searchable?: boolean;
  onChange: (val: string) => void;
  className?: string;
}

type SelectListRow =
  | { kind: "group"; label: string; key: string }
  | { kind: "option"; option: SelectOption; optionIndex: number; key: string };

function SelectOptionButton({
  opt,
  isSelected,
  isHighlighted,
  onHover,
  onSelect,
}: {
  opt: SelectOption;
  isSelected: boolean;
  isHighlighted: boolean;
  onHover: () => void;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={isSelected}
      data-highlighted={isHighlighted ? "" : undefined}
      onMouseEnter={onHover}
      onClick={onSelect}
      className={cn(
        "btn-press flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors duration-120",
        isSelected
          ? "bg-white/[0.08] text-[var(--text-primary)]"
          : isHighlighted
          ? "bg-white/[0.05] text-[var(--text-primary)]"
          : "text-[var(--text-secondary)] hover:bg-white/[0.04] hover:text-[var(--text-primary)]"
      )}
    >
      <div className="min-w-0">
        <div className="text-[12px] font-medium truncate">{opt.label}</div>
        {opt.sublabel && (
          <div className="text-[10.5px] text-[var(--text-subtle)] truncate">
            {opt.sublabel}
          </div>
        )}
      </div>
      {isSelected && (
        <Check className="h-3.5 w-3.5 shrink-0 text-[var(--text-primary)]" />
      )}
    </button>
  );
}

function VirtualizedSelectRows({
  rows,
  scrollElement,
  value,
  activeIndex,
  scrollTargetRow,
  onHoverOption,
  onSelectOption,
}: {
  rows: SelectListRow[];
  scrollElement: HTMLDivElement | null;
  value: string;
  activeIndex: number;
  scrollTargetRow: number | null;
  onHoverOption: (optionIndex: number) => void;
  onSelectOption: (opt: SelectOption) => void;
}) {
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollElement,
    estimateSize: (index) => {
      const row = rows[index];
      if (!row) return 34;
      if (row.kind === "group") return 24;
      return row.option.sublabel ? 46 : 34;
    },
    overscan: 10,
    measureElement: (el) => el.getBoundingClientRect().height,
  });

  useEffect(() => {
    if (scrollElement) {
      virtualizer.measure();
    }
  }, [scrollElement, rows.length, virtualizer]);

  useEffect(() => {
    if (scrollTargetRow === null || !scrollElement) return;
    const raf = window.requestAnimationFrame(() => {
      virtualizer.scrollToIndex(scrollTargetRow, { align: "auto" });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [scrollTargetRow, scrollElement, virtualizer]);

  const virtualItems = virtualizer.getVirtualItems();

  return (
    <div
      style={{
        height: `${virtualizer.getTotalSize()}px`,
        width: "100%",
        position: "relative",
      }}
    >
      {virtualItems.map((virtualRow) => {
        const row = rows[virtualRow.index];
        if (!row) return null;

        if (row.kind === "group") {
          return (
            <div
              key={row.key}
              data-index={virtualRow.index}
              ref={virtualizer.measureElement}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                transform: `translateY(${virtualRow.start}px)`,
              }}
              className="px-2.5 pt-2 pb-1 text-[10px] font-medium uppercase tracking-[0.04em] text-[var(--text-subtle)] select-none"
            >
              {row.label}
            </div>
          );
        }

        const opt = row.option;
        return (
          <div
            key={row.key}
            data-index={virtualRow.index}
            ref={virtualizer.measureElement}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              transform: `translateY(${virtualRow.start}px)`,
            }}
          >
            <SelectOptionButton
              opt={opt}
              isSelected={opt.value === value}
              isHighlighted={row.optionIndex === activeIndex}
              onHover={() => onHoverOption(row.optionIndex)}
              onSelect={() => onSelectOption(opt)}
            />
          </div>
        );
      })}
    </div>
  );
}

export function HalcyonSelect({
  value,
  options,
  placeholder = "Select...",
  searchable,
  onChange,
  className,
}: HalcyonSelectProps) {
  const { enableAnimations } = useVisualPrefs();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [scrollTargetRow, setScrollTargetRow] = useState<number | null>(null);
  const [triggerMeasureRef, triggerBounds] = useMeasure();
  const searchRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [listScrollEl, setListScrollEl] = useState<HTMLDivElement | null>(null);
  const typeaheadRef = useRef<{ buffer: string; timer: number | null }>({
    buffer: "",
    timer: null,
  });

  const showSearch = searchable ?? options.length > 6;

  const selected = useMemo(
    () => options.find((o) => o.value === value),
    [options, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) =>
      `${o.label} ${o.sublabel ?? ""} ${o.group ?? ""} ${o.value}`
        .toLowerCase()
        .includes(q)
    );
  }, [options, query]);

  const rows = useMemo<SelectListRow[]>(() => {
    const hasGroups = filtered.some((o) => Boolean(o.group));
    if (!hasGroups) {
      return filtered.map((option, optionIndex) => ({
        kind: "option",
        option,
        optionIndex,
        key: `opt-${option.value}`,
      }));
    }
    const out: SelectListRow[] = [];
    let lastGroup: string | undefined = undefined;
    filtered.forEach((option, optionIndex) => {
      const g = option.group ?? "";
      if (g && g !== lastGroup) {
        lastGroup = g;
        out.push({ kind: "group", label: g, key: `grp-${g}-${optionIndex}` });
      }
      out.push({
        kind: "option",
        option,
        optionIndex,
        key: `opt-${option.value}`,
      });
    });
    return out;
  }, [filtered]);

  const optionIndexToRowIndex = useMemo(() => {
    const map = new Map<number, number>();
    rows.forEach((row, rIdx) => {
      if (row.kind === "option") {
        map.set(row.optionIndex, rIdx);
      }
    });
    return map;
  }, [rows]);

  const shouldVirtualize = rows.length > VIRTUALIZE_SELECT_THRESHOLD;

  const setListNode = useCallback(
    (node: HTMLDivElement | null) => {
      listRef.current = node;
      if (shouldVirtualize) {
        setListScrollEl((prev) => (prev === node ? prev : node));
      }
    },
    [shouldVirtualize]
  );

  const scrollOptionIntoView = useCallback(
    (optionIdx: number) => {
      const rowIdx = optionIndexToRowIndex.get(optionIdx);
      if (rowIdx === undefined) return;
      if (shouldVirtualize) {
        setScrollTargetRow(rowIdx);
      } else {
        const container = listRef.current;
        if (!container || container.scrollHeight <= container.clientHeight) {
          return;
        }
        const target = container.querySelector<HTMLElement>(
          `[data-option-index="${optionIdx}"]`
        );
        if (!target) return;
        const top = target.offsetTop;
        const bottom = top + target.offsetHeight;
        if (top < container.scrollTop) {
          container.scrollTop = Math.max(0, top - 4);
        } else if (bottom > container.scrollTop + container.clientHeight) {
          container.scrollTop = bottom - container.clientHeight + 4;
        }
      }
    },
    [optionIndexToRowIndex, shouldVirtualize]
  );

  useEffect(() => {
    if (!open) {
      setQuery("");
      setScrollTargetRow(null);
      return;
    }
    const selectedIdx = filtered.findIndex((o) => o.value === value);
    const initialIdx = selectedIdx >= 0 ? selectedIdx : 0;
    setActiveIndex(initialIdx);
    if (filtered.length > 0) {
      const raf = window.requestAnimationFrame(() => {
        scrollOptionIntoView(initialIdx);
      });
      return () => window.cancelAnimationFrame(raf);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setActiveIndex((prev) => {
      if (filtered.length === 0) return 0;
      return Math.min(prev, filtered.length - 1);
    });
  }, [filtered.length, open]);

  useEffect(() => {
    return () => {
      if (typeaheadRef.current.timer !== null) {
        window.clearTimeout(typeaheadRef.current.timer);
      }
    };
  }, []);

  const selectOption = useCallback(
    (opt: SelectOption) => {
      onChange(opt.value);
      setOpen(false);
    },
    [onChange]
  );

  const moveHighlight = useCallback(
    (nextIdx: number) => {
      if (filtered.length === 0) return;
      const clamped =
        ((nextIdx % filtered.length) + filtered.length) % filtered.length;
      setActiveIndex(clamped);
      scrollOptionIntoView(clamped);
    },
    [filtered.length, scrollOptionIntoView]
  );

  const handlePopupKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLElement>) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        moveHighlight(activeIndex + 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        moveHighlight(activeIndex - 1);
      } else if (e.key === "Home" && !showSearch) {
        e.preventDefault();
        moveHighlight(0);
      } else if (e.key === "End" && !showSearch) {
        e.preventDefault();
        moveHighlight(filtered.length - 1);
      } else if (e.key === "Enter") {
        const target = filtered[activeIndex];
        if (target) {
          e.preventDefault();
          selectOption(target);
        }
      } else if (
        !showSearch &&
        e.key.length === 1 &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        const ta = typeaheadRef.current;
        if (ta.timer !== null) window.clearTimeout(ta.timer);
        ta.buffer = (ta.buffer + e.key).toLowerCase();
        ta.timer = window.setTimeout(() => {
          ta.buffer = "";
          ta.timer = null;
        }, 500);
        const matchIdx = filtered.findIndex((o) =>
          o.label.toLowerCase().startsWith(ta.buffer)
        );
        if (matchIdx >= 0) {
          e.preventDefault();
          moveHighlight(matchIdx);
        }
      }
    },
    [activeIndex, filtered, moveHighlight, selectOption, showSearch]
  );

  const hasSublabels = useMemo(
    () => options.some((o) => Boolean(o.sublabel)),
    [options]
  );
  const menuWidth = Math.max(
    triggerBounds.width || 0,
    hasSublabels || showSearch ? 248 : 200
  );

  return (
    <div
      ref={triggerMeasureRef}
      className={cn("relative w-full sm:w-[268px]", className)}
    >
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger
          aria-haspopup="listbox"
          aria-expanded={open}
          onKeyDown={(e) => {
            if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              e.preventDefault();
              setOpen(true);
            }
          }}
          className={cn(
            "btn-press flex h-8 w-full items-center justify-between gap-2 rounded-lg border bg-[var(--bg-canvas)] px-2.5 text-left text-[12px] transition-colors duration-150 outline-none focus-visible:border-[var(--border-strong)]",
            open
              ? "border-[var(--border-strong)] text-[var(--text-primary)]"
              : "border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]/60"
          )}
        >
          <span className="truncate">
            {selected ? selected.label : value || placeholder}
          </span>
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]",
              enableAnimations &&
                "transition-transform duration-200 ease-[var(--ease-out)]",
              open ? "rotate-180 text-[var(--text-secondary)]" : ""
            )}
          />
        </Popover.Trigger>

        <Popover.Portal>
          <Popover.Positioner
            side="bottom"
            align="end"
            sideOffset={6}
            collisionPadding={8}
            collisionAvoidance={{ side: "flip", align: "shift" }}
            className="z-[80]"
          >
            <Popover.Popup
              initialFocus={showSearch ? searchRef : listRef}
              onKeyDown={handlePopupKeyDown}
              style={{ width: `${menuWidth}px` }}
              className={cn(
                "surface-card overflow-hidden rounded-xl border border-white/[0.07] shadow-[var(--shadow-popover)] outline-none",
                enableAnimations && "halcyon-dropdown-popup"
              )}
            >
              {showSearch && (
                <div className="flex items-center gap-2 border-b border-white/[0.07] px-2.5 py-2">
                  <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
                  <input
                    ref={searchRef}
                    type="text"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setActiveIndex(0);
                    }}
                    placeholder="Search options..."
                    className="w-full bg-transparent text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none"
                  />
                  {query && (
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => {
                        setQuery("");
                        setActiveIndex(0);
                        searchRef.current?.focus();
                      }}
                      aria-label="Clear search"
                      className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--text-subtle)] hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  )}
                </div>
              )}

              <div
                ref={setListNode}
                role="listbox"
                tabIndex={showSearch ? -1 : 0}
                className="max-h-[260px] overflow-y-auto p-1.5 outline-none"
              >
                {filtered.length === 0 ? (
                  <div className="px-3 py-5 text-center text-[12px] text-[var(--text-subtle)]">
                    No matching options
                  </div>
                ) : shouldVirtualize ? (
                  <VirtualizedSelectRows
                    rows={rows}
                    scrollElement={listScrollEl}
                    value={value}
                    activeIndex={activeIndex}
                    scrollTargetRow={scrollTargetRow}
                    onHoverOption={setActiveIndex}
                    onSelectOption={selectOption}
                  />
                ) : (
                  <div className="space-y-0.5">
                    {rows.map((row) => {
                      if (row.kind === "group") {
                        return (
                          <div
                            key={row.key}
                            className="px-2.5 pt-2 pb-1 text-[10px] font-medium uppercase tracking-[0.04em] text-[var(--text-subtle)] select-none"
                          >
                            {row.label}
                          </div>
                        );
                      }
                      return (
                        <div
                          key={row.key}
                          data-option-index={row.optionIndex}
                        >
                          <SelectOptionButton
                            opt={row.option}
                            isSelected={row.option.value === value}
                            isHighlighted={row.optionIndex === activeIndex}
                            onHover={() => setActiveIndex(row.optionIndex)}
                            onSelect={() => selectOption(row.option)}
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}

/* ===========================
   SEARCHABLE DOMAIN / STAGE PICKER MODAL
=========================== */

export interface DomainOption {
  value: string;
  label: string;
  drops: string;
  category: string;
}

interface DomainPickerFieldProps {
  value: string;
  accent: string;
  title: string;
  options: DomainOption[];
  categories?: string[];
  onChange: (value: string) => void;
  className?: string;
}

function DomainOptionTile({
  opt,
  accent,
  isSelected,
  isHighlighted,
  onHover,
  onSelect,
}: {
  opt: DomainOption;
  accent: string;
  isSelected: boolean;
  isHighlighted: boolean;
  onHover: () => void;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onMouseEnter={onHover}
      onClick={onSelect}
      style={isSelected ? { backgroundColor: `${accent}1a` } : undefined}
      className={cn(
        "btn-press group flex items-start justify-between gap-2 rounded-lg px-3 py-2 text-left transition-colors duration-140",
        isSelected
          ? "text-[var(--text-primary)]"
          : isHighlighted
          ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
          : "hover:bg-[var(--bg-hover)]"
      )}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
            {opt.label}
          </span>
          <span className="shrink-0 text-[10px] text-[var(--text-subtle)]">
            {opt.category}
          </span>
        </div>
        <div className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)] line-clamp-1">
          {opt.drops}
        </div>
      </div>
      {isSelected && (
        <Check
          className="mt-0.5 h-3.5 w-3.5 shrink-0"
          style={{ color: accent }}
        />
      )}
    </button>
  );
}

function VirtualizedDomainRows({
  rowChunks,
  columns,
  scrollElement,
  value,
  accent,
  activeIndex,
  scrollTargetRow,
  onHoverIndex,
  onSelectValue,
}: {
  rowChunks: DomainOption[][];
  columns: number;
  scrollElement: HTMLDivElement | null;
  value: string;
  accent: string;
  activeIndex: number;
  scrollTargetRow: number | null;
  onHoverIndex: (idx: number) => void;
  onSelectValue: (val: string) => void;
}) {
  const rowVirtualizer = useVirtualizer({
    count: rowChunks.length,
    getScrollElement: () => scrollElement,
    estimateSize: () => 56,
    overscan: 8,
    measureElement: (el) => el.getBoundingClientRect().height,
  });

  useEffect(() => {
    if (scrollElement) {
      rowVirtualizer.measure();
    }
  }, [scrollElement, rowChunks.length, columns, rowVirtualizer]);

  useEffect(() => {
    if (scrollTargetRow === null || !scrollElement) return;
    const raf = window.requestAnimationFrame(() => {
      rowVirtualizer.scrollToIndex(scrollTargetRow, { align: "auto" });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [scrollTargetRow, scrollElement, rowVirtualizer]);

  const virtualRows = rowVirtualizer.getVirtualItems();

  return (
    <div
      style={{
        height: `${rowVirtualizer.getTotalSize()}px`,
        width: "100%",
        position: "relative",
      }}
    >
      {virtualRows.map((virtualRow) => {
        const rowOpts = rowChunks[virtualRow.index];
        if (!rowOpts) return null;
        const rowStartIdx = virtualRow.index * columns;

        return (
          <div
            key={virtualRow.key}
            data-index={virtualRow.index}
            ref={rowVirtualizer.measureElement}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              transform: `translateY(${virtualRow.start}px)`,
            }}
            className={cn(
              "grid gap-1 pb-1",
              columns === 2 ? "grid-cols-2" : "grid-cols-1"
            )}
          >
            {rowOpts.map((opt, colIdx) => {
              const flatIdx = rowStartIdx + colIdx;
              return (
                <DomainOptionTile
                  key={opt.value}
                  opt={opt}
                  accent={accent}
                  isSelected={opt.value === value}
                  isHighlighted={flatIdx === activeIndex}
                  onHover={() => onHoverIndex(flatIdx)}
                  onSelect={() => onSelectValue(opt.value)}
                />
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

export function DomainPickerField({
  value,
  accent,
  title,
  options,
  categories,
  onChange,
  className,
}: DomainPickerFieldProps) {
  const { enableAnimations } = useVisualPrefs();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeCat, setActiveCat] = useState<string>("All");
  const [activeIndex, setActiveIndex] = useState(0);
  const [scrollTargetRow, setScrollTargetRow] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const [gridMeasureRef, gridBounds] = useMeasure();

  const selected = useMemo(
    () => options.find((o) => o.value === value),
    [options, value]
  );

  const allCategories = useMemo(() => {
    if (categories && categories.length > 0) return ["All", ...categories];
    const uniq = Array.from(new Set(options.map((o) => o.category)));
    return uniq.length > 1 ? ["All", ...uniq] : [];
  }, [categories, options]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return options.filter((o) => {
      if (activeCat !== "All" && o.category !== activeCat) return false;
      if (!q) return true;
      return `${o.label} ${o.drops} ${o.category} ${o.value}`
        .toLowerCase()
        .includes(q);
    });
  }, [options, query, activeCat]);

  const columns = gridBounds.width > 0 && gridBounds.width < 460 ? 1 : 2;

  const rowChunks = useMemo(() => {
    const chunks: DomainOption[][] = [];
    for (let i = 0; i < filtered.length; i += columns) {
      chunks.push(filtered.slice(i, i + columns));
    }
    return chunks;
  }, [filtered, columns]);

  const shouldVirtualize = rowChunks.length > VIRTUALIZE_DOMAIN_ROWS_THRESHOLD;

  useEffect(() => {
    if (!open) {
      setQuery("");
      setActiveCat("All");
      setActiveIndex(0);
      setScrollTargetRow(null);
      return;
    }
    const selIdx = filtered.findIndex((o) => o.value === value);
    setActiveIndex(selIdx >= 0 ? selIdx : 0);
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 20);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setActiveIndex(0);
    setScrollTargetRow(null);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [query, activeCat, open]);

  const moveGridHighlight = useCallback(
    (nextIdx: number) => {
      if (filtered.length === 0) return;
      const clamped = Math.max(0, Math.min(filtered.length - 1, nextIdx));
      setActiveIndex(clamped);
      const targetRow = Math.floor(clamped / columns);
      if (shouldVirtualize) {
        setScrollTargetRow(targetRow);
      } else {
        const target = scrollRef.current?.querySelector<HTMLElement>(
          `[data-domain-index="${clamped}"]`
        );
        target?.scrollIntoView({ block: "nearest" });
      }
    },
    [columns, filtered.length, shouldVirtualize]
  );

  const handleSearchKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      moveGridHighlight(activeIndex + columns);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      moveGridHighlight(activeIndex - columns);
    } else if (e.key === "Enter") {
      const chosen = filtered[activeIndex];
      if (chosen) {
        e.preventDefault();
        onChange(chosen.value);
        setOpen(false);
      }
    }
  };

  const handleSelectValue = useCallback(
    (val: string) => {
      onChange(val);
      setOpen(false);
    },
    [onChange]
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "btn-press group flex h-8 w-full sm:w-[268px] items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-left text-[12px] text-[var(--text-primary)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]/60",
          className
        )}
      >
        <span className="flex items-center gap-2 min-w-0">
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: accent }}
          />
          <span className="truncate">
            {selected ? selected.label : value || "Choose stage..."}
          </span>
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] group-hover:text-[var(--text-secondary)]" />
      </button>

      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              key="domain-picker-backdrop"
              initial={enableAnimations ? { opacity: 0 } : false}
              animate={{ opacity: 1 }}
              exit={enableAnimations ? { opacity: 0 } : undefined}
              transition={
                enableAnimations
                  ? { duration: 0.16, ease: gentleEase }
                  : instantTransition
              }
              onClick={() => setOpen(false)}
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/58 p-4"
            >
              <motion.div
                key="domain-picker-dialog"
                initial={enableAnimations ? { opacity: 0, scale: 0.96, y: 6 } : false}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={enableAnimations ? { opacity: 0, scale: 0.97, y: 4 } : undefined}
                transition={enableAnimations ? snappySpring : instantTransition}
                onClick={(e) => e.stopPropagation()}
                className="surface-card flex max-h-[78vh] w-full max-w-[600px] flex-col overflow-hidden rounded-2xl border border-white/[0.07] shadow-[var(--shadow-modal)]"
              >
                {/* Header — clean, editorial dot-grid */}
                <div className="surface-dot-grid relative flex items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-3">
                  <div className="relative z-10 flex items-center gap-2">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: accent }}
                    />
                    <span className="text-[13.5px] font-medium text-[var(--text-primary)]">
                      {title}
                    </span>
                  </div>
                  <motion.button
                    type="button"
                    whileTap={enableAnimations ? { scale: 0.94 } : undefined}
                    onClick={() => setOpen(false)}
                    aria-label="Close picker"
                    className="relative z-10 inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-4 w-4" />
                  </motion.button>
                </div>

                {/* Search + Category Pills */}
                <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/70 px-4 py-2.5 space-y-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-subtle)]" />
                    <input
                      ref={inputRef}
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      onKeyDown={handleSearchKeyDown}
                      placeholder="Search by domain name, artifact/relic set, or character..."
                      className="h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-8 pr-8 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
                    />
                    {query && (
                      <button
                        type="button"
                        onClick={() => {
                          setQuery("");
                          inputRef.current?.focus();
                        }}
                        aria-label="Clear search"
                        className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-5 w-5 items-center justify-center rounded text-[var(--text-subtle)] hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  {allCategories.length > 0 && (
                    <SegmentedControl
                      value={activeCat}
                      onChange={setActiveCat}
                      variant="primary"
                      options={allCategories.map((cat) => ({
                        id: cat,
                        label: cat,
                      }))}
                    />
                  )}
                </div>

                {/* Dense, calm borderless tile list */}
                <div
                  ref={(node) => {
                    scrollRef.current = node;
                    setScrollEl(node);
                    gridMeasureRef(node);
                  }}
                  className="flex-1 min-h-0 overflow-y-auto p-2"
                >
                  {filtered.length === 0 ? (
                    <div className="py-10 text-center text-[12.5px] text-[var(--text-subtle)]">
                      No matching stages found.
                    </div>
                  ) : shouldVirtualize ? (
                    <VirtualizedDomainRows
                      rowChunks={rowChunks}
                      columns={columns}
                      scrollElement={scrollEl}
                      value={value}
                      accent={accent}
                      activeIndex={activeIndex}
                      scrollTargetRow={scrollTargetRow}
                      onHoverIndex={setActiveIndex}
                      onSelectValue={handleSelectValue}
                    />
                  ) : (
                    <div
                      className={cn(
                        "grid gap-1",
                        columns === 2 ? "grid-cols-2" : "grid-cols-1"
                      )}
                    >
                      {filtered.map((opt, flatIdx) => (
                        <div key={opt.value} data-domain-index={flatIdx}>
                          <DomainOptionTile
                            opt={opt}
                            accent={accent}
                            isSelected={opt.value === value}
                            isHighlighted={flatIdx === activeIndex}
                            onHover={() => setActiveIndex(flatIdx)}
                            onSelect={() => handleSelectValue(opt.value)}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
}
