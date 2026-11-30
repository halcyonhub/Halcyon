import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  Check,
  CheckCircle2,
  Copy,
  Terminal,
  X,
  XCircle,
} from "./icons";
import { SegmentedControl } from "./SegmentedControl";
import type { GameRunResult, RunRecord } from "../lib/tauri";
import {
  GAMES,
  cn,
  formatClockTime,
  formatDuration,
  type GameId,
} from "../lib/utils";

const MAX_HIGHLIGHT_CHARS = 150_000;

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

function renderHighlightedJson(jsonText: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let keyIdx = 0;

  for (const match of jsonText.matchAll(JSON_TOKEN_REGEX)) {
    const token = match[0];
    const start = match.index ?? 0;

    if (start > lastIndex) {
      nodes.push(jsonText.slice(lastIndex, start));
    }

    if (token.startsWith('"') && match[2]) {
      // JSON key (split the trailing colon so punctuation gets its own subtle tone)
      const colonIdx = token.lastIndexOf(":");
      const keyPart = token.slice(0, colonIdx);
      const restPart = token.slice(colonIdx);
      nodes.push(
        <span key={keyIdx++} className="text-[#b8acc9]">
          {keyPart}
        </span>
      );
      nodes.push(
        <span key={keyIdx++} className="text-[var(--text-subtle)]">
          {restPart}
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
          {token}
        </span>
      );
    } else if (token === "null") {
      nodes.push(
        <span key={keyIdx++} className="italic text-[var(--text-subtle)]">
          {token}
        </span>
      );
    } else if (token === "true" || token === "false") {
      nodes.push(
        <span key={keyIdx++} className="text-[#7e97b8]">
          {token}
        </span>
      );
    } else if (/^[{}\[\],:]$/.test(token)) {
      nodes.push(
        <span key={keyIdx++} className="text-[var(--text-subtle)]/80">
          {token}
        </span>
      );
    } else {
      // Numbers
      nodes.push(
        <span key={keyIdx++} className="text-[#cf9a73]">
          {token}
        </span>
      );
    }

    lastIndex = start + token.length;
  }

  if (lastIndex < jsonText.length) {
    nodes.push(jsonText.slice(lastIndex));
  }

  return nodes;
}

export function LogViewerModal({
  title,
  path,
  content,
  loading,
  onClose,
}: LogViewerModalProps) {
  const [viewMode, setViewMode] = useState<"summary" | "raw">("summary");
  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);

  const { run, prettyJson } = useMemo(() => tryParseRunLog(content), [content]);
  const showRaw = !run || viewMode === "raw";
  const highlightedNodes = useMemo(() => {
    if (
      !showRaw ||
      !prettyJson ||
      prettyJson.length > MAX_HIGHLIGHT_CHARS
    ) {
      return null;
    }
    return renderHighlightedJson(prettyJson);
  }, [showRaw, prettyJson]);

  useEffect(() => {
    setViewMode("summary");
    setCopied(false);
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = null;
    }
  }, [path, title]);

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
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const totalSec = run
    ? run.results.reduce((acc, r) => acc + (r.duration_sec ?? 0), 0)
    : 0;
  const passedCount = run
    ? run.results.filter((r) => r.status === "success").length
    : 0;
  const allOk = run
    ? run.exit_code === 0 && passedCount === run.results.length
    : false;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-enter surface-card relative flex max-h-[84vh] max-w-[820px] w-full flex-col overflow-hidden rounded-2xl shadow-[0_24px_60px_rgba(0,0,0,0.6)]"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-4 py-3">
          <div className="min-w-0 flex items-center gap-2.5">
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

          <div className="flex items-center gap-2 shrink-0">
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
            <button
              type="button"
              disabled={loading || !content}
              onClick={handleCopy}
              className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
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
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close log viewer"
              className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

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
        ) : (
          <div className="flex-1 overflow-auto bg-[var(--bg-canvas)]">
            {/* Human-readable Run Summary Header */}
            {run && viewMode === "summary" && (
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
                      <span className="font-mono-tech rounded bg-[#2b1a1d] px-1.5 py-0.5 text-[10.5px] text-[#eba5ad]">
                        exit {run.exit_code}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-[11.5px] text-[var(--text-muted)]">
                    <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                      {formatDuration(totalSec)}
                    </span>
                    {run.timestamp && (
                      <span className="font-mono-tech text-[11px] text-[var(--text-subtle)]">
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
            )}

            {/* Syntax-highlighted JSON or plain log body (mounted only when in raw mode or non-summary log) */}
            {showRaw &&
              (highlightedNodes ? (
                <div className="p-4">
                  <pre className="font-mono-tech m-0 text-[11.5px] leading-[1.6] text-[var(--text-secondary)] whitespace-pre-wrap break-words select-text">
                    {highlightedNodes}
                  </pre>
                </div>
              ) : (
                <pre className="font-mono-tech m-0 p-4 text-[11.5px] leading-relaxed text-[var(--text-secondary)] whitespace-pre-wrap break-words select-text">
                  {prettyJson ?? (content || "(Empty log file)")}
                </pre>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}
