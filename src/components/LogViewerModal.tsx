import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { motion } from "motion/react";
import { toast } from "sonner";
import {
  Check,
  CheckCircle2,
  Copy,
  Search,
  Terminal,
  X,
  XCircle,
} from "./icons";
import { SegmentedControl } from "./SegmentedControl";
import { gentleEase, snappySpring } from "../lib/motion";
import type { GameRunResult, RunRecord } from "../lib/tauri";
import {
  GAMES,
  cn,
  formatClockTime,
  formatDuration,
  type GameId,
} from "../lib/utils";

interface LogViewerModalProps {
  title: string;
  path: string;
  content: string;
  loading: boolean;
  onClose: () => void;
}

interface ParsedRunLog {
  mode: string | null;
  timestamp: string | null;
  exit_code: number | null;
  results: GameRunResult[];
}

interface LogLineEntry {
  lineNumber: number;
  text: string;
}

function tryParseRunLog(raw: string): {
  run: ParsedRunLog | null;
  prettyJson: string | null;
} {
  const trimmed = raw.trim();
  if (!trimmed || (!trimmed.startsWith("{") && !trimmed.startsWith("["))) {
    return { run: null, prettyJson: null };
  }
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const prettyJson = JSON.stringify(parsed, null, 2);
    if (
      parsed &&
      typeof parsed === "object" &&
      !Array.isArray(parsed) &&
      Array.isArray((parsed as Partial<RunRecord>).results)
    ) {
      const rec = parsed as Partial<RunRecord>;
      return {
        run: {
          mode: typeof rec.mode === "string" ? rec.mode : null,
          timestamp: typeof rec.timestamp === "string" ? rec.timestamp : null,
          exit_code: typeof rec.exit_code === "number" ? rec.exit_code : null,
          results: rec.results ?? [],
        },
        prettyJson,
      };
    }
    return { run: null, prettyJson };
  } catch {
    return { run: null, prettyJson: null };
  }
}

const JSON_TOKEN_REGEX =
  /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[{}\[\],:])/g;

function highlightMatches(text: string, queryLower: string, keyPrefix: string): ReactNode {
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

function renderHighlightedJsonLine(lineText: string, queryLower: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let keyIdx = 0;

  for (const match of lineText.matchAll(JSON_TOKEN_REGEX)) {
    const token = match[0];
    const start = match.index ?? 0;

    if (start > lastIndex) {
      const gap = lineText.slice(lastIndex, start);
      nodes.push(highlightMatches(gap, queryLower, `g-${keyIdx++}`));
    }

    if (token.startsWith('"') && match[2]) {
      const colonIdx = token.lastIndexOf(":");
      const keyPart = token.slice(0, colonIdx);
      const restPart = token.slice(colonIdx);
      nodes.push(
        <span key={keyIdx++} className="text-[#b8acc9]">
          {highlightMatches(keyPart, queryLower, `k-${keyIdx}`)}
        </span>
      );
      nodes.push(
        <span key={keyIdx++} className="text-[var(--text-subtle)]">
          {highlightMatches(restPart, queryLower, `c-${keyIdx}`)}
        </span>
      );
    } else if (token.startsWith('"')) {
      const inner = token.slice(1, -1).toLowerCase();
      const cls =
        inner === "success" || inner === "completed" || inner === "ok"
          ? "text-[#82be90]"
          : inner === "failed" || inner === "error" || inner === "timeout"
          ? "text-[#eba5ad]"
          : "text-[#d4ba8b]";
      nodes.push(
        <span key={keyIdx++} className={cls}>
          {highlightMatches(token, queryLower, `s-${keyIdx}`)}
        </span>
      );
    } else if (token === "null") {
      nodes.push(
        <span key={keyIdx++} className="italic text-[var(--text-subtle)]">
          {highlightMatches(token, queryLower, `n-${keyIdx}`)}
        </span>
      );
    } else if (token === "true" || token === "false") {
      nodes.push(
        <span key={keyIdx++} className="text-[#7e97b8]">
          {highlightMatches(token, queryLower, `b-${keyIdx}`)}
        </span>
      );
    } else if (/^[{}\[\],:]$/.test(token)) {
      nodes.push(
        <span key={keyIdx++} className="text-[var(--text-subtle)]/80">
          {token}
        </span>
      );
    } else {
      nodes.push(
        <span key={keyIdx++} className="text-[#cf9a73]">
          {highlightMatches(token, queryLower, `d-${keyIdx}`)}
        </span>
      );
    }

    lastIndex = start + token.length;
  }

  if (lastIndex < lineText.length) {
    nodes.push(highlightMatches(lineText.slice(lastIndex), queryLower, `t-${keyIdx++}`));
  }

  return nodes;
}

function getLogLineSeverityClass(line: string): string {
  if (/\b(error|fatal|exception|traceback|failed|stderr|panic)\b/i.test(line)) {
    return "text-[#eba5ad]";
  }
  if (/\b(warn|warning|timeout|retry|retrying)\b/i.test(line)) {
    return "text-[#d6b46a]";
  }
  if (/\b(success|succeeded|completed|passed|done)\b/i.test(line)) {
    return "text-[#82be90]";
  }
  return "text-[var(--text-secondary)]";
}

export function LogViewerModal({
  title,
  path,
  content,
  loading,
  onClose,
}: LogViewerModalProps) {
  const [viewMode, setViewMode] = useState<"summary" | "raw">("summary");
  const [searchQuery, setSearchQuery] = useState("");
  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const { run, prettyJson } = useMemo(() => tryParseRunLog(content), [content]);
  const showRaw = !run || viewMode === "raw";
  const isJsonLog = Boolean(prettyJson);

  const allLines = useMemo<LogLineEntry[]>(() => {
    const source = prettyJson ?? content;
    if (!source) return [];
    const split = source.replace(/\r\n/g, "\n").split("\n");
    return split.map((text, idx) => ({
      lineNumber: idx + 1,
      text,
    }));
  }, [prettyJson, content]);

  const queryLower = searchQuery.trim().toLowerCase();

  const displayedLines = useMemo<LogLineEntry[]>(() => {
    if (!queryLower) return allLines;
    return allLines.filter((entry) =>
      entry.text.toLowerCase().includes(queryLower)
    );
  }, [allLines, queryLower]);

  const lineNumWidthCh = useMemo(() => {
    const digits = String(Math.max(allLines.length, 1)).length;
    return Math.max(digits, 2);
  }, [allLines.length]);

  const virtualizer = useVirtualizer({
    count: showRaw ? displayedLines.length : 0,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => 20,
    overscan: 20,
    measureElement: (el) => el.getBoundingClientRect().height,
  });

  useEffect(() => {
    setViewMode("summary");
    setSearchQuery("");
    setCopied(false);
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = null;
    }
  }, [path, title]);

  useEffect(() => {
    if (showRaw && scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [showRaw, queryLower, path]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        copiedTimerRef.current = null;
        setCopied(false);
      }, 1800);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };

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
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f" && showRaw) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, searchQuery, showRaw]);

  const totalSec = run
    ? run.results.reduce((acc, r) => acc + (r.duration_sec ?? 0), 0)
    : 0;
  const passedCount = run
    ? run.results.filter((r) => r.status === "success").length
    : 0;
  const allOk = run
    ? run.exit_code === 0 && passedCount === run.results.length
    : false;

  const virtualItems = virtualizer.getVirtualItems();

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16, ease: gentleEase }}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 4 }}
        transition={snappySpring}
        onClick={(e) => e.stopPropagation()}
        className="surface-card relative flex max-h-[84vh] max-w-[820px] w-full flex-col overflow-hidden rounded-2xl border border-white/[0.07] shadow-[var(--shadow-modal)]"
      >
        {/* Modal Header */}
        <div className="surface-dot-grid relative flex items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-3">
          <div className="relative z-10 min-w-0 flex items-center gap-2.5">
            <Terminal className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                {title}
              </div>
              <div className="font-mono-tech mt-0.5 text-[11px] text-[var(--text-subtle)] truncate">
                {path}
              </div>
            </div>
          </div>

          <div className="relative z-10 flex items-center gap-2 shrink-0">
            {run && !loading && (
              <SegmentedControl
                size="sm"
                value={viewMode}
                onChange={setViewMode}
                options={[
                  { id: "summary", label: "Summary" },
                  { id: "raw", label: "Raw JSON" },
                ]}
              />
            )}
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              disabled={loading || !content}
              onClick={handleCopy}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/[0.07] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-[#82be90]" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>Copy</span>
                </>
              )}
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={onClose}
              aria-label="Close log viewer"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </motion.button>
          </div>
        </div>

        {/* Search / filter bar for raw log view */}
        {!loading && showRaw && allLines.length > 0 && (
          <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/70 px-4 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter log lines... (Ctrl+F)"
              className="w-full bg-transparent text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  searchInputRef.current?.focus();
                }}
                aria-label="Clear log filter"
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--text-subtle)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
              >
                <X className="h-3 w-3" />
              </button>
            )}
            <span className="tabular-nums-ui shrink-0 text-[11px] text-[var(--text-subtle)]">
              {queryLower
                ? `${displayedLines.length.toLocaleString()} / ${allLines.length.toLocaleString()} lines`
                : `${allLines.length.toLocaleString()} lines`}
            </span>
          </div>
        )}

        {/* Body */}
        {loading ? (
          <div className="flex-1 p-4 space-y-2.5 bg-[var(--bg-canvas)]">
            {[82, 65, 91, 54, 78, 88, 60].map((w, i) => (
              <div
                key={i}
                className="skeleton-box h-3 rounded"
                style={{ width: `${w}%` }}
              />
            ))}
          </div>
        ) : !showRaw && run ? (
          <div className="flex-1 min-h-0 overflow-auto bg-[var(--bg-canvas)]">
            {/* Human-readable Run Summary Header */}
            <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/65">
              {/* Overall run strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-2.5 text-[12px]">
                <div className="flex flex-wrap items-center gap-2">
                  {allOk ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#82be90]" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 text-[#d6b46a]" />
                  )}
                  <span className="font-medium text-[var(--text-primary)]">
                    {run.mode ? `${run.mode} run` : "Daily run"}
                  </span>
                  <span className="text-[var(--text-subtle)]">·</span>
                  <span className="tabular-nums-ui text-[var(--text-muted)]">
                    {passedCount}/{run.results.length} completed
                  </span>
                  {run.exit_code !== null && run.exit_code !== 0 && (
                    <span className="status-pill-subtle font-mono-tech tabular-nums-ui border-[#eba5ad]/25 bg-[#2b1a1d] text-[10.5px] text-[#eba5ad]">
                      exit {run.exit_code}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 text-[11.5px] text-[var(--text-muted)]">
                  <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                    {formatDuration(totalSec)}
                  </span>
                  {run.timestamp && (
                    <span className="font-mono-tech tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                      {formatClockTime(run.timestamp)}
                    </span>
                  )}
                </div>
              </div>

              {/* Per-game breakdown rows */}
              {run.results.length > 0 && (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {run.results.map((r, idx) => {
                    const gameMeta =
                      r.game in GAMES ? GAMES[r.game as GameId] : null;
                    const isOk = r.status === "success";
                    return (
                      <div
                        key={`${r.game}-${idx}`}
                        className="flex items-start justify-between gap-4 px-4 py-2.5 text-[12.5px]"
                      >
                        <div className="min-w-0 flex items-start gap-2.5">
                          <span
                            className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                            style={{
                              backgroundColor:
                                gameMeta?.accent ??
                                (isOk ? "#82be90" : "#eba5ad"),
                            }}
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-[var(--text-primary)]">
                                {gameMeta?.name ?? r.display_name ?? r.game}
                              </span>
                              <span
                                className={cn(
                                  "text-[11px]",
                                  isOk ? "text-[#82be90]" : "text-[#eba5ad]"
                                )}
                              >
                                {isOk ? "Completed" : r.status}
                              </span>
                            </div>
                            {r.error && (
                              <div className="mt-0.5 text-[11.5px] text-[#eba5ad] break-words">
                                {r.error}
                              </div>
                            )}
                            {r.cleaned_procs && (
                              <div className="font-mono-tech mt-0.5 text-[10.5px] text-[var(--text-subtle)] truncate">
                                Cleaned: {r.cleaned_procs}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="tabular-nums-ui shrink-0 text-[12px] text-[var(--text-secondary)]">
                          {formatDuration(r.duration_sec)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div
            ref={scrollContainerRef}
            className="font-mono-tech flex-1 min-h-0 overflow-y-auto bg-[var(--bg-canvas)] px-3 py-3 text-[11.5px] leading-[1.6] text-[var(--text-secondary)] select-text"
          >
            {allLines.length === 0 ? (
              <div className="px-2 py-4 text-[var(--text-subtle)]">
                (Empty log file)
              </div>
            ) : displayedLines.length === 0 ? (
              <div className="py-10 text-center font-sans text-[12px] text-[var(--text-subtle)]">
                No log lines match &ldquo;{searchQuery}&rdquo;.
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
                  const entry = displayedLines[virtualRow.index];
                  if (!entry) return null;
                  const severityCls = isJsonLog
                    ? "text-[var(--text-secondary)]"
                    : getLogLineSeverityClass(entry.text);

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
                      className="flex items-start gap-3 rounded px-1 hover:bg-white/[0.025]"
                    >
                      <span
                        style={{ minWidth: `${lineNumWidthCh}ch` }}
                        className="tabular-nums-ui shrink-0 select-none text-right text-[10.5px] leading-[1.75] text-[var(--text-subtle)]/65"
                      >
                        {entry.lineNumber}
                      </span>
                      <span
                        className={cn(
                          "min-w-0 flex-1 whitespace-pre-wrap break-words",
                          severityCls
                        )}
                      >
                        {entry.text.length === 0
                          ? "\u00A0"
                          : isJsonLog
                          ? renderHighlightedJsonLine(entry.text, queryLower)
                          : highlightMatches(
                              entry.text,
                              queryLower,
                              `l-${entry.lineNumber}`
                            )}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}
