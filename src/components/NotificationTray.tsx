import { useEffect, useState } from "react";
import { Bell, CheckCircle2, AlertTriangle, Info, XCircle, X, Trash2 } from "./icons";
import { DitherTexture } from "./DitherTexture";
import { cn, formatRelativeTimestamp } from "../lib/utils";

export type NotificationKind = "success" | "info" | "warning" | "error";

export interface AppNotification {
  id: string;
  title: string;
  detail?: string;
  kind: NotificationKind;
  timestamp: string;
  read: boolean;
}

interface NotificationTrayProps {
  open: boolean;
  notifications: AppNotification[];
  onClose: () => void;
  onClearAll: () => void;
  onDismissOne: (id: string) => void;
}

const QUIET_ASCII_ART = [
  "          ·  .   ✦   .  ·          ",
  "       .  ·  ∘  ─┼─  ∘  ·  .       ",
  "     ·   ∘  ·    │    ·  ∘   ·     ",
  "   ·   ·   ·  · ╱ ╲ ·  ·   ·   ·   ",
  "   ┄┄┄┄┄┄┄┄┄┄┄┄╱───╲┄┄┄┄┄┄┄┄┄┄┄┄   ",
  "        ·  ·  ·  ┴  ·  ·  ·        ",
].join("\n");

export function NotificationTray({
  open,
  notifications,
  onClose,
  onClearAll,
  onDismissOne,
}: NotificationTrayProps) {
  const [bodyMounted, setBodyMounted] = useState(open);

  useEffect(() => {
    if (open) {
      setBodyMounted(true);
      return;
    }
    const timer = window.setTimeout(() => setBodyMounted(false), 320);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const showBody = open || bodyMounted;

  const iconFor = (kind: NotificationKind) => {
    switch (kind) {
      case "success":
        return <CheckCircle2 className="h-4 w-4 shrink-0 text-[#82be90]" />;
      case "warning":
        return <AlertTriangle className="h-4 w-4 shrink-0 text-[#d6b46a]" />;
      case "error":
        return <XCircle className="h-4 w-4 shrink-0 text-[#eba5ad]" />;
      default:
        return <Info className="h-4 w-4 shrink-0 text-[#7E97B8]" />;
    }
  };

  return (
    <div
      aria-hidden={!open}
      className={cn(
        "fixed inset-0 top-[40px] z-50 overflow-hidden",
        open ? "pointer-events-auto" : "pointer-events-none"
      )}
    >
      {/* Subtle click-away scrim with smooth fade */}
      <div
        onClick={onClose}
        className={cn(
          "absolute inset-0 bg-black/30 transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
          open ? "opacity-100" : "opacity-0"
        )}
      />

      {/* Right-docked slide-out drawer mirroring Halcyon's sidebar chrome */}
      <aside
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "absolute inset-y-0 right-0 flex w-[348px] max-w-[92vw] flex-col overflow-hidden border-l border-[var(--border-hairline)] bg-[var(--bg-sidebar)] shadow-[-16px_0_40px_rgba(0,0,0,0.45)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
          showBody ? "will-change-transform" : "invisible",
          open ? "translate-x-0" : "translate-x-full"
        )}
      >
        {showBody && (
          <>
            {/* Bottom organic dither texture matching the left sidebar */}
            <DitherTexture
              variant="sidebar"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-44 w-full"
            />

            {/* Header */}
            <div className="relative z-10 flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3">
              <div className="flex items-center gap-2">
                <Bell className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <span className="text-[13px] font-medium tracking-[-0.01em] text-[var(--text-primary)]">
                  Notifications
                </span>
                {notifications.length > 0 && (
                  <span className="tabular-nums-ui rounded-full bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                    {notifications.length}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                {notifications.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearAll}
                    className="btn-press inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Clear</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close notifications"
                  className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Feed */}
            <div
              className={cn(
                "relative z-10 flex-1 overflow-y-auto",
                notifications.length === 0 ? "p-3" : ""
              )}
            >
              {notifications.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center px-5 text-center">
                  <pre
                    aria-hidden="true"
                    className="font-mono-tech m-0 select-none text-[10.5px] leading-[1.35] text-[var(--text-subtle)] opacity-75"
                  >
                    {QUIET_ASCII_ART}
                  </pre>
                  <p className="mt-4 text-[13px] font-medium text-[var(--text-secondary)]">
                    All quiet
                  </p>
                  <p className="mt-1 max-w-[230px] text-[11.5px] leading-relaxed text-[var(--text-subtle)]">
                    Run completions, routine warnings, and recovery notices collect quietly here.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)]">
                  {notifications.map((n) => (
                    <div
                      key={n.id}
                      className={cn(
                        "group relative px-4 py-3 transition-colors duration-150 hover:bg-[var(--bg-hover)]/45",
                        !n.read && "bg-[var(--bg-elevated)]/30"
                      )}
                    >
                      <div className="flex items-start gap-2.5">
                        <div className="mt-0.5">{iconFor(n.kind)}</div>
                        <div className="min-w-0 flex-1 pr-6">
                          <div className="text-[12.5px] font-medium text-[var(--text-primary)] leading-snug">
                            {n.title}
                          </div>
                          {n.detail && (
                            <div className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                              {n.detail}
                            </div>
                          )}
                          <div className="font-mono-tech mt-1 text-[10.5px] text-[var(--text-subtle)]">
                            {formatRelativeTimestamp(n.timestamp)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onDismissOne(n.id)}
                          aria-label="Dismiss notification"
                          className="btn-press absolute right-2.5 top-2.5 inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-subtle)] opacity-0 group-hover:opacity-100 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
