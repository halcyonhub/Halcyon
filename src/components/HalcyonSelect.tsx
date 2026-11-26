import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X, Sparkles } from "lucide-react";
import { cn } from "../lib/utils";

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

export function HalcyonSelect({
  value,
  options,
  placeholder = "Select...",
  searchable,
  onChange,
  className,
}: HalcyonSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [openUp, setOpenUp] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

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

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    const el = rootRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      setOpenUp(window.innerHeight - rect.bottom < 270 && rect.top > 260);
    }
    if (showSearch) {
      window.setTimeout(() => searchRef.current?.focus(), 20);
    }

    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, showSearch]);

  return (
    <div ref={rootRef} className={cn("relative w-full sm:w-[268px]", className)}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={cn(
          "btn-press flex h-8 w-full items-center justify-between gap-2 rounded-lg border bg-[var(--bg-canvas)] px-2.5 text-left text-[12px] transition-colors duration-150",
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
            "h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] transition-transform duration-200 ease-[var(--ease-out)]",
            open ? "rotate-180 text-[var(--text-secondary)]" : ""
          )}
        />
      </button>

      {open && (
        <div
          role="listbox"
          style={{
            transformOrigin: openUp ? "bottom center" : "top center",
          }}
          className={cn(
            "animate-modal-enter absolute right-0 z-50 w-full min-w-[260px] overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)]/98 shadow-2xl backdrop-blur-md",
            openUp ? "bottom-[calc(100%+6px)]" : "top-[calc(100%+6px)]"
          )}
        >
          {showSearch && (
            <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] px-2.5 py-2">
              <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search options..."
                className="w-full bg-transparent text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none"
              />
            </div>
          )}

          <div className="max-h-[240px] overflow-y-auto p-1">
            {filtered.length === 0 ? (
              <div className="px-3 py-5 text-center text-[12px] text-[var(--text-subtle)]">
                No matching options
              </div>
            ) : (
              filtered.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={cn(
                      "btn-press flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors duration-120",
                      isSelected
                        ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    <div className="min-w-0">
                      <div className="text-[12px] font-medium truncate">
                        {opt.label}
                      </div>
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
              })
            )}
          </div>
        </div>
      )}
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
}

export function DomainPickerField({
  value,
  accent,
  title,
  options,
  categories,
  onChange,
}: DomainPickerFieldProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeCat, setActiveCat] = useState<string>("All");
  const inputRef = useRef<HTMLInputElement | null>(null);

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

  useEffect(() => {
    if (!open) {
      setQuery("");
      setActiveCat("All");
      return;
    }
    window.setTimeout(() => inputRef.current?.focus(), 20);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn-press group flex h-8 w-full sm:w-[268px] items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-left text-[12px] text-[var(--text-primary)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]/60"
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

      {open &&
        createPortal(
          <div
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="animate-modal-enter flex max-h-[78vh] w-full max-w-[600px] flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl"
            >
              {/* Header */}
              <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-4 py-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-3.5 w-3.5" style={{ color: accent }} />
                  <span className="text-[13.5px] font-medium text-[var(--text-primary)]">
                    {title}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close picker"
                  className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Search + Category Pills */}
              <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-4 py-3 space-y-2.5">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-subtle)]" />
                  <input
                    ref={inputRef}
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search by domain name, artifact/relic set, or character..."
                    className="h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] pl-8 pr-3 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
                  />
                </div>

                {allCategories.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {allCategories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setActiveCat(cat)}
                        className={cn(
                          "btn-press rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors duration-150",
                          activeCat === cat
                            ? "bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]"
                            : "border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                        )}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* 2-Column Stage Grid */}
              <div className="flex-1 overflow-y-auto p-3">
                {filtered.length === 0 ? (
                  <div className="py-10 text-center text-[12.5px] text-[var(--text-subtle)]">
                    No matching stages found.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {filtered.map((opt) => {
                      const isSelected = opt.value === value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            onChange(opt.value);
                            setOpen(false);
                          }}
                          style={
                            isSelected
                              ? { borderColor: `${accent}88` }
                              : undefined
                          }
                          className={cn(
                            "btn-press group flex items-start justify-between gap-2.5 rounded-xl border p-3 text-left transition-colors duration-140",
                            isSelected
                              ? "bg-[var(--bg-hover)]"
                              : "border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
                          )}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                                {opt.label}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)] line-clamp-2">
                              {opt.drops}
                            </div>
                            <div className="mt-1 text-[10px] text-[var(--text-subtle)]">
                              {opt.category}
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
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
