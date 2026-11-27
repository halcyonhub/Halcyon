import { useEffect, useState } from "react";
import { Moon, Power, AlertTriangle, X } from "lucide-react";
import { cancelPowerAction, executePowerActionNow, type PowerCountdownEvent } from "../lib/tauri";

interface PowerCountdownModalProps {
  event: PowerCountdownEvent | null;
  onDismiss: () => void;
}

export function PowerCountdownModal({ event, onDismiss }: PowerCountdownModalProps) {
  const [remaining, setRemaining] = useState(event?.secondsTotal ?? 30);

  useEffect(() => {
    if (!event?.active) return;
    setRemaining(event.secondsTotal || 30);
    const id = window.setInterval(() => {
      setRemaining((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [event]);

  if (!event || !event.active) return null;

  const isShutdown = event.action === "shutdown";
  const pct = Math.max(0, Math.min(100, (remaining / Math.max(1, event.secondsTotal || 30)) * 100));

  const handleCancel = async () => {
    await cancelPowerAction().catch(() => {});
    onDismiss();
  };

  const handleRunNow = async () => {
    await executePowerActionNow().catch(() => {});
    onDismiss();
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="animate-modal-enter surface-card w-full max-w-[440px] overflow-hidden rounded-2xl shadow-[0_24px_60px_rgba(0,0,0,0.62)]">
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            {isShutdown ? (
              <Power className="h-4 w-4 text-[#eba5ad]" />
            ) : (
              <Moon className="h-4 w-4 text-[#7E97B8]" />
            )}
            <span className="text-[14px] font-medium text-[var(--text-primary)]">
              {isShutdown ? "Shutting down PC" : "Putting PC to sleep"}
            </span>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            aria-label="Cancel power action"
            className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          <div className="flex items-start gap-3">
            <div className="tabular-nums-ui flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] font-mono-tech text-[14.5px] font-semibold text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)]">
              {remaining}s
            </div>
            <div className="min-w-0">
              <p className="text-[13px] text-[var(--text-primary)]">
                Routine <span className="font-medium">&ldquo;{event.routineName}&rdquo;</span> finished cleanly.
              </p>
              <p className="mt-1 text-[12px] leading-relaxed text-[var(--text-muted)]">
                {isShutdown
                  ? `Windows will shut down in ${remaining} seconds unless cancelled.`
                  : `Your PC will enter sleep mode in ${remaining} seconds unless cancelled.`}
              </p>
            </div>
          </div>

          {/* Live progress bar */}
          <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)]">
            <div
              className={
                isShutdown
                  ? "h-full rounded-full bg-[#eba5ad] transition-[width] duration-1000 linear"
                  : "h-full rounded-full bg-[#7E97B8] transition-[width] duration-1000 linear"
              }
              style={{ width: `${pct}%` }}
            />
          </div>

          <div className="mt-4 flex items-center gap-2 rounded-lg border border-[#d6b46a]/20 bg-[#d6b46a]/8 px-3 py-2 text-[11.5px] text-[var(--text-secondary)]">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#d6b46a]" />
            <span>Save any open work or cancel if you are still using this PC.</span>
          </div>

          <div className="mt-5 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleRunNow}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <span>{isShutdown ? "Shut down now" : "Sleep now"}</span>
            </button>
            <button
              type="button"
              onClick={handleCancel}
              className="btn-press btn-tactile inline-flex h-8 items-center rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[12.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
