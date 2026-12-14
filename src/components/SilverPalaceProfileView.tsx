import { memo, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  Clock,
  ExternalLink,
  FolderOpen,
  Gamepad2,
  Globe,
  Monitor,
  RefreshCw,
} from "./icons";
import { PixelLoader } from "./PixelLoader";
import { SegmentedControl } from "./SegmentedControl";
import {
  ProfileDitherOverlay,
  openProfileExternal,
} from "./profiles/ProfilePrimitives";
import { useLiveSecondClock } from "../lib/liveStores";
import {
  GAMES,
  cn,
  formatRelativeTimestamp,
} from "../lib/utils";
import type {
  SilverPalaceArticle,
  SilverPalaceInstallInfo,
  SilverPalaceLauncherCheck,
  SilverPalaceNewsResponse,
} from "../lib/tauri";
import type { SilverPalaceMergedEvent } from "../lib/useSilverPalace";

const SP_ACCENT = GAMES.SilverPalace.accent;

export const SILVER_PALACE_ARTICLE_URL = (id: string) =>
  `https://silverpalace.elementagames.com/en-us/newsDetail?id=${encodeURIComponent(id)}`;

const QUICK_LINKS = [
  {
    id: "site",
    label: "Official site",
    url: "https://silverpalace.elementagames.com/en-us/",
  },
  {
    id: "news",
    label: "Official news",
    url: "https://silverpalace.elementagames.com/en-us/news",
  },
  {
    id: "discord",
    label: "Discord",
    url: "https://discord.gg/silverpalace",
  },
  {
    id: "x",
    label: "X",
    url: "https://x.com/SilverPalace_EN",
  },
  {
    id: "prydwen",
    label: "Prydwen guides",
    url: "https://www.prydwen.gg/silver-palace/guides",
  },
  {
    id: "epic",
    label: "Epic Games Store",
    url: "https://store.epicgames.com/p/silver-palace-9c18fb",
  },
] as const;

type FeedFilter = "all" | "events" | "announcements" | "news";

const CATEGORY_LABELS: Record<SilverPalaceArticle["category"], string> = {
  events: "Event",
  announcements: "Announcement",
  news: "News",
  other: "Update",
};

const DATE_SHORT_FMT = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
});

const DATE_TIME_FMT = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

function formatRemainingWindow(remainingMs: number): string {
  if (remainingMs <= 0) return "Ended";
  const totalSec = Math.floor(remainingMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days >= 2) {
    return `${days}d ${hours}h`;
  }
  if (days === 1) {
    return `1d ${hours}h ${mins.toString().padStart(2, "0")}m`;
  }
  if (hours > 0) {
    return `${hours}h ${mins.toString().padStart(2, "0")}m`;
  }
  return `${mins}m ${secs.toString().padStart(2, "0")}s`;
}

const DATE_ONLY_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;

export function parseCalendarDateLocal(raw: string): Date | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = DATE_ONLY_RE.exec(trimmed);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const d = new Date(year, month - 1, day);
    if (
      !Number.isNaN(d.getTime()) &&
      d.getFullYear() === year &&
      d.getMonth() === month - 1 &&
      d.getDate() === day
    ) {
      return d;
    }
    return null;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function isSafeElementaImageUrl(
  url: string | null | undefined
): url is string {
  if (!url || typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return host === "elementagames.com" || host.endsWith(".elementagames.com");
  } catch {
    return false;
  }
}

export function formatArticleDate(article: SilverPalaceArticle): string {
  if (article.publish_date && article.publish_date.trim()) {
    const parsed = parseCalendarDateLocal(article.publish_date);
    if (parsed) {
      return DATE_SHORT_FMT.format(parsed);
    }
    return article.publish_date.trim();
  }
  if (article.published_at > 0) {
    const ms =
      article.published_at > 1_000_000_000_000
        ? article.published_at
        : article.published_at * 1000;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) {
      return DATE_SHORT_FMT.format(d);
    }
  }
  return "";
}

function formatUnixSecRelative(unixSec: number | null | undefined): string | null {
  if (!unixSec || unixSec <= 0) return null;
  const ms = unixSec > 1_000_000_000_000 ? unixSec : unixSec * 1000;
  const rel = formatRelativeTimestamp(new Date(ms).toISOString());
  if (!rel || rel === "Never") return null;
  return rel === "Just now" ? "Updated just now" : `Updated ${rel}`;
}

export const SilverPalaceWindowCountdown = memo(function SilverPalaceWindowCountdown({
  endTimeMs,
  prefix = "Featured until",
  compact = false,
  className,
}: {
  endTimeMs: number;
  prefix?: string;
  compact?: boolean;
  className?: string;
}) {
  const nowMs = useLiveSecondClock(endTimeMs > 0);
  const remainingMs = endTimeMs - nowMs;
  const endDate = new Date(endTimeMs);
  const formattedEnd = !Number.isNaN(endDate.getTime())
    ? DATE_TIME_FMT.format(endDate)
    : "";
  const endingSoon = remainingMs > 0 && remainingMs <= 48 * 3600 * 1000;

  if (remainingMs <= 0) {
    return (
      <span className={cn("tabular-nums-ui text-[11px] text-[var(--text-subtle)]", className)}>
        Window ended
      </span>
    );
  }

  return (
    <span
      title={formattedEnd ? `${prefix} ${formattedEnd} (local time)` : undefined}
      className={cn(
        "tabular-nums-ui inline-flex items-center gap-1.5 text-[11px]",
        endingSoon ? "text-[var(--tone-warning)]" : "text-[var(--text-muted)]",
        className
      )}
    >
      <Clock className="h-3 w-3 shrink-0 opacity-80" />
      {compact ? (
        <span className="font-medium">{formatRemainingWindow(remainingMs)}</span>
      ) : (
        <span>
          {prefix} {formattedEnd}{" "}
          <span className="text-[var(--text-subtle)]">·</span>{" "}
          <span
            className={cn(
              "font-medium",
              endingSoon ? "text-[var(--tone-warning)]" : "text-[var(--text-secondary)]"
            )}
          >
            {formatRemainingWindow(remainingMs)}
          </span>
        </span>
      )}
    </span>
  );
});

function ArticleThumb({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed || !isSafeElementaImageUrl(src)) return null;
  return (
    <div
      className={cn(
        "relative shrink-0 overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]",
        className
      )}
    >
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover"
      />
    </div>
  );
}

function CategoryPill({ category }: { category: SilverPalaceArticle["category"] }) {
  const style =
    category === "events"
      ? {
          color: SP_ACCENT,
          backgroundColor: "var(--silverpalace-accent-soft)",
          borderColor: "rgba(165, 185, 214, 0.24)",
        }
      : category === "announcements"
      ? {
          color: "var(--tone-warning)",
          backgroundColor: "rgba(229, 191, 106, 0.11)",
          borderColor: "rgba(229, 191, 106, 0.24)",
        }
      : {
          color: "var(--text-secondary)",
          backgroundColor: "var(--bg-glyph-well)",
          borderColor: "var(--border-subtle)",
        };

  return (
    <span
      style={style}
      className="inline-flex shrink-0 items-center rounded-md border px-1.5 py-[1px] text-[10px] font-medium leading-tight"
    >
      {CATEGORY_LABELS[category]}
    </span>
  );
}

/* ===========================
   NEWS & EVENTS TAB VIEW
=========================== */

export interface SilverPalaceProfileViewProps {
  install: SilverPalaceInstallInfo | null;
  news: SilverPalaceNewsResponse | null;
  mergedEvents: SilverPalaceMergedEvent[];
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  onRefresh: (force?: boolean) => Promise<void>;
}

export const SilverPalaceProfileView = memo(function SilverPalaceProfileView({
  install,
  news,
  mergedEvents,
  loading,
  refreshing,
  error,
  onRefresh,
}: SilverPalaceProfileViewProps) {
  const [filter, setFilter] = useState<FeedFilter>("all");

  const articles = news?.articles ?? [];

  const eventByArticleId = useMemo(() => {
    const map = new Map<string, SilverPalaceMergedEvent>();
    for (const ev of mergedEvents) {
      if (ev.articleId) map.set(ev.articleId, ev);
    }
    return map;
  }, [mergedEvents]);

  const counts = useMemo(() => {
    let events = 0;
    let announcements = 0;
    let newsCount = 0;
    for (const a of articles) {
      if (a.category === "events") events += 1;
      else if (a.category === "announcements") announcements += 1;
      else newsCount += 1;
    }
    return {
      all: articles.length,
      events,
      announcements,
      news: newsCount,
    };
  }, [articles]);

  const filteredArticles = useMemo(() => {
    if (filter === "all") return articles;
    if (filter === "news") {
      return articles.filter((a) => a.category === "news" || a.category === "other");
    }
    return articles.filter((a) => a.category === filter);
  }, [articles, filter]);

  const filterOptions = useMemo(
    () => [
      { id: "all" as const, label: counts.all > 0 ? `All (${counts.all})` : "All" },
      {
        id: "events" as const,
        label: counts.events > 0 ? `Events (${counts.events})` : "Events",
      },
      {
        id: "announcements" as const,
        label:
          counts.announcements > 0
            ? `Announcements (${counts.announcements})`
            : "Announcements",
      },
      {
        id: "news" as const,
        label: counts.news > 0 ? `News (${counts.news})` : "News",
      },
    ],
    [counts]
  );

  const syncedLabel = formatUnixSecRelative(news?.fetched_at);
  const feedIssue = news?.error || error;
  const hasCachedArticles = articles.length > 0;
  const showEmptyErrorNotice = Boolean(feedIssue && !hasCachedArticles);
  const showCachedFeedNotice = Boolean(hasCachedArticles && news?.stale);
  const showRefreshErrorNotice = Boolean(
    hasCachedArticles && !news?.stale && feedIssue
  );

  return (
    <div className="mt-4 mb-4 space-y-4">
      {/* Launcher Highlights Strip */}
      <section className="surface-card relative overflow-hidden rounded-2xl">
        <ProfileDitherOverlay
          className="inset-y-0 right-0 w-44 opacity-[0.22]"
          style={{
            maskImage:
              "radial-gradient(ellipse 90% 85% at 100% 0%, rgba(0, 0, 0, 0.85) 0%, transparent 78%)",
            WebkitMaskImage:
              "radial-gradient(ellipse 90% 85% at 100% 0%, rgba(0, 0, 0, 0.85) 0%, transparent 78%)",
          }}
        />
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-5 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: SP_ACCENT }}
            />
            <h2 className="text-[13px] font-medium text-[var(--text-primary)]">
              Launcher highlights
            </h2>
            {mergedEvents.length > 0 && (
              <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                · {mergedEvents.length} active
              </span>
            )}
          </div>
          <span className="text-[11px] text-[var(--text-subtle)]">
            {install?.launcher_installed
              ? "Active official launcher featured windows"
              : "Install official launcher to track timed highlights"}
          </span>
        </div>

        <div className="relative z-10">
          {loading && mergedEvents.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--border-subtle)]">
              {[0, 1].map((i) => (
                <div key={i} className="flex items-center gap-3.5 px-5 py-3.5">
                  <div className="skeleton-box h-14 w-24 shrink-0 rounded-lg" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="skeleton-box h-3.5 w-3/4 rounded" />
                    <div className="skeleton-box h-3 w-1/2 rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : mergedEvents.length === 0 ? (
            <div className="px-5 py-3.5 text-[12px] text-[var(--text-muted)]">
              {install?.launcher_installed
                ? "No active timed launcher highlights right now. Check the official feed below for the latest events and patch notes."
                : "No local Silver Palace launcher manifest detected on this PC. Official public news and announcements still load below."}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--border-subtle)]">
              {mergedEvents.map((ev, idx) => {
                const canOpen = Boolean(ev.articleId);
                return (
                  <button
                    key={ev.articleId || `${ev.title}-${idx}`}
                    type="button"
                    disabled={!canOpen}
                    onClick={() => {
                      if (ev.articleId) {
                        void openProfileExternal(
                          SILVER_PALACE_ARTICLE_URL(ev.articleId)
                        );
                      }
                    }}
                    className={cn(
                      "row-interactive group flex w-full items-start gap-3.5 px-5 py-3.5 text-left disabled:cursor-default",
                      idx >= 2 && "border-t border-[var(--border-subtle)]"
                    )}
                  >
                    {isSafeElementaImageUrl(ev.imageUrl) && (
                      <ArticleThumb
                        src={ev.imageUrl}
                        alt={ev.title}
                        className="h-[54px] w-[96px]"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <span className="line-clamp-2 text-[12.5px] font-medium leading-snug text-[var(--text-primary)] group-hover:text-[var(--silverpalace-accent)] transition-colors">
                          {ev.title}
                        </span>
                        {canOpen && (
                          <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] opacity-70 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--text-primary)]" />
                        )}
                      </div>
                      {ev.description && (
                        <p className="mt-1 line-clamp-1 text-[11.5px] text-[var(--text-muted)]">
                          {ev.description}
                        </p>
                      )}
                      <div className="mt-1.5">
                        <SilverPalaceWindowCountdown
                          endTimeMs={ev.endTimeMs}
                          prefix="Featured until"
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Official Feed */}
      <section className="surface-card rounded-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 pt-3 pb-2">
          <div className="flex flex-wrap items-center gap-4 min-w-0">
            <h2 className="text-[13px] font-medium text-[var(--text-primary)]">
              Official feed
            </h2>
            <SegmentedControl
              variant="underline"
              size="sm"
              accentColor={SP_ACCENT}
              value={filter}
              onChange={setFilter}
              options={filterOptions}
            />
          </div>

          <div className="flex items-center gap-2.5 shrink-0 pb-1">
            {syncedLabel && (
              <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                {syncedLabel}
              </span>
            )}
            <button
              type="button"
              disabled={refreshing || loading}
              onClick={() => void onRefresh(true)}
              className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-45"
            >
              {refreshing || loading ? (
                <PixelLoader variant="verifying" size={12} color="currentColor" />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
              <span>{refreshing || loading ? "Refreshing..." : "Refresh"}</span>
            </button>
          </div>
        </div>

        {showEmptyErrorNotice ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/70 px-5 py-2.5 text-[11.5px] text-[var(--tone-warning)]">
            <span className="flex items-center gap-2 min-w-0">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate" title={feedIssue ?? undefined}>
                Could not reach Silver Palace news
                {feedIssue ? ` — ${feedIssue}` : ""}
              </span>
            </span>
            <button
              type="button"
              disabled={refreshing || loading}
              onClick={() => void onRefresh(true)}
              className="btn-press inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] disabled:opacity-45"
            >
              <RefreshCw className="h-2.5 w-2.5" />
              <span>Retry</span>
            </button>
          </div>
        ) : showCachedFeedNotice ? (
          <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/70 px-5 py-2 text-[11.5px] text-[var(--tone-warning)]">
            <span className="flex items-center gap-2 min-w-0">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                {feedIssue
                  ? `Showing cached feed — ${feedIssue}`
                  : "Showing cached feed while offline or waiting for refresh."}
              </span>
            </span>
          </div>
        ) : showRefreshErrorNotice ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/70 px-5 py-2 text-[11.5px] text-[var(--tone-warning)]">
            <span className="flex items-center gap-2 min-w-0">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                Could not reach Silver Palace news — {feedIssue}
              </span>
            </span>
            <button
              type="button"
              disabled={refreshing || loading}
              onClick={() => void onRefresh(true)}
              className="btn-press inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] disabled:opacity-45"
            >
              <RefreshCw className="h-2.5 w-2.5" />
              <span>Retry</span>
            </button>
          </div>
        ) : null}

        {loading && articles.length === 0 ? (
          <div className="divide-y divide-[var(--border-subtle)]">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-start gap-3.5 px-5 py-3.5">
                <div className="skeleton-box h-[58px] w-[104px] shrink-0 rounded-lg" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="skeleton-box h-3 w-28 rounded" />
                  <div className="skeleton-box h-3.5 w-3/4 rounded" />
                  <div className="skeleton-box h-3 w-11/12 rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredArticles.length === 0 ? (
          <div className="px-5 py-7 text-center text-[12px] text-[var(--text-muted)]">
            {articles.length === 0
              ? feedIssue
                ? "Could not reach Silver Palace news. Check your connection and try again."
                : "No official Silver Palace announcements are available right now."
              : "No articles match this filter."}
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {filteredArticles.map((article) => {
              const dateLabel = formatArticleDate(article);
              const matchedWindow = eventByArticleId.get(article.id.trim());
              return (
                <button
                  key={article.id}
                  type="button"
                  onClick={() =>
                    void openProfileExternal(SILVER_PALACE_ARTICLE_URL(article.id))
                  }
                  className="row-interactive group flex w-full items-start gap-3.5 px-5 py-3.5 text-left"
                >
                  {isSafeElementaImageUrl(article.cover_url) && (
                    <ArticleThumb
                      src={article.cover_url}
                      alt={article.title}
                      className="h-[58px] w-[104px]"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <CategoryPill category={article.category} />
                      {dateLabel && (
                        <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                          {dateLabel}
                        </span>
                      )}
                      {matchedWindow && (
                        <>
                          <span className="text-[var(--text-subtle)]/60" aria-hidden="true">
                            ·
                          </span>
                          <SilverPalaceWindowCountdown
                            endTimeMs={matchedWindow.endTimeMs}
                            prefix="Featured until"
                            compact
                          />
                        </>
                      )}
                    </div>
                    <div className="mt-1 flex items-start justify-between gap-2">
                      <span className="text-[13px] font-medium leading-snug text-[var(--text-primary)] group-hover:text-[var(--silverpalace-accent)] transition-colors">
                        {article.title}
                      </span>
                      <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--text-primary)] group-hover:opacity-100" />
                    </div>
                    {article.description && (
                      <p className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-[var(--text-muted)]">
                        {article.description}
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Quick Links Strip */}
      <section className="surface-strip flex flex-wrap items-center justify-between gap-2.5 rounded-xl px-4 py-2.5">
        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-muted)]">
          <Globe className="h-3.5 w-3.5 text-[var(--text-subtle)]" />
          <span>Quick links</span>
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {QUICK_LINKS.map((link) => (
            <button
              key={link.id}
              type="button"
              onClick={() => void openProfileExternal(link.url)}
              className="btn-press inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <span>{link.label}</span>
              <ExternalLink className="h-2.5 w-2.5 text-[var(--text-subtle)]" />
            </button>
          ))}
        </div>
      </section>
    </div>
  );
});

/* ===========================
   READ-ONLY GAME TAB VIEW
=========================== */

export interface SilverPalaceGameTabProps {
  install: SilverPalaceInstallInfo | null;
  launcherCheck: SilverPalaceLauncherCheck | null;
  loading: boolean;
  checkingLauncher: boolean;
  detectedGameExe?: string | null;
  isLaunching?: boolean;
  onCheckLauncherUpdate: (force?: boolean) => Promise<SilverPalaceLauncherCheck | null>;
  onLaunchLauncher: () => void;
  onOpenSettings?: () => void;
}

export const SilverPalaceGameTab = memo(function SilverPalaceGameTab({
  install,
  launcherCheck,
  loading,
  checkingLauncher,
  detectedGameExe,
  isLaunching = false,
  onCheckLauncherUpdate,
  onLaunchLauncher,
  onOpenSettings,
}: SilverPalaceGameTabProps) {
  const checkedLabel = formatUnixSecRelative(launcherCheck?.checked_at);
  const gameInstalled = Boolean(install?.game_installed);
  const launcherAvailable = Boolean(install?.launcher_installed);
  const gameExePath = gameInstalled
    ? install?.game_exe || detectedGameExe || null
    : null;
  const launcherExePath = launcherAvailable
    ? install?.launcher_exe || null
    : null;

  const metaRows: Array<{ label: string; value: string; mono?: boolean }> = [
    {
      label: "Game executable",
      value: gameExePath
        ? gameExePath
        : gameInstalled
        ? "Detected"
        : "Not detected",
      mono: Boolean(gameExePath),
    },
    {
      label: "Official launcher",
      value: launcherExePath
        ? launcherExePath
        : launcherAvailable
        ? "Detected"
        : "Not detected",
      mono: Boolean(launcherExePath),
    },
    {
      label: "Installed game version",
      value:
        gameInstalled && install?.game_version
          ? `v${install.game_version}`
          : "Not detected",
      mono: Boolean(gameInstalled && install?.game_version),
    },
    {
      label: "Region & environment",
      value:
        [install?.game_region, install?.game_environment]
          .filter(Boolean)
          .join(" · ") || "Not detected",
      mono: Boolean(install?.game_region || install?.game_environment),
    },
    {
      label: "Install date",
      value: gameInstalled && install?.install_date ? install.install_date : "—",
      mono: Boolean(gameInstalled && install?.install_date),
    },
    {
      label: "Installed launcher version",
      value: launcherAvailable
        ? install?.launcher_version
          ? `v${install.launcher_version}`
          : "Detected"
        : "Not detected",
      mono: Boolean(launcherAvailable && install?.launcher_version),
    },
    {
      label: "Latest launcher version",
      value: launcherCheck?.latest_version
        ? `v${launcherCheck.latest_version}`
        : checkingLauncher || loading
        ? "Checking..."
        : "Unavailable",
      mono: Boolean(launcherCheck?.latest_version),
    },
  ];

  return (
    <div className="mt-4 mb-4 space-y-4">
      <section className="surface-card rounded-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <Monitor className="h-4 w-4 shrink-0 text-[var(--text-subtle)]" />
            <div className="min-w-0">
              <h2 className="text-[13px] font-medium text-[var(--text-primary)]">
                Silver Palace installation
              </h2>
              <p className="text-[11.5px] text-[var(--text-muted)]">
                Read-only local install &amp; official launcher telemetry
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {launcherAvailable && launcherCheck?.update_available === true ? (
              <span className="status-pill-subtle border-[#d6b46a]/30 bg-[#d6b46a]/10 text-[#e6c989]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#d6b46a]" />
                <span>Launcher update available</span>
              </span>
            ) : launcherAvailable &&
              gameInstalled &&
              launcherCheck?.update_available === false ? (
              <span className="status-pill-subtle border-[#82be90]/25 bg-[#82be90]/10 text-[var(--tone-success)]">
                <CheckCircle2 className="h-3 w-3" />
                <span>Installed · Launcher up to date</span>
              </span>
            ) : gameInstalled && launcherAvailable ? (
              <span className="status-pill-subtle text-[var(--text-secondary)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#82be90]" />
                <span>Installed · Launcher ready</span>
              </span>
            ) : gameInstalled && !launcherAvailable ? (
              <span className="status-pill-subtle border-[#d6b46a]/30 bg-[#d6b46a]/10 text-[#e6c989]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#d6b46a]" />
                <span>Client installed · Launcher missing</span>
              </span>
            ) : launcherAvailable ? (
              <span className="status-pill-subtle border-[#82be90]/25 bg-[#82be90]/10 text-[var(--tone-success)]">
                <CheckCircle2 className="h-3 w-3" />
                <span>Launcher ready · Client not installed</span>
              </span>
            ) : (
              <span className="status-pill-subtle text-[var(--text-subtle)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#d6b46a]" />
                <span>Not installed</span>
              </span>
            )}
          </div>
        </div>

        {/* Hairline metadata rows */}
        <div className="divide-y divide-[var(--border-subtle)]">
          {metaRows.map((row) => (
            <div
              key={row.label}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-2.5 text-[12px]"
            >
              <span className="text-[var(--text-muted)] shrink-0">{row.label}</span>
              <span
                title={row.value}
                className={cn(
                  "truncate text-right text-[var(--text-primary)] max-w-[68%]",
                  row.mono && "font-mono-tech text-[11.5px]"
                )}
              >
                {row.value}
              </span>
            </div>
          ))}
        </div>

        {launcherCheck?.error && (
          <div className="flex items-center gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/65 px-5 py-2 text-[11.5px] text-[var(--tone-warning)]">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{launcherCheck.error}</span>
          </div>
        )}

        {/* Action row */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/45 px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isLaunching || !launcherAvailable}
              onClick={onLaunchLauncher}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] disabled:opacity-45"
            >
              {isLaunching ? (
                <PixelLoader variant="thinking" size={12} color={SP_ACCENT} />
              ) : (
                <Gamepad2 className="h-3.5 w-3.5" style={{ color: SP_ACCENT }} />
              )}
              <span>Open Official Launcher</span>
            </button>

            <button
              type="button"
              disabled={checkingLauncher}
              onClick={() => void onCheckLauncherUpdate(true)}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-45"
            >
              {checkingLauncher ? (
                <PixelLoader variant="verifying" size={12} color="currentColor" />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
              <span>
                {checkingLauncher ? "Checking..." : "Check launcher update"}
              </span>
            </button>

            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>Configure path</span>
                <ArrowUpRight className="h-3 w-3" />
              </button>
            )}
          </div>

          {checkedLabel && (
            <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
              {checkedLabel}
            </span>
          )}
        </div>
      </section>

      <div className="surface-strip rounded-xl px-4 py-3 text-[12px] leading-relaxed text-[var(--text-muted)]">
        Game downloads, client updates, and Unreal Engine 5 graphics settings for Silver Palace are managed directly through the official launcher and in-game settings. Halcyon launches the official launcher cleanly and tracks local playtime automatically.
      </div>
    </div>
  );
});

/* ===========================
   OVERVIEW TAB HIGHLIGHTS CARD
=========================== */

export interface SilverPalaceOverviewCardProps {
  install: SilverPalaceInstallInfo | null;
  news: SilverPalaceNewsResponse | null;
  launcherCheck: SilverPalaceLauncherCheck | null;
  mergedEvents: SilverPalaceMergedEvent[];
  loading: boolean;
  gameDetected?: boolean;
  onOpenNewsTab: () => void;
  onOpenGameTab: () => void;
}

export const SilverPalaceOverviewCard = memo(function SilverPalaceOverviewCard({
  install,
  news,
  launcherCheck,
  mergedEvents,
  loading,
  gameDetected = false,
  onOpenNewsTab,
  onOpenGameTab,
}: SilverPalaceOverviewCardProps) {
  const nextHighlight = mergedEvents[0] ?? null;
  const recentHeadlines = (news?.articles ?? []).slice(0, 3);
  const installed = Boolean(install ? install.game_installed : gameDetected);
  const launcherReady = Boolean(install?.launcher_installed);

  return (
    <section className="surface-card relative mt-4 overflow-hidden rounded-2xl border border-white/[0.07]">
      <ProfileDitherOverlay
        className="inset-y-0 right-0 w-44 opacity-[0.2]"
        style={{
          maskImage:
            "radial-gradient(ellipse 85% 82% at 100% 0%, rgba(0, 0, 0, 0.85) 0%, transparent 78%)",
          WebkitMaskImage:
            "radial-gradient(ellipse 85% 82% at 100% 0%, rgba(0, 0, 0, 0.85) 0%, transparent 78%)",
        }}
      />

      <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.06]">
        {/* Left: Next launcher highlight or status summary */}
        <div className="lg:col-span-5 flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center justify-between gap-2 text-[11px] font-medium tracking-[0.02em] text-[var(--text-subtle)]">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: SP_ACCENT }}
                />
                <span>
                  {nextHighlight ? "Next launcher highlight" : "Silver Palace hub"}
                </span>
              </span>
              {mergedEvents.length > 1 && (
                <span className="tabular-nums-ui text-[10.5px]">
                  {mergedEvents.length} active
                </span>
              )}
            </div>

            {loading && !nextHighlight && recentHeadlines.length === 0 ? (
              <div className="mt-3 space-y-2">
                <div className="skeleton-box h-4 w-4/5 rounded" />
                <div className="skeleton-box h-3 w-3/5 rounded" />
              </div>
            ) : nextHighlight ? (
              <div className="mt-2.5">
                <button
                  type="button"
                  disabled={!nextHighlight.articleId}
                  onClick={() => {
                    if (nextHighlight.articleId) {
                      void openProfileExternal(
                        SILVER_PALACE_ARTICLE_URL(nextHighlight.articleId)
                      );
                    }
                  }}
                  className="group text-left disabled:cursor-default"
                >
                  <div className="text-[15px] font-semibold leading-snug tracking-[-0.015em] text-[var(--text-primary)] group-hover:text-[var(--silverpalace-accent)] transition-colors line-clamp-2">
                    {nextHighlight.title}
                  </div>
                </button>
                {nextHighlight.description && (
                  <p className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-[var(--text-muted)]">
                    {nextHighlight.description}
                  </p>
                )}
                <div className="mt-2.5">
                  <SilverPalaceWindowCountdown
                    endTimeMs={nextHighlight.endTimeMs}
                    prefix="Featured until"
                  />
                </div>
              </div>
            ) : (
              <div className="mt-2.5">
                <div className="text-[15px] font-semibold leading-snug tracking-[-0.015em] text-[var(--text-primary)]">
                  {installed && launcherReady
                    ? install?.game_version
                      ? `Client v${install.game_version} installed`
                      : "Silver Palace installed"
                    : installed
                    ? "Client installed · Launcher missing"
                    : launcherReady
                    ? "Official launcher ready"
                    : "Official news & launcher hub"}
                </div>
                <p className="mt-1 text-[12px] leading-relaxed text-[var(--text-muted)]">
                  {launcherReady
                    ? "Track official announcements, featured launcher windows, and local playtime from one place."
                    : installed
                    ? "Game client files were found, but the official launcher was not detected. Configure your path in Settings."
                    : "Browse official announcements and configure your Silver Palace launcher path in Settings."}
                </p>
              </div>
            )}
          </div>

          <div className="mt-4 flex items-center justify-between gap-2 border-t border-white/[0.05] pt-2.5 text-[11.5px]">
            <span className="font-mono-tech truncate text-[var(--text-subtle)]">
              {[
                installed && install?.game_version ? `v${install.game_version}` : null,
                install?.game_region ?? null,
                launcherReady && launcherCheck?.update_available
                  ? "Launcher update"
                  : null,
              ]
                .filter(Boolean)
                .join(" · ") ||
                (launcherReady
                  ? "Launcher ready"
                  : installed
                  ? "Launcher missing"
                  : "Public feed")}
            </span>
            <button
              type="button"
              onClick={onOpenNewsTab}
              className="btn-press group inline-flex shrink-0 items-center gap-1 font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
              style={{ color: SP_ACCENT }}
            >
              <span>News &amp; events</span>
              <ChevronRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
            </button>
          </div>
        </div>

        {/* Right: Recent headlines + compact installation summary */}
        <div className="lg:col-span-7 flex flex-col justify-between divide-y divide-white/[0.05]">
          <div className="divide-y divide-white/[0.05]">
            <div className="flex items-center justify-between gap-2 px-5 py-2.5 text-[11.5px]">
              <span className="font-medium text-[var(--text-secondary)]">
                Recent headlines
              </span>
              <button
                type="button"
                onClick={onOpenNewsTab}
                className="text-[11px] text-[var(--text-subtle)] transition-colors hover:text-[var(--text-primary)]"
              >
                View all
              </button>
            </div>

            {loading && recentHeadlines.length === 0 ? (
              <div className="space-y-2.5 px-5 py-3.5">
                <div className="skeleton-box h-3.5 w-5/6 rounded" />
                <div className="skeleton-box h-3.5 w-3/4 rounded" />
                <div className="skeleton-box h-3.5 w-2/3 rounded" />
              </div>
            ) : recentHeadlines.length === 0 ? (
              <div className="px-5 py-4 text-[12px] text-[var(--text-subtle)]">
                {news?.error
                  ? "Official feed temporarily unavailable — open News & events to retry."
                  : "No recent headlines loaded yet."}
              </div>
            ) : (
              recentHeadlines.map((article) => {
                const dateLabel = formatArticleDate(article);
                return (
                  <button
                    key={article.id}
                    type="button"
                    onClick={() =>
                      void openProfileExternal(
                        SILVER_PALACE_ARTICLE_URL(article.id)
                      )
                    }
                    className="row-interactive group flex w-full items-center justify-between gap-3 px-5 py-2.5 text-left"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <CategoryPill category={article.category} />
                      <span className="truncate text-[12.5px] text-[var(--text-primary)] group-hover:text-[var(--silverpalace-accent)] transition-colors">
                        {article.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {dateLabel && (
                        <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                          {dateLabel}
                        </span>
                      )}
                      <ArrowUpRight className="h-3 w-3 text-[var(--text-subtle)] opacity-60 group-hover:opacity-100" />
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Compact installation summary footer row */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--bg-sidebar)]/35 px-5 py-2.5 text-[11.5px]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--text-muted)] min-w-0">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    launcherReady ? "bg-[#82be90]" : "bg-[#d6b46a]"
                  )}
                />
                <span className="text-[var(--text-secondary)]">
                  {installed && launcherReady
                    ? "Client & launcher ready"
                    : installed
                    ? "Client installed · Launcher missing"
                    : launcherReady
                    ? "Launcher ready"
                    : "Not installed"}
                </span>
              </span>
              {launcherReady && install?.launcher_version && (
                <span className="font-mono-tech text-[11px] text-[var(--text-subtle)]">
                  Launcher v{install.launcher_version}
                </span>
              )}
              {launcherReady &&
                launcherCheck?.update_available === true &&
                launcherCheck.latest_version && (
                  <span className="text-[#e6c989]">
                    v{launcherCheck.latest_version} available
                  </span>
                )}
            </div>
            <button
              type="button"
              onClick={onOpenGameTab}
              className="btn-press group inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <span>Installation details</span>
              <ChevronRight className="h-3 w-3 text-[var(--text-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
});
