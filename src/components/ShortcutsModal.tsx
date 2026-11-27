import { useEffect, useState } from "react";
import { Keyboard, Pencil, RotateCcw, X } from "lucide-react";
import { DitherTexture } from "./DitherTexture";
import { SegmentedControl } from "./SegmentedControl";
import {
  SHORTCUT_DEFINITIONS,
  formatKeycapTokens,
  type ShortcutBinding,
  type ShortcutCategory,
  type ShortcutId,
  type ShortcutMap,
} from "../lib/shortcuts";
import { cn } from "../lib/utils";

interface ShortcutsModalProps {
  open: boolean;
  shortcuts: ShortcutMap;
  onChangeShortcut: (id: ShortcutId, binding: ShortcutBinding) => void;
  onResetDefaults: () => void;
  onClose: () => void;
}

const CATEGORIES: ShortcutCategory[] = ["General", "Navigation", "Automation"];

export function ShortcutsModal({
  open,
  shortcuts,
  onChangeShortcut,
  onResetDefaults,
  onClose,
}: ShortcutsModalProps) {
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

  if (!open) return null;

  const items = SHORTCUT_DEFINITIONS.filter((d) => d.category === category);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[65] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-enter surface-card relative flex max-h-[82vh] w-full max-w-[560px] flex-col overflow-hidden rounded-2xl bg-[var(--bg-sidebar)] shadow-[0_24px_60px_rgba(0,0,0,0.62)]"
      >
        <DitherTexture
          variant="sidebar"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-32 w-full opacity-75"
        />
        {/* Header */}
        <div className="relative z-10 flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-[var(--text-secondary)]" />
            <span className="text-[14px] font-medium text-[var(--text-primary)]">
              Keyboard shortcuts
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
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
            <button
              type="button"
              onClick={onResetDefaults}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="btn-press btn-tactile inline-flex h-8 items-center rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
