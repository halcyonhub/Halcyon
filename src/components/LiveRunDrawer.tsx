import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { AnimatePresence, motion } from "motion/react";
import {
  Check,
  CheckCircle2,
  Copy,
  Monitor,
  Search,
  Square,
  Terminal,
  X,
  XCircle,
} from "./icons";
import { PixelLoader } from "./PixelLoader";
import { ThinkingOrb } from "./ThinkingOrb";
import { useLiveLogs, useLiveNodeStates } from "../lib/liveStores";
import { deckSpring, gentleEase } from "../lib/motion";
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

interface IndexedLogEntry {
  lineNumber: number;
  entry: RunnerLogEvent;
}

function highlightMatches(
  text: string,
  queryLower: string,
  keyPrefix: string
): ReactNode {
  if (!queryLower) return text;
  const lower = text.toLowerCase();
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let matchIdx = 0;
  let found = lower.indexOf(queryLower, cursor);
  while (found !== -1) {
    if (found > cursor) {
      nodes.push(text.slice(cursor, found));
    }
    nodes.push(
      <mark
        key={`${keyPrefix}-m-${matchIdx++}`}
        className="rounded-[2px] bg-[#d6b46a]/30 px-[1px] text-[#f4e5c2]"
      >
        {text.slice(found, found + queryLower.length)}
      </mark>
    );
    cursor = found + queryLower.length;
    found = lower.indexOf(queryLower, cursor);
  }
  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }
  return nodes.length > 0 ? nodes : text;
}

function getLiveLineColor(entry: RunnerLogEvent): string {
  if (entry.stream === "stderr") return "text-[#eba5ad]";
  const line = entry.line;
  if (/\b(error|fatal|exception|traceback|failed|panic)\b/i.test(line)) {
    return "text-[#eba5ad]";
  }
  if (/\b(warn|warning|timeout|retry|retrying)\b/i.test(line)) {
    return "text-[#d6b46a]";
  }
  if (/\b(success|succeeded|completed|passed)\b/i.test(line)) {
    return "text-[#82be90]";
  }
  return "";
}

export function LiveRunDrawer(props: LiveRunDrawerProps) {
  return (
    <AnimatePresence>
      {props.open && <LiveRunDrawerBody key="live-run-drawer" {...props} />}
    </AnimatePresence>
  );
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
  const [searchQuery, setSearchQuery] = useState("");
  const [copied, setCopied] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const copiedTimerRef = useRef<number | null>(null);
  const ignoreScrollUntilRef = useRef<number>(0);

  const queryLower = searchQuery.trim().toLowerCase();

  const displayedLogs = useMemo<IndexedLogEntry[]>(() => {
    if (!queryLower) {
      return logs.map((entry, idx) => ({ lineNumber: idx + 1, entry }));
    }
    const out: IndexedLogEntry[] = [];
    for (let i = 0; i < logs.length; i++) {
      if (logs[i].line.toLowerCase().includes(queryLower)) {
        out.push({ lineNumber: i + 1, entry: logs[i] });
      }
    }
    return out;
  }, [logs, queryLower]);

  const lineNumWidthCh = useMemo(() => {
    const digits = String(Math.max(logs.length, 1)).length;
    return Math.max(digits, 2);
  }, [logs.length]);

  const virtualizer = useVirtualizer({
    count: displayedLogs.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => 20,
    overscan: 20,
    measureElement: (el) => el.getBoundingClientRect().height,
  });

  const scrollToBottom = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    ignoreScrollUntilRef.current = performance.now() + 140;
    if (displayedLogs.length > 0) {
      virtualizer.scrollToIndex(displayedLogs.length - 1, { align: "end" });
    }
    el.scrollTop = el.scrollHeight;
  }, [displayedLogs.length, virtualizer]);

  useEffect(() => {
    if (!autoScroll || displayedLogs.length === 0) return;
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf1 = 0;
      scrollToBottom();
      // Second frame settles after dynamic row measurement on newly appended wrapped lines
      raf2 = window.requestAnimationFrame(() => {
        raf2 = 0;
        const el = scrollContainerRef.current;
        if (el) {
          ignoreScrollUntilRef.current = performance.now() + 120;
          el.scrollTop = el.scrollHeight;
        }
      });
    });
    return () => {
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [autoScroll, scrollSeq, displayedLogs.length, scrollToBottom]);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (performance.now() < ignoreScrollUntilRef.current) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (autoScroll && distanceFromBottom > 36) {
      setAutoScroll(false);
    } else if (!autoScroll && distanceFromBottom <= 16) {
      setAutoScroll(true);
    }
  }, [autoScroll]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (
          document.activeElement === searchInputRef.current &&
          searchQuery.length > 0
        ) {
          e.preventDefault();
          setSearchQuery("");
          return;
        }
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, searchQuery]);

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
    ? activeRoutine.nodes.filter(
        (n) => n.type === "game" || n.type === "condition" || n.type === "action"
      )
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

  const virtualItems = virtualizer.getVirtualItems();

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18, ease: gentleEase }}
      onClick={onClose}
      className="fixed inset-0 z-[58] flex justify-end bg-black/48"
    >
      <motion.div
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        exit={{ x: "100%", transition: { duration: 0.2, ease: gentleEase } }}
        transition={deckSpring}
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-[460px] flex-col border-l border-white/[0.07] bg-[var(--bg-sidebar)] shadow-[-20px_0_50px_rgba(0,0,0,0.55)]"
      >
        {/* Header */}
        <div className="surface-dot-grid relative flex items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-3.5">
          <div className="relative z-10 flex items-center gap-2.5 min-w-0">
            {isRunning ? (
              <ThinkingOrb variant="braille" color={accent} />
            ) : (
              <Terminal className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
            )}
            <div className="min-w-0">
              <div className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">
                {title}
              </div>
              <div className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                {isRunning
                  ? `Live output · ${logs.length.toLocaleString()} lines`
                  : `Session finished · ${logs.length.toLocaleString()} lines`}
              </div>
            </div>
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={onClose}
            aria-label="Close live run console"
            className="relative z-10 inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </motion.button>
        </div>

        {/* Routine step progress strip */}
        {activeRoutine && routineSteps.length > 0 && (
          <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 px-4 py-2.5">
            <div className="mb-1.5 text-[10.5px] font-medium tracking-[0.02em] text-[var(--text-subtle)]">
              Routine steps
            </div>
            <div className="flex flex-wrap gap-1.5">
              {routineSteps.map((node) => {
                const st =
                  liveNodeStates[`${activeRoutine.id}:${node.id}`]?.status;
                const gid = (node.data?.gameId ?? node.data?.game) as
                  | string
                  | undefined;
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
                      "status-pill-subtle text-[10.5px]",
                      st === "running"
                        ? "border-[#d6b46a]/30 bg-[#d6b46a]/14 text-[#d6b46a]"
                        : st === "success"
                        ? "border-[#82be90]/25 bg-[#82be90]/12 text-[#82be90]"
                        : st === "failed"
                        ? "border-[#eba5ad]/28 bg-[#eba5ad]/14 text-[#eba5ad]"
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
            onClick={() => {
              setAutoScroll((prev) => {
                const next = !prev;
                if (next) {
                  window.requestAnimationFrame(() => scrollToBottom());
                }
                return next;
              });
            }}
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

        {/* Compact live log filter */}
        {logs.length > 0 && (
          <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-4 py-1.5">
            <Search className="h-3 w-3 shrink-0 text-[var(--text-subtle)]" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter output..."
              className="w-full bg-transparent text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none"
            />
            {searchQuery && (
              <>
                <span className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--text-subtle)]">
                  {displayedLogs.length.toLocaleString()}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Clear filter"
                  className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--text-subtle)] hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </>
            )}
          </div>
        )}

        {/* Virtualized monospace live log stream */}
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="font-mono-tech flex-1 min-h-0 overflow-y-auto bg-[var(--bg-canvas)] px-3 py-3 text-[11.5px] leading-relaxed text-[var(--text-secondary)] select-text"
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
          ) : displayedLogs.length === 0 ? (
            <div className="py-10 text-center font-sans text-[12px] text-[var(--text-subtle)]">
              No lines match &ldquo;{searchQuery}&rdquo;.
            </div>
          ) : (
            <div
              style={{
                height: `${virtualizer.getTotalSize()}px`,
                width: "100%",
                position: "relative",
              }}
            >
              {virtualItems.map((virtualRow) => {
                const item = displayedLogs[virtualRow.index];
                if (!item) return null;
                const severityCls = getLiveLineColor(item.entry);

                return (
                  <div
                    key={virtualRow.key}
                    data-index={virtualRow.index}
                    ref={virtualizer.measureElement}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                    className="flex items-start gap-2.5 rounded px-1 py-[1px] hover:bg-white/[0.025]"
                  >
                    <span
                      style={{ minWidth: `${lineNumWidthCh}ch` }}
                      className="tabular-nums-ui shrink-0 select-none text-right text-[10px] leading-[1.8] text-[var(--text-subtle)]/60"
                    >
                      {item.lineNumber}
                    </span>
                    <span
                      className={cn(
                        "min-w-0 flex-1 whitespace-pre-wrap break-words",
                        severityCls
                      )}
                    >
                      {item.entry.line.length === 0
                        ? "\u00A0"
                        : highlightMatches(
                            item.entry.line,
                            queryLower,
                            `live-${item.lineNumber}`
                          )}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div className="flex items-center justify-between gap-2 border-t border-white/[0.07] bg-[var(--bg-sidebar)] px-4 py-3">
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            disabled={peekingScreen}
            onClick={onPeekScreen}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-45"
          >
            {peekingScreen ? (
              <PixelLoader variant="verifying" size={13} color="#7E97B8" />
            ) : (
              <Monitor className="h-3.5 w-3.5 text-[#7E97B8]" />
            )}
            <span>{peekingScreen ? "Capturing..." : "Peek PC screen"}</span>
          </motion.button>

          {isRunning ? (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={onStop}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3.5 text-[12px] font-medium text-[var(--danger-text)] transition-colors hover:bg-[var(--danger-hover)]"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>Stop run</span>
            </motion.button>
          ) : (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={onClose}
              className="inline-flex h-8 items-center rounded-lg border border-white/[0.07] bg-[var(--bg-elevated)] px-3.5 text-[12px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              Close
            </motion.button>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
