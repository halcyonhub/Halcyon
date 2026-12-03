import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Keyboard, Pencil, RotateCcw, X } from "./icons";
import { DitherTexture } from "./DitherTexture";
import { SegmentedControl } from "./SegmentedControl";
import { gentleEase, instantTransition, snappySpring } from "../lib/motion";
import { useVisualPrefs } from "../lib/preferences";
import {
  SHORTCUT_DEFINITIONS,
  formatKeycapTokens,
  type ShortcutBinding,
  type ShortcutCategory,
  type ShortcutId,
  type ShortcutMap,
} from "../lib/shortcuts";
import { cn } from "../lib/utils";

interface ShortcutsEditorProps {
  shortcuts: ShortcutMap;
  onChangeShortcut: (id: ShortcutId, binding: ShortcutBinding) => void;
  onResetDefaults?: () => void;
  disabled?: boolean;
  className?: string;
}

interface ShortcutsModalProps {
  open: boolean;
  shortcuts: ShortcutMap;
  onChangeShortcut: (id: ShortcutId, binding: ShortcutBinding) => void;
  onResetDefaults: () => void;
  onClose: () => void;
}

const CATEGORIES: ShortcutCategory[] = ["General", "Navigation", "Automation"];
type FilterCategory = "All" | ShortcutCategory;

export function ShortcutsEditor({
  shortcuts,
  onChangeShortcut,
  onResetDefaults,
  disabled = false,
  className,
}: ShortcutsEditorProps) {
  const [category, setCategory] = useState<FilterCategory>("All");
  const [recordingId, setRecordingId] = useState<ShortcutId | null>(null);

  useEffect(() => {
    if (disabled) {
      setRecordingId(null);
      return;
    }
    if (!recordingId) return;

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setRecordingId(null);
        return;
      }
      if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) {
        return;
      }
      const key = e.key.toLowerCase();
      onChangeShortcut(recordingId, {
        ctrl: e.ctrlKey || e.metaKey,
        shift: e.shiftKey,
        alt: e.altKey,
        key,
      });
      setRecordingId(null);
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [disabled, recordingId, onChangeShortcut]);

  const visibleCategories: ShortcutCategory[] =
    category === "All" ? CATEGORIES : [category];

  return (
    <div className={cn("space-y-4", disabled && "opacity-55", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl<FilterCategory>
          value={category}
          onChange={setCategory}
          options={[
            { id: "All", label: "All" },
            ...CATEGORIES.map((c) => ({ id: c as FilterCategory, label: c })),
          ]}
        />

        {onResetDefaults && (
          <button
            type="button"
            disabled={disabled}
            onClick={onResetDefaults}
            className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:pointer-events-none"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset to defaults</span>
          </button>
        )}
      </div>

      <div className="space-y-4">
        {visibleCategories.map((cat) => {
          const items = SHORTCUT_DEFINITIONS.filter((d) => d.category === cat);
          if (items.length === 0) return null;
          return (
            <div key={cat} className="space-y-2">
              {category === "All" && (
                <div className="px-1 text-[11.5px] font-medium text-[var(--text-muted)]">
                  {cat}
                </div>
              )}
              <div className="surface-card divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                {items.map((item) => {
                  const binding = shortcuts[item.id];
                  const isRecording = recordingId === item.id;
                  const tokens = formatKeycapTokens(binding);

                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-4 px-4 py-3 transition-colors hover:bg-[var(--bg-elevated)]/45"
                    >
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-[var(--text-primary)]">
                          {item.title}
                        </div>
                        {item.description && (
                          <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                            {item.description}
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {isRecording ? (
                          <button
                            type="button"
                            onClick={() => setRecordingId(null)}
                            className="inline-flex h-7 items-center rounded-md border border-[var(--tone-warning)]/45 bg-[var(--tone-warning)]/12 px-2.5 text-[11.5px] font-medium text-[var(--tone-warning)] animate-pulse"
                          >
                            Press keys… (Esc to cancel)
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => setRecordingId(item.id)}
                            title={`Click to rebind ${item.title}`}
                            className="btn-press group/kb flex items-center gap-1.5 rounded-lg px-1.5 py-1 transition-colors hover:bg-[var(--bg-hover)]/75 disabled:pointer-events-none"
                          >
                            <span className="flex items-center gap-1">
                              {tokens.map((tok, i) => (
                                <span key={`${tok}-${i}`} className="flex items-center gap-1">
                                  {i > 0 && (
                                    <span className="text-[10.5px] text-[var(--text-subtle)]">+</span>
                                  )}
                                  <kbd className="inline-flex min-w-[26px] items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)]">
                                    {tok}
                                  </kbd>
                                </span>
                              ))}
                            </span>
                            <Pencil className="h-3 w-3 text-[var(--text-subtle)] opacity-0 transition-opacity group-hover/kb:opacity-100" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <p className="px-1 text-[11.5px] text-[var(--text-subtle)]">
        Click any shortcut binding to record a new key combination. Press Esc to cancel.
      </p>
    </div>
  );
}

export function ShortcutsModal({
  open,
  shortcuts,
  onChangeShortcut,
  onResetDefaults,
  onClose,
}: ShortcutsModalProps) {
  const { showDitherTextures, enableAnimations, enableBackdropBlur } = useVisualPrefs();
  const [category, setCategory] = useState<ShortcutCategory>("General");
  const [recordingId, setRecordingId] = useState<ShortcutId | null>(null);

  useEffect(() => {
    if (!open) {
      setRecordingId(null);
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (recordingId) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "Escape") {
          setRecordingId(null);
          return;
        }
        // Ignore pure modifier presses
        if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) {
          return;
        }
        const key = e.key.toLowerCase();
        onChangeShortcut(recordingId, {
          ctrl: e.ctrlKey || e.metaKey,
          shift: e.shiftKey,
          alt: e.altKey,
          key,
        });
        setRecordingId(null);
        return;
      }

      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, recordingId, onChangeShortcut, onClose]);

  const items = SHORTCUT_DEFINITIONS.filter((d) => d.category === category);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="shortcuts-backdrop"
          initial={enableAnimations ? { opacity: 0 } : false}
          animate={{ opacity: 1 }}
          exit={enableAnimations ? { opacity: 0 } : undefined}
          transition={enableAnimations ? { duration: 0.16, ease: gentleEase } : instantTransition}
          onClick={onClose}
          className={cn(
            "fixed inset-0 z-[65] flex items-center justify-center bg-black/65 p-4",
            enableBackdropBlur && "backdrop-blur-sm"
          )}
        >
          <motion.div
            key="shortcuts-dialog"
            initial={enableAnimations ? { opacity: 0, scale: 0.96, y: 6 } : false}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={enableAnimations ? { opacity: 0, scale: 0.97, y: 4 } : undefined}
            transition={enableAnimations ? snappySpring : instantTransition}
            onClick={(e) => e.stopPropagation()}
            className="surface-card relative flex max-h-[82vh] w-full max-w-[560px] flex-col overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] shadow-[var(--shadow-modal)]"
          >
            {showDitherTextures && (
              <DitherTexture
                variant="sidebar"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-32 w-full opacity-75"
              />
            )}
            {/* Header */}
            <div
              className={cn(
                "relative z-10 flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-3.5",
                showDitherTextures && "surface-dot-grid"
              )}
            >
              <div className="relative z-10 flex items-center gap-2">
                <Keyboard className="h-4 w-4 text-[var(--text-secondary)]" />
                <span className="text-[14px] font-medium text-[var(--text-primary)]">
                  Keyboard shortcuts
                </span>
              </div>
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={onClose}
                aria-label="Close shortcuts"
                className="relative z-10 inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </motion.button>
            </div>

        {/* Category title + List */}
        <div className="relative z-10 flex-1 overflow-y-auto px-5 py-4">
          <div className="text-[12.5px] font-medium text-[var(--text-secondary)] mb-2.5">
            {category}
          </div>

          <div className="divide-y divide-[var(--border-subtle)] rounded-xl bg-[var(--bg-canvas)]/45">
            {items.map((item) => {
              const binding = shortcuts[item.id];
              const isRecording = recordingId === item.id;
              const tokens = formatKeycapTokens(binding);

              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-4 px-4 py-3"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[var(--text-primary)]">
                      {item.title}
                    </div>
                    {item.description && (
                      <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                        {item.description}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setRecordingId((prev) => (prev === item.id ? null : item.id))
                      }
                      title="Edit shortcut"
                      aria-label={`Edit shortcut for ${item.title}`}
                      className={cn(
                        "btn-press inline-flex h-7 w-7 items-center justify-center rounded-md border transition-colors",
                        isRecording
                          ? "border-[#d6b46a]/60 bg-[#d6b46a]/15 text-[#d6b46a]"
                          : "border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      )}
                    >
                      <Pencil className="h-3 w-3" />
                    </button>

                    {isRecording ? (
                      <span className="font-mono-tech rounded-lg border border-[#d6b46a]/50 bg-[#d6b46a]/10 px-2.5 py-1 text-[11px] font-medium text-[#d6b46a] animate-pulse">
                        Press keys…
                      </span>
                    ) : (
                      <div className="flex items-center gap-1">
                        {tokens.map((tok, i) => (
                          <span key={`${tok}-${i}`} className="flex items-center gap-1">
                            {i > 0 && (
                              <span className="text-[11px] text-[var(--text-subtle)]">+</span>
                            )}
                            <kbd className="font-mono-tech inline-flex min-w-[28px] items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)]">
                              {tok}
                            </kbd>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer with category pills + Reset + Close */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-5 py-3">
          <SegmentedControl
            value={category}
            onChange={setCategory}
            variant="primary"
            options={CATEGORIES.map((c) => ({ id: c, label: c }))}
          />

          <div className="flex items-center gap-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={onResetDefaults}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[var(--bg-surface)] px-3 text-[12px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={onClose}
              className="btn-tactile inline-flex h-8 items-center rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)]"
            >
              Close
            </motion.button>
          </div>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
