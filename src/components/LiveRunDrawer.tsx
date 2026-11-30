import { useEffect, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  Monitor,
  Square,
  Terminal,
  X,
  XCircle,
} from "./icons";
import { ThinkingOrb } from "./ThinkingOrb";
import { useLiveLogs, useLiveNodeStates } from "../lib/liveStores";
import type {
  NodeStateEvent,
  RoutineDocument,
  RunnerLogEvent,
} from "../lib/tauri";
import { GAMES, cn, type GameId } from "../lib/utils";

interface LiveRunDrawerProps {
  open: boolean;
  activeRunGame: string | null;
  activeRoutine: RoutineDocument | null;
  liveNodeStates?: Record<string, NodeStateEvent>;
  logs?: RunnerLogEvent[];
  peekingScreen?: boolean;
  onPeekScreen: () => void;
  onStop: () => void;
  onClose: () => void;
}

export function LiveRunDrawer(props: LiveRunDrawerProps) {
  if (!props.open) return null;
  return <LiveRunDrawerBody {...props} />;
}

function LiveRunDrawerBody({
  activeRunGame,
  activeRoutine,
  liveNodeStates: liveNodeStatesProp,
  logs: logsProp,
  peekingScreen = false,
  onPeekScreen,
  onStop,
  onClose,
}: LiveRunDrawerProps) {
  const liveLogsSnapshot = useLiveLogs();
  const liveNodeStatesStore = useLiveNodeStates();
  const logs = logsProp ?? liveLogsSnapshot.logs;
  const scrollSeq = logsProp ? logsProp.length : liveLogsSnapshot.seq;
  const liveNodeStates = liveNodeStatesProp ?? liveNodeStatesStore;

  const [autoScroll, setAutoScroll] = useState(true);
  const [copied, setCopied] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!autoScroll) return;
    let rafId = window.requestAnimationFrame(() => {
      rafId = 0;
      const el = scrollContainerRef.current;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [autoScroll, scrollSeq]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const isRunning = activeRunGame !== null || activeRoutine !== null;
  const accent =
    activeRunGame && activeRunGame in GAMES
      ? GAMES[activeRunGame as GameId].accent
      : "#82be90";

  const title = activeRoutine
    ? activeRoutine.name
    : activeRunGame === "All"
    ? "All configured dailies"
    : activeRunGame && activeRunGame in GAMES
    ? GAMES[activeRunGame as GameId].name
    : activeRunGame || "Live run console";

  const routineSteps = activeRoutine
    ? activeRoutine.nodes.filter((n) => n.type === "game" || n.type === "condition" || n.type === "action")
    : [];

  const handleCopy = async () => {
    const text = logs.map((l) => l.line).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        copiedTimerRef.current = null;
        setCopied(false);
      }, 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[58] flex justify-end bg-black/45"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-panel-enter flex h-full w-full max-w-[460px] flex-col border-l border-[var(--border-hairline)] bg-[var(--bg-sidebar)] shadow-[-20px_0_50px_rgba(0,0,0,0.55)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-4 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            {isRunning ? (
              <ThinkingOrb variant="braille" color={accent} />
            ) : (
              <Terminal className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
            )}
            <div className="min-w-0">
              <div className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">
                {title}
              </div>
              <div className="text-[11px] text-[var(--text-subtle)]">
                {isRunning
                  ? `Live output · ${logs.length} lines`
                  : `Session finished · ${logs.length} lines`}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close live run console"
            className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Routine step progress strip */}
        {activeRoutine && routineSteps.length > 0 && (
          <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 px-4 py-2.5">
            <div className="mb-1.5 text-[11px] font-medium text-[var(--text-subtle)]">
              Routine steps
            </div>
            <div className="flex flex-wrap gap-1.5">
              {routineSteps.map((node) => {
                const st = liveNodeStates[`${activeRoutine.id}:${node.id}`]?.status;
                const gid = (node.data?.gameId ?? node.data?.game) as string | undefined;
                const label =
                  node.type === "game" && gid && gid in GAMES
                    ? GAMES[gid as GameId].shortName
                    : node.type === "condition"
                    ? "Condition"
                    : "End action";
                return (
                  <span
                    key={node.id}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium",
                      st === "running"
                        ? "bg-[#d6b46a]/18 text-[#d6b46a]"
                        : st === "success"
                        ? "bg-[#82be90]/14 text-[#82be90]"
                        : st === "failed"
                        ? "bg-[#eba5ad]/16 text-[#eba5ad]"
                        : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                    )}
                  >
                    {st === "running" ? (
                      <ThinkingOrb variant="braille" color="#d6b46a" />
                    ) : st === "success" ? (
                      <CheckCircle2 className="h-2.5 w-2.5" />
                    ) : st === "failed" ? (
                      <XCircle className="h-2.5 w-2.5" />
                    ) : null}
                    <span>{label}</span>
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {/* Log toolbar */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-2 text-[11.5px]">
          <button
            type="button"
            role="switch"
            aria-checked={autoScroll}
            onClick={() => setAutoScroll((v) => !v)}
            className="inline-flex items-center gap-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer select-none"
          >
            <span
              className={cn(
                "relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition-colors duration-150",
                autoScroll
                  ? "border-[var(--switch-on-bg)] bg-[var(--switch-on-bg)]"
                  : "border-[var(--border-strong)] bg-[var(--bg-canvas)]"
              )}
            >
              <span
                className={cn(
                  "switch-thumb inline-block h-2.5 w-2.5 rounded-full",
                  autoScroll
                    ? "translate-x-[14px] bg-[var(--switch-thumb-on)]"
                    : "translate-x-[2px] bg-[var(--text-subtle)]"
                )}
              />
            </span>
            <span>Auto-scroll</span>
          </button>
          <button
            type="button"
            disabled={logs.length === 0}
            onClick={handleCopy}
            className="btn-press inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-35"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-[#82be90]" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span>Copy output</span>
              </>
            )}
          </button>
        </div>

        {/* Monospace live log stream */}
        <div
          ref={scrollContainerRef}
          className="font-mono-tech flex-1 overflow-y-auto bg-[var(--bg-canvas)] px-4 py-3 text-[11.5px] leading-relaxed text-[var(--text-secondary)] select-text"
        >
          {logs.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-10 text-center">
              <pre
                aria-hidden="true"
                className="font-mono-tech m-0 select-none text-[10px] leading-[1.35] text-[var(--text-subtle)] opacity-60"
              >
{`  ·  ∘  ┄┄┄┄┄┄┄┄┄┄┄  ∘  ·`}
              </pre>
              <span className="mt-2.5 font-sans text-[12px] text-[var(--text-subtle)]">
                Listening for bot output...
              </span>
            </div>
          ) : (
            logs.map((entry, idx) => (
              <div
                key={idx}
                className={cn(
                  "whitespace-pre-wrap break-words py-[1px]",
                  entry.stream === "stderr" ? "text-[#eba5ad]" : ""
                )}
              >
                {entry.line}
              </div>
            ))
          )}
        </div>

        {/* Footer actions */}
        <div className="flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-4 py-3">
          <button
            type="button"
            disabled={peekingScreen}
            onClick={onPeekScreen}
            className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)] disabled:opacity-45"
          >
            <Monitor className="h-3.5 w-3.5 text-[#7E97B8]" />
            <span>{peekingScreen ? "Capturing..." : "Peek PC screen"}</span>
          </button>

          {isRunning ? (
            <button
              type="button"
              onClick={onStop}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3.5 text-[12px] font-medium text-[var(--danger-text)] hover:bg-[var(--danger-hover)]"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>Stop run</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="btn-press inline-flex h-8 items-center rounded-lg bg-[var(--bg-elevated)] px-3.5 text-[12px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              Close
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
