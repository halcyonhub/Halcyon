import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { motion } from "motion/react";
import { toast } from "sonner";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownCircle,
  Check,
  CheckCircle2,
  Clipboard,
  Copy,
  Download,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Terminal,
  X,
  XCircle,
} from "./icons";
import { SegmentedControl } from "./SegmentedControl";
import { gentleEase, snappySpring } from "../lib/motion";
import {
  exportLogTextToFile,
  type GameRunResult,
  type LogSession,
  type RunRecord,
} from "../lib/tauri";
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
  gameId?: GameId;
  sessions?: LogSession[];
  initialSessionId?: string;
  onClose: () => void;
}

interface ParsedRunLog {
  mode: string | null;
  timestamp: string | null;
  exit_code: number | null;
  results: GameRunResult[];
}

type LineSeverity = "error" | "warning" | "success" | "normal";
type SeverityFilter = "all" | "errors" | "warnings";
type SessionViewTab = "bot-log" | "summary" | "raw-json";
type RailFilter = "all" | "errors";

interface LogLineEntry {
  lineNumber: number;
  text: string;
  severity: LineSeverity;
}

interface SessionStatusInfo {
  kind: "passed" | "failed" | "warning" | "unknown";
  label: "Passed" | "Failed" | "Warning" | "Unknown";
  pillClass: string;
  dotColor: string;
}

const SESSION_DAY_MONTH_FMT = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});

const JSON_TOKEN_REGEX =
  /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[{}\[\],:])/g;

function formatSessionDateTime(iso?: string | null): string {
  if (!iso) return "Unknown time";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const datePart = SESSION_DAY_MONTH_FMT.format(date);
  const rawHours = date.getHours();
  const suffix = rawHours >= 12 ? "pm" : "am";
  const hour12 = rawHours % 12 || 12;
  const mins = String(date.getMinutes()).padStart(2, "0");
  return `${datePart} · ${hour12}:${mins} ${suffix}`;
}

function formatSessionDuration(seconds?: number | null): string {
  if (seconds == null || Number.isNaN(seconds) || seconds < 0) return "—";
  if (seconds < 60) {
    const rounded1 = Math.round(seconds * 10) / 10;
    return Number.isInteger(rounded1)
      ? `${rounded1}s`
      : `${rounded1.toFixed(1)}s`;
  }
  return formatDuration(seconds);
}

function formatFilenameTimestamp(iso?: string | null): string {
  const parsed = iso ? new Date(iso) : new Date();
  const safe = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${safe.getFullYear()}${pad(safe.getMonth() + 1)}${pad(safe.getDate())}-${pad(safe.getHours())}${pad(safe.getMinutes())}${pad(safe.getSeconds())}`;
}

function sanitizeSensitivePaths(text: string): string {
  return text
    .replace(/([A-Za-z]:\\\\Users\\\\)([^\\/\s"'`<>|]+)/gi, "$1<user>")
    .replace(/([A-Za-z]:\\Users\\)([^\\/\s"'`<>|]+)/gi, "$1<user>")
    .replace(/([A-Za-z]:\/Users\/)([^\\/\s"'`<>|]+)/gi, "$1<user>");
}

function resolveGameDisplay(game: string): {
  name: string;
  shortName: string;
  botName: string | null;
  accent: string;
} {
  if (game in GAMES) {
    const meta = GAMES[game as GameId];
    return {
      name: meta.name,
      shortName: meta.shortName,
      botName: meta.botName,
      accent: meta.accent,
    };
  }
  if (game.toLowerCase() === "all") {
    return {
      name: "All games",
      shortName: "All",
      botName: "Runner",
      accent: "var(--tone-info)",
    };
  }
  return {
    name: game || "Run",
    shortName: game || "Run",
    botName: null,
    accent: "var(--tone-info)",
  };
}

function getSessionStatusInfo(session: LogSession): SessionStatusInfo {
  const statusLower = (session.status || "").trim().toLowerCase();
  const nonZeroExit = session.exit_code != null && session.exit_code !== 0;

  if (
    nonZeroExit ||
    statusLower === "failed" ||
    statusLower === "error" ||
    statusLower === "timeout" ||
    statusLower === "crashed" ||
    statusLower === "aborted" ||
    statusLower === "cancelled"
  ) {
    return {
      kind: "failed",
      label: "Failed",
      pillClass:
        "border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--tone-error)]",
      dotColor: "var(--tone-error)",
    };
  }

  if (
    statusLower === "warning" ||
    statusLower === "warn" ||
    statusLower === "partial" ||
    Boolean(session.stale_bot_log_notice && statusLower !== "success")
  ) {
    return {
      kind: "warning",
      label: "Warning",
      pillClass:
        "border-[var(--tone-warning)]/25 bg-[var(--tone-warning)]/10 text-[var(--tone-warning)]",
      dotColor: "var(--tone-warning)",
    };
  }

  if (
    statusLower === "success" ||
    statusLower === "completed" ||
    statusLower === "ok" ||
    statusLower === "passed"
  ) {
    return {
      kind: "passed",
      label: "Passed",
      pillClass:
        "border-[var(--tone-success)]/25 bg-[var(--tone-success)]/10 text-[var(--tone-success)]",
      dotColor: "var(--tone-success)",
    };
  }

  return {
    kind: "unknown",
    label: "Unknown",
    pillClass:
      "border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-muted)]",
    dotColor: "var(--text-subtle)",
  };
}

function sessionHasIssues(session: LogSession): boolean {
  const info = getSessionStatusInfo(session);
  return (
    info.kind === "failed" ||
    info.kind === "warning" ||
    session.error_count > 0 ||
    Boolean(session.stale_bot_log_notice)
  );
}

function classifyLogLineSeverity(line: string): LineSeverity {
  const trimmed = line.trim();
  if (!trimmed) return "normal";
  const upper = trimmed.toUpperCase();

  if (
    upper.includes("[ERR]") ||
    upper.includes("[ERROR]") ||
    upper.includes("[FTL]") ||
    upper.includes("[FATAL]") ||
    upper.includes("[CRITICAL]") ||
    upper.includes("| ERROR") ||
    upper.includes("| CRITICAL") ||
    upper.includes(" - ERROR -") ||
    upper.includes(" - CRITICAL -") ||
    upper.includes("ERROR |") ||
    upper.includes("UNHANDLED EXCEPTION") ||
    /^(?:traceback \(most recent call last\):|error:|exception:|runtimeerror:|valueerror:|filenotfounderror:|oserror:)/i.test(
      trimmed
    )
  ) {
    return "error";
  }

  const benignErrorCount = /\b(?:0|no)\s+errors?\b/i.test(trimmed);
  if (
    !benignErrorCount &&
    /\b(error|fatal|exception|traceback|failed|stderr|panic)\b/i.test(trimmed)
  ) {
    return "error";
  }

  if (
    upper.includes("[WRN]") ||
    upper.includes("[WARN]") ||
    upper.includes("[WARNING]") ||
    upper.includes("| WARNING") ||
    upper.includes("| WARN") ||
    upper.includes(" - WARNING -") ||
    upper.includes("WARNING |") ||
    /\b(warn|warning|timeout|retry|retrying)\b/i.test(trimmed)
  ) {
    return "warning";
  }

  if (/\b(success|succeeded|completed|passed|done)\b/i.test(trimmed)) {
    return "success";
  }

  return "normal";
}

function severityTextClass(severity: LineSeverity): string {
  switch (severity) {
    case "error":
      return "text-[var(--tone-error)]";
    case "warning":
      return "text-[var(--tone-warning)]";
    case "success":
      return "text-[var(--tone-success)]";
    default:
      return "text-[var(--text-secondary)]";
  }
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

function extractContextClusters(lines: string[], contextRadius = 4): string[] {
  const matchIndices: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const sev = classifyLogLineSeverity(lines[i]);
    if (sev === "error" || sev === "warning") {
      matchIndices.push(i);
    }
  }
  if (matchIndices.length === 0) return [];

  const ranges: Array<[number, number]> = [];
  for (const idx of matchIndices) {
    const start = Math.max(0, idx - contextRadius);
    const end = Math.min(lines.length - 1, idx + contextRadius);
    const last = ranges[ranges.length - 1];
    if (last && start <= last[1] + 1) {
      last[1] = Math.max(last[1], end);
    } else {
      ranges.push([start, end]);
    }
  }

  const MAX_CLUSTERS = 16;
  const selectedRanges =
    ranges.length <= MAX_CLUSTERS
      ? ranges
      : [
          ...ranges.slice(0, 10),
          ...ranges.slice(ranges.length - 6),
        ];

  const blocks: string[] = [];
  let omittedInserted = false;
  for (let rIdx = 0; rIdx < selectedRanges.length; rIdx++) {
    if (ranges.length > MAX_CLUSTERS && rIdx === 10 && !omittedInserted) {
      omittedInserted = true;
      blocks.push(
        `... (${ranges.length - MAX_CLUSTERS} additional error/warning clusters omitted) ...`
      );
    }
    const [start, end] = selectedRanges[rIdx];
    const chunk: string[] = [];
    for (let i = start; i <= end; i++) {
      chunk.push(`L${i + 1}: ${sanitizeSensitivePaths(lines[i])}`);
    }
    blocks.push(chunk.join("\n"));
  }
  return blocks;
}

function buildSessionMarkdownSection(session: LogSession): string {
  const game = resolveGameDisplay(session.game);
  const statusInfo = getSessionStatusInfo(session);
  const lines: string[] = [];

  lines.push(
    `### ${game.name}${game.botName ? ` (${game.botName})` : ""} — ${statusInfo.label}`
  );
  lines.push(`- **Started:** ${formatSessionDateTime(session.started_at)} (\`${session.started_at}\`)`);
  lines.push(`- **Duration:** ${formatSessionDuration(session.duration_sec)}`);
  lines.push(`- **Status:** ${statusInfo.label} (\`${session.status || "unknown"}\`)`);
  if (session.exit_code != null) {
    lines.push(`- **Exit code:** \`${session.exit_code}\``);
  }
  if (session.source_path) {
    lines.push(`- **Source:** \`${sanitizeSensitivePaths(session.source_path)}\``);
  }
  lines.push(
    `- **Log stats:** ${session.line_count.toLocaleString()} lines · ${session.error_count} error(s) · ${session.warning_count} warning(s)`
  );

  if (session.stale_bot_log_notice) {
    lines.push("");
    lines.push(`> **Notice:** ${sanitizeSensitivePaths(session.stale_bot_log_notice)}`);
  }

  const runErrors: string[] = [];
  if (session.error_summary) {
    runErrors.push(sanitizeSensitivePaths(session.error_summary));
  }
  if (session.run_record) {
    for (const res of session.run_record.results) {
      if (res.error) {
        const clean = sanitizeSensitivePaths(res.error);
        if (!runErrors.includes(clean)) {
          const g = resolveGameDisplay(res.game);
          runErrors.push(`${g.name}: ${clean}`);
        }
      }
    }
  }
  if (runErrors.length > 0) {
    lines.push("");
    lines.push("**Run error summary:**");
    for (const err of runErrors) {
      lines.push(`- ${err}`);
    }
  }

  const contentLines = session.content
    ? session.content.replace(/\r\n/g, "\n").split("\n")
    : [];
  const clusters = extractContextClusters(contentLines, 4);
  if (clusters.length > 0) {
    lines.push("");
    lines.push("**Error & warning context (±4 lines):**");
    lines.push("```log");
    lines.push(clusters.join("\n---\n"));
    lines.push("```");
  } else if (contentLines.length > 0) {
    const tailCount = Math.min(20, contentLines.length);
    const startIdx = contentLines.length - tailCount;
    lines.push("");
    lines.push(`**Log tail (last ${tailCount} lines):**`);
    lines.push("```log");
    for (let i = startIdx; i < contentLines.length; i++) {
      lines.push(`L${i + 1}: ${sanitizeSensitivePaths(contentLines[i])}`);
    }
    lines.push("```");
  }

  return lines.join("\n");
}

function buildTroubleshootingReport(
  targetSessions: LogSession[],
  fallback?: {
    title: string;
    path: string;
    content: string;
    run: ParsedRunLog | null;
  }
): string {
  const parts: string[] = ["## Halcyon Troubleshooting Report", ""];

  if (targetSessions.length > 0) {
    parts.push(
      targetSessions.map((s) => buildSessionMarkdownSection(s)).join("\n\n---\n\n")
    );
    return parts.join("\n");
  }

  if (fallback) {
    parts.push(`### ${fallback.title}`);
    if (fallback.path) {
      parts.push(`- **Source:** \`${sanitizeSensitivePaths(fallback.path)}\``);
    }
    if (fallback.run) {
      if (fallback.run.timestamp) {
        parts.push(`- **Timestamp:** ${formatSessionDateTime(fallback.run.timestamp)}`);
      }
      if (fallback.run.exit_code != null) {
        parts.push(`- **Exit code:** \`${fallback.run.exit_code}\``);
      }
      for (const r of fallback.run.results) {
        const g = resolveGameDisplay(r.game);
        parts.push(
          `- **${g.name}:** ${r.status} (${formatSessionDuration(r.duration_sec)})${
            r.error ? ` — ${sanitizeSensitivePaths(r.error)}` : ""
          }`
        );
      }
    }
    const rawLines = fallback.content
      ? fallback.content.replace(/\r\n/g, "\n").split("\n")
      : [];
    const clusters = extractContextClusters(rawLines, 4);
    if (clusters.length > 0) {
      parts.push("");
      parts.push("**Error & warning context (±4 lines):**");
      parts.push("```log");
      parts.push(clusters.join("\n---\n"));
      parts.push("```");
    } else if (rawLines.length > 0) {
      const tailCount = Math.min(20, rawLines.length);
      const startIdx = rawLines.length - tailCount;
      parts.push("");
      parts.push(`**Log tail (last ${tailCount} lines):**`);
      parts.push("```log");
      for (let i = startIdx; i < rawLines.length; i++) {
        parts.push(`L${i + 1}: ${sanitizeSensitivePaths(rawLines[i])}`);
      }
      parts.push("```");
    }
  }

  return parts.join("\n");
}

function combineSessionsPlainText(targetSessions: LogSession[]): string {
  return targetSessions
    .map((s) => {
      const game = resolveGameDisplay(s.game);
      const statusInfo = getSessionStatusInfo(s);
      const header = [
        `===== ${game.name}${game.botName ? ` (${game.botName})` : ""} · ${formatSessionDateTime(s.started_at)} · ${statusInfo.label}${s.exit_code != null ? ` (exit ${s.exit_code})` : ""} =====`,
        s.source_path ? `Source: ${s.source_path}` : null,
        s.stale_bot_log_notice ? `Notice: ${s.stale_bot_log_notice}` : null,
      ]
        .filter(Boolean)
        .join("\n");
      return `${header}\n${s.content}`;
    })
    .join("\n\n");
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
        className="rounded-[2px] bg-[var(--tone-warning)]/30 px-[1px] text-[var(--text-primary)]"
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

function renderHighlightedJsonLine(
  lineText: string,
  queryLower: string
): ReactNode[] {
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
          ? "text-[var(--tone-success)]"
          : inner === "failed" || inner === "error" || inner === "timeout"
          ? "text-[var(--tone-error)]"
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
        <span key={keyIdx++} className="text-[var(--tone-info)]">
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
    nodes.push(
      highlightMatches(lineText.slice(lastIndex), queryLower, `t-${keyIdx++}`)
    );
  }

  return nodes;
}

function RunSummaryBody({ run }: { run: ParsedRunLog }) {
  const totalSec = run.results.reduce(
    (acc, r) => acc + (r.duration_sec ?? 0),
    0
  );
  const passedCount = run.results.filter((r) => r.status === "success").length;
  const allOk = run.exit_code === 0 && passedCount === run.results.length;

  return (
    <div className="flex-1 min-h-0 overflow-auto bg-[var(--bg-canvas)]">
      <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/65">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-2.5 text-[12px]">
          <div className="flex flex-wrap items-center gap-2">
            {allOk ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-[var(--tone-success)]" />
            ) : (
              <XCircle className="h-3.5 w-3.5 text-[var(--tone-warning)]" />
            )}
            <span className="font-medium text-[var(--text-primary)]">
              {run.mode ? `${run.mode} run` : "Daily run"}
            </span>
            <span className="text-[var(--text-subtle)]">·</span>
            <span className="tabular-nums-ui text-[var(--text-muted)]">
              {passedCount}/{run.results.length} completed
            </span>
            {run.exit_code !== null && run.exit_code !== 0 && (
              <span className="status-pill-subtle font-mono-tech tabular-nums-ui border-[var(--danger-border)] bg-[var(--danger-bg)] text-[10.5px] text-[var(--tone-error)]">
                exit {run.exit_code}
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 text-[11.5px] text-[var(--text-muted)]">
            <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
              {formatSessionDuration(totalSec)}
            </span>
            {run.timestamp && (
              <span className="font-mono-tech tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                {formatClockTime(run.timestamp)}
              </span>
            )}
          </div>
        </div>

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
                          (isOk
                            ? "var(--tone-success)"
                            : "var(--tone-error)"),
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
                            isOk
                              ? "text-[var(--tone-success)]"
                              : "text-[var(--tone-error)]"
                          )}
                        >
                          {isOk ? "Completed" : r.status}
                        </span>
                        {r.exit_code != null && r.exit_code !== 0 && (
                          <span className="font-mono-tech tabular-nums-ui rounded border border-[var(--danger-border)] bg-[var(--danger-bg)] px-1.5 py-0.5 text-[10px] text-[var(--tone-error)]">
                            exit {r.exit_code}
                          </span>
                        )}
                      </div>
                      {r.error && (
                        <div className="mt-0.5 text-[11.5px] text-[var(--tone-error)] break-words">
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
                    {formatSessionDuration(r.duration_sec)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export function LogViewerModal({
  title,
  path,
  content,
  loading,
  gameId,
  sessions,
  initialSessionId,
  onClose,
}: LogViewerModalProps) {
  const sessionList = useMemo(() => sessions ?? [], [sessions]);
  const hasSessions = sessionList.length > 0;

  const [railOpen, setRailOpen] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 820 : true
  );
  const [railFilter, setRailFilter] = useState<RailFilter>("all");
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedSessionIds, setSelectedSessionIds] = useState<Set<string>>(
    () => new Set()
  );

  const [activeSessionId, setActiveSessionId] = useState<string | null>(
    () => initialSessionId ?? sessionList[0]?.id ?? null
  );
  const [viewMode, setViewMode] = useState<SessionViewTab>("bot-log");
  const [searchQuery, setSearchQuery] = useState("");
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>("all");
  const [selectionAnchor, setSelectionAnchor] = useState<number | null>(null);
  const [selectionRange, setSelectionRange] = useState<{
    start: number;
    end: number;
  } | null>(null);
  const [flashLineNumber, setFlashLineNumber] = useState<number | null>(null);
  const [copiedAction, setCopiedAction] = useState<
    "summary" | "run" | "selection" | null
  >(null);
  const [exporting, setExporting] = useState(false);

  const copiedTimerRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const pendingJumpToErrorRef = useRef(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Sync activeSessionId when sessions load or initialSessionId changes
  useEffect(() => {
    if (sessionList.length === 0) {
      setActiveSessionId(null);
      return;
    }
    if (
      initialSessionId &&
      sessionList.some((s) => s.id === initialSessionId)
    ) {
      setActiveSessionId(initialSessionId);
      return;
    }
    setActiveSessionId((prev) =>
      prev && sessionList.some((s) => s.id === prev) ? prev : sessionList[0].id
    );
  }, [sessionList, initialSessionId]);

  const activeSession = useMemo<LogSession | null>(() => {
    if (!hasSessions) return null;
    return (
      sessionList.find((s) => s.id === activeSessionId) ??
      sessionList[0] ??
      null
    );
  }, [hasSessions, sessionList, activeSessionId]);

  const errorSessionCount = useMemo(
    () => sessionList.filter(sessionHasIssues).length,
    [sessionList]
  );

  const visibleSessions = useMemo(() => {
    if (railFilter === "errors") {
      return sessionList.filter(sessionHasIssues);
    }
    return sessionList;
  }, [sessionList, railFilter]);

  const selectedSessionsOrdered = useMemo(() => {
    if (selectedSessionIds.size === 0) return [];
    return sessionList.filter((s) => selectedSessionIds.has(s.id));
  }, [sessionList, selectedSessionIds]);

  const legacyParsed = useMemo(() => tryParseRunLog(content), [content]);

  const activeRunRecord: ParsedRunLog | null = useMemo(() => {
    if (activeSession?.run_record) {
      const rec = activeSession.run_record;
      return {
        mode: rec.mode ?? null,
        timestamp: rec.timestamp ?? null,
        exit_code: rec.exit_code ?? null,
        results: rec.results ?? [],
      };
    }
    return !hasSessions ? legacyParsed.run : null;
  }, [activeSession, hasSessions, legacyParsed.run]);

  const activeRawJson = useMemo<string | null>(() => {
    if (activeSession?.run_record) {
      return JSON.stringify(activeSession.run_record, null, 2);
    }
    return !hasSessions ? legacyParsed.prettyJson : null;
  }, [activeSession, hasSessions, legacyParsed.prettyJson]);

  // Reset view/selection when modal payload changes
  useEffect(() => {
    setSearchQuery("");
    setSeverityFilter("all");
    setSelectionAnchor(null);
    setSelectionRange(null);
    setFlashLineNumber(null);
    setSelectedSessionIds(new Set());
    setMultiSelectMode(false);
    setRailFilter("all");
    if (hasSessions) {
      setViewMode("bot-log");
    } else if (legacyParsed.run) {
      setViewMode("summary");
    } else {
      setViewMode("bot-log");
    }
  }, [title, path, hasSessions, legacyParsed.run]);

  // Reset per-session search/selection when switching sessions
  const activeSessionIdVal = activeSession?.id ?? null;
  const activeSessionHasRunRecord = Boolean(activeSession?.run_record);
  useEffect(() => {
    setSelectionAnchor(null);
    setSelectionRange(null);
    setSeverityFilter("all");
    setFlashLineNumber(null);
    if (activeSessionIdVal && !activeSessionHasRunRecord) {
      setViewMode((prev) => (prev === "bot-log" ? prev : "bot-log"));
    }
  }, [activeSessionIdVal, activeSessionHasRunRecord]);

  // Effective view mode
  const effectiveViewMode: SessionViewTab = useMemo(() => {
    if (hasSessions) {
      if (!activeSession?.run_record) return "bot-log";
      return viewMode;
    }
    if (legacyParsed.run) {
      return viewMode === "raw-json" ? "raw-json" : "summary";
    }
    return "bot-log";
  }, [hasSessions, activeSession?.run_record, legacyParsed.run, viewMode]);

  const showLogList = effectiveViewMode !== "summary";
  const isJsonView =
    effectiveViewMode === "raw-json" ||
    (!hasSessions && Boolean(legacyParsed.prettyJson));

  const activeLogText = useMemo(() => {
    if (effectiveViewMode === "raw-json") {
      return activeRawJson ?? "";
    }
    if (activeSession) {
      return activeSession.content ?? "";
    }
    return legacyParsed.prettyJson ?? content;
  }, [
    effectiveViewMode,
    activeRawJson,
    activeSession,
    legacyParsed.prettyJson,
    content,
  ]);

  const { allLines, logErrorCount, logWarningCount } = useMemo(() => {
    if (!activeLogText) {
      return {
        allLines: [] as LogLineEntry[],
        logErrorCount: 0,
        logWarningCount: 0,
      };
    }
    const split = activeLogText.replace(/\r\n/g, "\n").split("\n");
    let errCount = 0;
    let warnCount = 0;
    const entries: LogLineEntry[] = split.map((text, idx) => {
      const severity = isJsonView ? "normal" : classifyLogLineSeverity(text);
      if (severity === "error") errCount += 1;
      else if (severity === "warning") warnCount += 1;
      return {
        lineNumber: idx + 1,
        text,
        severity,
      };
    });
    return {
      allLines: entries,
      logErrorCount: errCount,
      logWarningCount: warnCount,
    };
  }, [activeLogText, isJsonView]);

  const queryLower = searchQuery.trim().toLowerCase();

  const displayedLines = useMemo<LogLineEntry[]>(() => {
    let list = allLines;
    if (!isJsonView && severityFilter !== "all") {
      list = list.filter((entry) =>
        severityFilter === "errors"
          ? entry.severity === "error"
          : entry.severity === "warning"
      );
    }
    if (queryLower) {
      list = list.filter((entry) =>
        entry.text.toLowerCase().includes(queryLower)
      );
    }
    return list;
  }, [allLines, isJsonView, severityFilter, queryLower]);

  const firstErrorDisplayedIdx = useMemo(() => {
    if (isJsonView) return -1;
    return displayedLines.findIndex((entry) => entry.severity === "error");
  }, [displayedLines, isJsonView]);

  const lineNumWidthCh = useMemo(() => {
    const digits = String(Math.max(allLines.length, 1)).length;
    return Math.max(digits, 2);
  }, [allLines.length]);

  const virtualizer = useVirtualizer({
    count: showLogList ? displayedLines.length : 0,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => 20,
    overscan: 20,
    measureElement: (el) => el.getBoundingClientRect().height,
  });

  useEffect(() => {
    if (showLogList && scrollContainerRef.current && !pendingJumpToErrorRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [showLogList, queryLower, severityFilter, activeSession?.id, effectiveViewMode]);

  // Execute deferred jump-to-first-error after clearing filter/search
  useEffect(() => {
    if (!pendingJumpToErrorRef.current) return;
    if (firstErrorDisplayedIdx === -1) return;
    pendingJumpToErrorRef.current = false;
    const entry = displayedLines[firstErrorDisplayedIdx];
    virtualizer.scrollToIndex(firstErrorDisplayedIdx, { align: "center" });
    if (entry) {
      setFlashLineNumber(entry.lineNumber);
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
      flashTimerRef.current = window.setTimeout(() => {
        flashTimerRef.current = null;
        setFlashLineNumber(null);
      }, 1600);
    }
  }, [displayedLines, firstErrorDisplayedIdx, virtualizer]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
    };
  }, []);

  const flashCopied = useCallback(
    (which: "summary" | "run" | "selection") => {
      setCopiedAction(which);
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        copiedTimerRef.current = null;
        setCopiedAction(null);
      }, 1800);
    },
    []
  );

  const handleJumpToFirstError = useCallback(() => {
    if (logErrorCount === 0) return;
    if (firstErrorDisplayedIdx !== -1) {
      const entry = displayedLines[firstErrorDisplayedIdx];
      virtualizer.scrollToIndex(firstErrorDisplayedIdx, { align: "center" });
      if (entry) {
        setFlashLineNumber(entry.lineNumber);
        if (flashTimerRef.current !== null) {
          window.clearTimeout(flashTimerRef.current);
        }
        flashTimerRef.current = window.setTimeout(() => {
          flashTimerRef.current = null;
          setFlashLineNumber(null);
        }, 1600);
      }
      return;
    }
    // Error is hidden by current severity filter or search query — reset and jump
    pendingJumpToErrorRef.current = true;
    if (severityFilter === "warnings") {
      setSeverityFilter("all");
    }
    if (searchQuery) {
      setSearchQuery("");
    }
  }, [
    logErrorCount,
    firstErrorDisplayedIdx,
    displayedLines,
    virtualizer,
    severityFilter,
    searchQuery,
  ]);

  const handleLineNumberClick = useCallback(
    (lineNumber: number, shiftKey: boolean) => {
      if (shiftKey && selectionAnchor !== null) {
        const start = Math.min(selectionAnchor, lineNumber);
        const end = Math.max(selectionAnchor, lineNumber);
        setSelectionRange({ start, end });
        return;
      }
      if (
        selectionRange &&
        selectionRange.start === lineNumber &&
        selectionRange.end === lineNumber
      ) {
        setSelectionRange(null);
        setSelectionAnchor(null);
        return;
      }
      setSelectionAnchor(lineNumber);
      setSelectionRange({ start: lineNumber, end: lineNumber });
    },
    [selectionAnchor, selectionRange]
  );

  const selectedLinesText = useMemo(() => {
    if (!selectionRange || allLines.length === 0) return "";
    const startIdx = Math.max(0, selectionRange.start - 1);
    const endIdx = Math.min(allLines.length, selectionRange.end);
    return allLines
      .slice(startIdx, endIdx)
      .map((l) => l.text)
      .join("\n");
  }, [selectionRange, allLines]);

  const selectedLineCount = selectionRange
    ? selectionRange.end - selectionRange.start + 1
    : 0;

  const getPrimaryExportPayload = useCallback((): {
    text: string;
    filename: string;
    label: string;
  } => {
    if (selectionRange && selectedLinesText) {
      const gameTag = activeSession?.game || gameId || "log";
      const ts = formatFilenameTimestamp(activeSession?.started_at);
      return {
        text: selectedLinesText,
        filename: `halcyon-${gameTag}-${ts}-L${selectionRange.start}-L${selectionRange.end}.log`,
        label:
          selectionRange.start === selectionRange.end
            ? `line ${selectionRange.start}`
            : `lines ${selectionRange.start}–${selectionRange.end}`,
      };
    }

    if (selectedSessionsOrdered.length > 0) {
      const ts = formatFilenameTimestamp(
        selectedSessionsOrdered[0]?.started_at
      );
      return {
        text: combineSessionsPlainText(selectedSessionsOrdered),
        filename: `halcyon-logs-${selectedSessionsOrdered.length}-runs-${ts}.log`,
        label: `${selectedSessionsOrdered.length} selected ${
          selectedSessionsOrdered.length === 1 ? "run" : "runs"
        }`,
      };
    }

    if (activeSession) {
      const gameTag = activeSession.game || gameId || "log";
      const ts = formatFilenameTimestamp(activeSession.started_at);
      return {
        text:
          effectiveViewMode === "raw-json" && activeRawJson
            ? activeRawJson
            : activeSession.content,
        filename: `halcyon-${gameTag}-${ts}.log`,
        label: "run log",
      };
    }

    const ts = formatFilenameTimestamp(legacyParsed.run?.timestamp);
    return {
      text: content,
      filename: `halcyon-${gameId || "log"}-${ts}.log`,
      label: "log",
    };
  }, [
    selectionRange,
    selectedLinesText,
    selectedSessionsOrdered,
    activeSession,
    effectiveViewMode,
    activeRawJson,
    gameId,
    legacyParsed.run?.timestamp,
    content,
  ]);

  const handleCopySummary = useCallback(async () => {
    const targets =
      selectedSessionsOrdered.length > 0
        ? selectedSessionsOrdered
        : activeSession
        ? [activeSession]
        : [];
    const report = buildTroubleshootingReport(targets, {
      title,
      path,
      content,
      run: legacyParsed.run,
    });
    if (!report.trim()) return;
    try {
      await navigator.clipboard.writeText(report);
      flashCopied("summary");
      toast.success("Troubleshooting summary copied", {
        description:
          targets.length > 1
            ? `Markdown summary for ${targets.length} runs (paths sanitized).`
            : "Markdown summary with error context copied (paths sanitized).",
      });
    } catch {
      toast.error("Could not copy troubleshooting summary");
    }
  }, [
    selectedSessionsOrdered,
    activeSession,
    title,
    path,
    content,
    legacyParsed.run,
    flashCopied,
  ]);

  const handleCopyRunOrSelection = useCallback(async () => {
    const payload = getPrimaryExportPayload();
    if (!payload.text) return;
    try {
      await navigator.clipboard.writeText(payload.text);
      flashCopied("run");
      toast.success(`Copied ${payload.label}`);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  }, [getPrimaryExportPayload, flashCopied]);

  const handleCopyLineSelection = useCallback(async () => {
    if (!selectionRange || !selectedLinesText) return;
    try {
      await navigator.clipboard.writeText(selectedLinesText);
      flashCopied("selection");
      toast.success(
        selectionRange.start === selectionRange.end
          ? `Copied line ${selectionRange.start}`
          : `Copied lines ${selectionRange.start}–${selectionRange.end}`
      );
    } catch {
      toast.error("Could not copy selection");
    }
  }, [selectionRange, selectedLinesText, flashCopied]);

  const handleSaveLog = useCallback(
    async (forceSelection = false) => {
      if (exporting) return;
      const payload =
        forceSelection && selectionRange && selectedLinesText
          ? {
              text: selectedLinesText,
              filename: `halcyon-${activeSession?.game || gameId || "log"}-${formatFilenameTimestamp(activeSession?.started_at)}-L${selectionRange.start}-L${selectionRange.end}.log`,
              label:
                selectionRange.start === selectionRange.end
                  ? `line ${selectionRange.start}`
                  : `lines ${selectionRange.start}–${selectionRange.end}`,
            }
          : getPrimaryExportPayload();

      if (!payload.text) return;
      setExporting(true);
      try {
        const savedPath = await exportLogTextToFile(
          payload.filename,
          payload.text
        );
        if (savedPath) {
          toast.success("Log exported", {
            description: savedPath,
          });
        }
      } catch (err) {
        toast.error("Could not export log file", {
          description: typeof err === "string" ? err : String(err),
        });
      } finally {
        setExporting(false);
      }
    },
    [
      exporting,
      selectionRange,
      selectedLinesText,
      activeSession,
      gameId,
      getPrimaryExportPayload,
    ]
  );

  const toggleSessionSelection = useCallback((sessionId: string) => {
    setSelectedSessionIds((prev) => {
      const next = new Set(prev);
      if (next.has(sessionId)) next.delete(sessionId);
      else next.add(sessionId);
      return next;
    });
  }, []);

  const handleToggleMultiSelectMode = useCallback(() => {
    setMultiSelectMode((prev) => {
      if (prev) {
        setSelectedSessionIds(new Set());
      }
      return !prev;
    });
  }, []);

  const handleSelectAllVisible = useCallback(() => {
    setSelectedSessionIds(new Set(visibleSessions.map((s) => s.id)));
  }, [visibleSessions]);

  // Keyboard shortcuts: Esc & Ctrl+F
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
        if (selectionRange) {
          e.preventDefault();
          setSelectionRange(null);
          setSelectionAnchor(null);
          return;
        }
        onClose();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "f" &&
        showLogList
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, searchQuery, showLogList, selectionRange]);

  const copyRunLabel = useMemo(() => {
    if (selectionRange) {
      return selectionRange.start === selectionRange.end
        ? `Copy line ${selectionRange.start}`
        : `Copy lines ${selectionRange.start}–${selectionRange.end}`;
    }
    if (selectedSessionsOrdered.length > 0) {
      const count = selectedSessionsOrdered.length;
      return `Copy ${count} selected ${count === 1 ? "run" : "runs"}`;
    }
    return "Copy run";
  }, [selectionRange, selectedSessionsOrdered.length]);

  const canExport =
    !loading &&
    Boolean(
      selectedLinesText ||
        selectedSessionsOrdered.length > 0 ||
        activeSession?.content ||
        content
    );

  const activeGameDisplay = activeSession
    ? resolveGameDisplay(activeSession.game)
    : gameId
    ? resolveGameDisplay(gameId)
    : null;
  const activeStatusInfo = activeSession
    ? getSessionStatusInfo(activeSession)
    : null;
  const displaySourcePath = activeSession?.source_path || path;

  const activeResultError = useMemo(() => {
    if (!activeSession) return null;
    if (activeSession.run_record) {
      const matchedRes = activeSession.run_record.results.find(
        (r) => r.game.toLowerCase() === activeSession.game.toLowerCase()
      );
      if (matchedRes?.error) return matchedRes.error;
    }
    if (
      activeSession.error_summary &&
      activeSession.error_summary !== activeSession.stale_bot_log_notice
    ) {
      return activeSession.error_summary;
    }
    return null;
  }, [activeSession]);

  const virtualItems = virtualizer.getVirtualItems();

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16, ease: gentleEase }}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-canvas)]/75 p-4 backdrop-blur-[2px] sm:p-6"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 4 }}
        transition={snappySpring}
        onClick={(e) => e.stopPropagation()}
        className="surface-card relative flex h-[84vh] w-full max-w-[1120px] flex-col overflow-hidden rounded-2xl border border-[var(--border-hairline)] shadow-[var(--shadow-modal)]"
      >
        {/* Top Modal Header + Troubleshooting Share/Export Bar */}
        <div className="surface-dot-grid relative flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-4 py-3">
          <div className="relative z-10 flex min-w-0 items-center gap-2.5">
            {hasSessions && (
              <button
                type="button"
                onClick={() => setRailOpen((o) => !o)}
                title={railOpen ? "Collapse runs sidebar" : "Show runs sidebar"}
                aria-label={
                  railOpen ? "Collapse runs sidebar" : "Show runs sidebar"
                }
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                {railOpen ? (
                  <PanelLeftClose className="h-3.5 w-3.5" />
                ) : (
                  <PanelLeftOpen className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            <Terminal className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
            <div className="min-w-0">
              <div className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                {title}
              </div>
              <div
                title={displaySourcePath}
                className="font-mono-tech mt-0.5 max-w-[420px] truncate text-[11px] text-[var(--text-subtle)]"
              >
                {displaySourcePath}
              </div>
            </div>
          </div>

          <div className="relative z-10 flex flex-wrap items-center gap-1.5 shrink-0">
            {/* 1. Primary troubleshooting report button */}
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              disabled={!canExport}
              onClick={handleCopySummary}
              title="Copy a Markdown troubleshooting report with ±4 lines around errors and sanitized paths"
              className="inline-flex h-7 items-center gap-1.5 rounded-md bg-[var(--btn-primary-bg)] px-2.5 text-[11.5px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
            >
              {copiedAction === "summary" ? (
                <>
                  <Check className="h-3 w-3" />
                  <span>Copied summary</span>
                </>
              ) : (
                <>
                  <Clipboard className="h-3 w-3" />
                  <span>Copy summary</span>
                </>
              )}
            </motion.button>

            {/* 2. Copy run / selected runs / selected lines */}
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              disabled={!canExport}
              onClick={handleCopyRunOrSelection}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              {copiedAction === "run" ? (
                <>
                  <Check className="h-3 w-3 text-[var(--tone-success)]" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>{copyRunLabel}</span>
                </>
              )}
            </motion.button>

            {/* 3. Save .log */}
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              disabled={!canExport || exporting}
              onClick={() => handleSaveLog(false)}
              title="Save active run, selected runs, or selected lines to a .log file"
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              <Download className="h-3 w-3" />
              <span>{exporting ? "Saving..." : "Save .log"}</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={onClose}
              aria-label="Close log viewer"
              className="ml-0.5 inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </motion.button>
          </div>
        </div>

        {/* Main 2-Pane Body */}
        {loading ? (
          <div className="flex flex-1 min-h-0 overflow-hidden bg-[var(--bg-canvas)]">
            <div className="hidden w-[260px] shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-sidebar)] p-3 space-y-2.5 sm:block">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 p-2.5 space-y-2"
                >
                  <div className="skeleton-box h-3 w-28 rounded" />
                  <div className="skeleton-box h-2.5 w-20 rounded" />
                </div>
              ))}
            </div>
            <div className="flex-1 p-4 space-y-2.5">
              {[82, 65, 91, 54, 78, 88, 60, 72].map((w, i) => (
                <div
                  key={i}
                  className="skeleton-box h-3 rounded"
                  style={{ width: `${w}%` }}
                />
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-1 min-h-0 overflow-hidden bg-[var(--bg-canvas)]">
            {/* Left Rail: Segmented Runs / Sessions List */}
            {hasSessions && railOpen && (
              <aside className="flex w-[260px] shrink-0 flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-sidebar)]">
                {/* Rail Controls: All / Errors only + Multi-select toggle */}
                <div className="border-b border-[var(--border-subtle)] px-2.5 py-2 space-y-2">
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-0.5">
                      <button
                        type="button"
                        onClick={() => setRailFilter("all")}
                        className={cn(
                          "rounded px-2 py-0.5 text-[11px] font-medium transition-colors",
                          railFilter === "all"
                            ? "bg-[var(--seg-active-bg)] text-[var(--text-primary)] shadow-[var(--seg-active-shadow)]"
                            : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        )}
                      >
                        All ({sessionList.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setRailFilter("errors")}
                        className={cn(
                          "rounded px-2 py-0.5 text-[11px] font-medium transition-colors",
                          railFilter === "errors"
                            ? "bg-[var(--danger-bg)] text-[var(--tone-error)]"
                            : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        )}
                      >
                        Errors ({errorSessionCount})
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={handleToggleMultiSelectMode}
                      className={cn(
                        "rounded px-2 py-1 text-[11px] font-medium transition-colors",
                        multiSelectMode
                          ? "bg-[var(--seg-active-bg)] text-[var(--tone-info)]"
                          : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      )}
                    >
                      {multiSelectMode ? "Done" : "Select"}
                    </button>
                  </div>

                  {multiSelectMode && (
                    <div className="flex items-center justify-between gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 px-2 py-1 text-[10.5px]">
                      <span className="tabular-nums-ui text-[var(--text-secondary)]">
                        {selectedSessionIds.size} selected
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleSelectAllVisible}
                          className="text-[var(--tone-info)] hover:underline"
                        >
                          All
                        </button>
                        {selectedSessionIds.size > 0 && (
                          <button
                            type="button"
                            onClick={() => setSelectedSessionIds(new Set())}
                            className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Session Cards List */}
                <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1.5">
                  {visibleSessions.length === 0 ? (
                    <div className="px-2 py-8 text-center text-[11.5px] text-[var(--text-subtle)]">
                      No runs with errors or warnings.
                    </div>
                  ) : (
                    visibleSessions.map((session) => {
                      const isActive = activeSession?.id === session.id;
                      const isChecked = selectedSessionIds.has(session.id);
                      const g = resolveGameDisplay(session.game);
                      const status = getSessionStatusInfo(session);

                      return (
                        <div
                          key={session.id}
                          role="button"
                          tabIndex={0}
                          onClick={(e) => {
                            if (e.ctrlKey || e.metaKey) {
                              setMultiSelectMode(true);
                              toggleSessionSelection(session.id);
                              return;
                            }
                            setActiveSessionId(session.id);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setActiveSessionId(session.id);
                            }
                          }}
                          className={cn(
                            "group relative flex w-full cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors",
                            isActive
                              ? "border-[var(--border-strong)] bg-[var(--bg-elevated)]"
                              : "border-transparent bg-[var(--bg-surface)]/45 hover:border-[var(--border-subtle)] hover:bg-[var(--bg-surface)]"
                          )}
                        >
                          {isActive && (
                            <span
                              className="absolute bottom-2 left-0 top-2 w-[2.5px] rounded-r-full"
                              style={{ backgroundColor: g.accent }}
                            />
                          )}

                          {multiSelectMode && (
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={isChecked}
                              aria-label={`Select run from ${formatSessionDateTime(session.started_at)}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleSessionSelection(session.id);
                              }}
                              className={cn(
                                "mt-0.5 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border transition-colors",
                                isChecked
                                  ? "border-[var(--tone-info)] bg-[var(--tone-info)]/20 text-[var(--tone-info)]"
                                  : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-transparent hover:border-[var(--border-strong)]"
                              )}
                            >
                              <Check className="h-2.5 w-2.5" />
                            </button>
                          )}

                          <div className="min-w-0 flex-1 space-y-1">
                            {/* Row 1: Date/time + Status pill */}
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="tabular-nums-ui truncate text-[11.5px] font-medium text-[var(--text-primary)]">
                                {formatSessionDateTime(session.started_at)}
                              </span>
                              <span
                                className={cn(
                                  "shrink-0 rounded-full border px-1.5 py-[1px] text-[9.5px] font-medium leading-tight",
                                  status.pillClass
                                )}
                              >
                                {status.label}
                              </span>
                            </div>

                            {/* Row 2: Game accent dot + Name + Duration */}
                            <div className="flex items-center justify-between gap-1.5 text-[11px]">
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span
                                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                                  style={{ backgroundColor: g.accent }}
                                />
                                <span className="truncate text-[var(--text-secondary)]">
                                  {g.shortName}
                                </span>
                              </div>
                              <span className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--text-subtle)]">
                                {formatSessionDuration(session.duration_sec)}
                              </span>
                            </div>

                            {/* Row 3: Error / warning badges or stale notice tag */}
                            {(session.error_count > 0 ||
                              session.warning_count > 0 ||
                              session.stale_bot_log_notice) && (
                              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                {session.error_count > 0 && (
                                  <span className="tabular-nums-ui rounded border border-[var(--danger-border)] bg-[var(--danger-bg)] px-1.5 py-[1px] text-[9.5px] font-medium text-[var(--tone-error)]">
                                    {session.error_count} err
                                  </span>
                                )}
                                {session.warning_count > 0 && (
                                  <span className="tabular-nums-ui rounded border border-[var(--tone-warning)]/25 bg-[var(--tone-warning)]/10 px-1.5 py-[1px] text-[9.5px] font-medium text-[var(--tone-warning)]">
                                    {session.warning_count} wrn
                                  </span>
                                )}
                                {session.stale_bot_log_notice && (
                                  <span className="rounded border border-[var(--tone-warning)]/25 bg-[var(--tone-warning)]/10 px-1.5 py-[1px] text-[9.5px] text-[var(--tone-warning)]">
                                    No bot log
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </aside>
            )}

            {/* Right Active Session Pane */}
            <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
              {/* Active Session Metadata Header & View Tabs */}
              {(activeSession || activeRunRecord) && (
                <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/55 px-4 py-2.5">
                  <div className="flex min-w-0 flex-wrap items-center gap-2 text-[12px]">
                    {activeGameDisplay && (
                      <div className="flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: activeGameDisplay.accent }}
                        />
                        <span className="font-medium text-[var(--text-primary)]">
                          {activeGameDisplay.name}
                        </span>
                        {activeGameDisplay.botName && (
                          <span className="text-[11px] text-[var(--text-subtle)]">
                            · {activeGameDisplay.botName}
                          </span>
                        )}
                      </div>
                    )}

                    {activeSession && (
                      <>
                        <span className="text-[var(--text-subtle)]">·</span>
                        <span className="tabular-nums-ui text-[11.5px] text-[var(--text-secondary)]">
                          {formatSessionDateTime(activeSession.started_at)}
                        </span>
                        <span className="text-[var(--text-subtle)]">·</span>
                        <span className="tabular-nums-ui text-[11.5px] text-[var(--text-muted)]">
                          {formatSessionDuration(activeSession.duration_sec)}
                        </span>
                      </>
                    )}

                    {activeStatusInfo && (
                      <span
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-[10.5px] font-medium leading-none",
                          activeStatusInfo.pillClass
                        )}
                      >
                        {activeStatusInfo.label}
                      </span>
                    )}

                    {activeSession?.exit_code != null && (
                      <span
                        className={cn(
                          "font-mono-tech tabular-nums-ui rounded border px-1.5 py-0.5 text-[10.5px] leading-none",
                          activeSession.exit_code === 0
                            ? "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                            : "border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--tone-error)]"
                        )}
                      >
                        exit {activeSession.exit_code}
                      </span>
                    )}
                  </div>

                  {/* View Tabs */}
                  {hasSessions && activeSession?.run_record ? (
                    <SegmentedControl
                      size="sm"
                      value={effectiveViewMode}
                      onChange={(next) => setViewMode(next as SessionViewTab)}
                      options={[
                        { id: "bot-log", label: "Bot Log" },
                        { id: "summary", label: "Run Summary" },
                        { id: "raw-json", label: "Raw JSON" },
                      ]}
                    />
                  ) : !hasSessions && legacyParsed.run ? (
                    <SegmentedControl
                      size="sm"
                      value={effectiveViewMode}
                      onChange={(next) => setViewMode(next as SessionViewTab)}
                      options={[
                        { id: "summary", label: "Run Summary" },
                        { id: "raw-json", label: "Raw JSON" },
                      ]}
                    />
                  ) : null}
                </div>
              )}

              {/* Stale / Pre-Log Failure Notice Callout */}
              {activeSession?.stale_bot_log_notice && (
                <div className="border-b border-[var(--tone-warning)]/25 bg-[var(--tone-warning)]/[0.07] px-4 py-3">
                  <div className="flex items-start gap-2.5">
                    {activeStatusInfo?.kind === "failed" ? (
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--tone-error)]" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--tone-warning)]" />
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-[12px] font-medium text-[var(--text-primary)]">
                        {activeSession.exit_code != null &&
                        activeSession.exit_code !== 0
                          ? `Bot exited early (code ${activeSession.exit_code}) before writing its log`
                          : "No bot log entries matched this run window"}
                      </div>
                      <p className="text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                        {activeSession.stale_bot_log_notice}
                      </p>
                      {activeResultError && (
                        <div className="font-mono-tech mt-1.5 rounded-md border border-[var(--danger-border)] bg-[var(--danger-bg)]/80 px-2.5 py-1.5 text-[11px] text-[var(--tone-error)] break-words">
                          {activeResultError}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Search, Severity Filter & Jump-to-First-Error Bar */}
              {showLogList && allLines.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/70 px-4 py-2">
                  <div className="flex min-w-[180px] flex-1 items-center gap-2">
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
                        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--text-subtle)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  {!isJsonView && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <div className="inline-flex items-center gap-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-0.5">
                        <button
                          type="button"
                          onClick={() => setSeverityFilter("all")}
                          className={cn(
                            "rounded px-2 py-0.5 text-[11px] font-medium transition-colors",
                            severityFilter === "all"
                              ? "bg-[var(--seg-active-bg)] text-[var(--text-primary)] shadow-[var(--seg-active-shadow)]"
                              : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          )}
                        >
                          All
                        </button>
                        <button
                          type="button"
                          onClick={() => setSeverityFilter("errors")}
                          className={cn(
                            "tabular-nums-ui rounded px-2 py-0.5 text-[11px] font-medium transition-colors",
                            severityFilter === "errors"
                              ? "bg-[var(--danger-bg)] text-[var(--tone-error)]"
                              : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          )}
                        >
                          Errors{logErrorCount > 0 ? ` (${logErrorCount})` : ""}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSeverityFilter("warnings")}
                          className={cn(
                            "tabular-nums-ui rounded px-2 py-0.5 text-[11px] font-medium transition-colors",
                            severityFilter === "warnings"
                              ? "bg-[var(--tone-warning)]/15 text-[var(--tone-warning)]"
                              : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          )}
                        >
                          Warnings
                          {logWarningCount > 0 ? ` (${logWarningCount})` : ""}
                        </button>
                      </div>

                      {logErrorCount > 0 && (
                        <button
                          type="button"
                          onClick={handleJumpToFirstError}
                          className="inline-flex h-6 items-center gap-1 rounded-md border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2 text-[11px] font-medium text-[var(--tone-error)] transition-colors hover:bg-[var(--danger-hover)]"
                        >
                          <ArrowDownCircle className="h-3 w-3" />
                          <span>Jump to first error</span>
                        </button>
                      )}
                    </div>
                  )}

                  <span className="tabular-nums-ui shrink-0 text-[11px] text-[var(--text-subtle)]">
                    {queryLower || severityFilter !== "all"
                      ? `${displayedLines.length.toLocaleString()} / ${allLines.length.toLocaleString()} lines`
                      : `${allLines.length.toLocaleString()} lines`}
                  </span>
                </div>
              )}

              {/* Inline Line-Range Selection Bar */}
              {showLogList && selectionRange && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-strong)] bg-[#3b6be0]/[0.12] px-4 py-1.5 text-[11.5px]">
                  <div className="flex items-center gap-2 text-[var(--text-primary)]">
                    <span className="tabular-nums-ui font-medium text-[var(--tone-info)]">
                      {selectionRange.start === selectionRange.end
                        ? `Line ${selectionRange.start} selected (1 line)`
                        : `Lines ${selectionRange.start}–${selectionRange.end} selected (${selectedLineCount.toLocaleString()} lines)`}
                    </span>
                    <span className="hidden text-[11px] text-[var(--text-muted)] sm:inline">
                      · Shift+Click another line number to extend range
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleCopyLineSelection}
                      className="inline-flex h-6 items-center gap-1 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      {copiedAction === "selection" ? (
                        <>
                          <Check className="h-3 w-3 text-[var(--tone-success)]" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy selection</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={exporting}
                      onClick={() => handleSaveLog(true)}
                      className="inline-flex h-6 items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
                    >
                      <Download className="h-3 w-3" />
                      <span>Save selection</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectionRange(null);
                        setSelectionAnchor(null);
                      }}
                      className="inline-flex h-6 items-center rounded px-2 text-[11px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    >
                      Clear
                    </button>
                  </div>
                </div>
              )}

              {/* Active Content Body */}
              {effectiveViewMode === "summary" && activeRunRecord ? (
                <RunSummaryBody run={activeRunRecord} />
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
                      {searchQuery
                        ? `No log lines match "${searchQuery}".`
                        : severityFilter === "errors"
                        ? "No error lines in this session."
                        : "No warning lines in this session."}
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

                        const isSelected =
                          selectionRange !== null &&
                          entry.lineNumber >= selectionRange.start &&
                          entry.lineNumber <= selectionRange.end;
                        const isFlashed = flashLineNumber === entry.lineNumber;
                        const severityCls = isJsonView
                          ? "text-[var(--text-secondary)]"
                          : severityTextClass(entry.severity);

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
                            className={cn(
                              "flex items-start gap-2.5 rounded-r px-1.5 border-l-2 transition-colors",
                              isSelected
                                ? "border-[var(--tone-info)] bg-[#3b6be0]/[0.16]"
                                : isFlashed
                                ? "border-[var(--tone-error)] bg-[var(--danger-bg)]/85"
                                : "border-transparent hover:bg-[var(--bg-surface)]/75"
                            )}
                          >
                            <button
                              type="button"
                              title="Click to select line · Shift+Click to select a range"
                              onMouseDown={(e) => {
                                if (e.shiftKey) e.preventDefault();
                              }}
                              onClick={(e) =>
                                handleLineNumberClick(
                                  entry.lineNumber,
                                  e.shiftKey
                                )
                              }
                              style={{ minWidth: `${lineNumWidthCh}ch` }}
                              className={cn(
                                "tabular-nums-ui shrink-0 cursor-pointer select-none text-right text-[10.5px] leading-[1.75] transition-colors",
                                isSelected
                                  ? "font-medium text-[var(--tone-info)]"
                                  : "text-[var(--text-subtle)]/65 hover:text-[var(--text-primary)]"
                              )}
                            >
                              {entry.lineNumber}
                            </button>
                            <span
                              className={cn(
                                "min-w-0 flex-1 whitespace-pre-wrap break-words",
                                severityCls
                              )}
                            >
                              {entry.text.length === 0
                                ? "\u00A0"
                                : isJsonView
                                ? renderHighlightedJsonLine(
                                    entry.text,
                                    queryLower
                                  )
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
            </div>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}
