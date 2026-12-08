import { useEffect, useRef, useState } from "react";
import NumberFlow from "@number-flow/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  CalendarCheckIcon,
  Cancel01Icon,
  Download01Icon,
  FolderOpenIcon,
  PlayIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import {
  ActionIconSwap,
  AnimatedCheckmark,
  ArrowRightIcon,
  DotMatrixDitherBar,
  PixelLoader,
  StableLabel,
} from "../ui/Primitives";

const PATCH_ACCENT = "var(--accent-planet)";

const tickerFlowTimings = {
  spinTiming: { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
  transformTiming: { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
  opacityTiming: { duration: 150, easing: "ease-out" },
} as const;

const GIB = 1024 ** 3;
const PATCH_BYTES = 9.84 * GIB;
const START_PCT = 58;

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const decimals = unit >= 3 ? 2 : unit >= 2 ? 1 : 0;
  return `${value.toFixed(decimals)} ${units[unit]}`;
}

function formatEta(done: number, total: number, speed: number): string | null {
  if (speed <= 0 || total <= done) return null;
  const sec = Math.ceil((total - done) / speed);
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  const remSec = sec % 60;
  return `${mins}m ${remSec.toString().padStart(2, "0")}s`;
}

function PauseBarsIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <rect x="4" y="3" width="2.6" height="10" rx="1" />
      <rect x="9.4" y="3" width="2.6" height="10" rx="1" />
    </svg>
  );
}

type JobPhase = "queued" | "running" | "paused" | "done" | "cancelled";

interface CheckinRow {
  id: string;
  shortName: string;
  accent: string;
  totalDays: number;
  signed: boolean;
}

const INITIAL_CHECKINS: CheckinRow[] = [
  { id: "genshin", shortName: "Genshin", accent: "#e5bf6a", totalDays: 2, signed: false },
  { id: "hsr", shortName: "Star Rail", accent: "#b2a0eb", totalDays: 2, signed: false },
  { id: "zzz", shortName: "ZZZ", accent: "#ea9a5e", totalDays: 3, signed: true },
  { id: "endfield", shortName: "Endfield", accent: "#d9d47c", totalDays: 2, signed: false },
];

interface BotRow {
  id: string;
  name: string;
  game: string;
  accent: string;
  version: string;
  latest: string;
  upToDate: boolean;
}

const INITIAL_BOTS: BotRow[] = [
  { id: "bgi", name: "BetterGI", game: "Genshin", accent: "#e5bf6a", version: "v0.67.0", latest: "v0.67.0", upToDate: true },
  { id: "m7a", name: "March7thAssistant", game: "Star Rail", accent: "#b2a0eb", version: "v2026.12.2", latest: "v2026.12.2", upToDate: true },
  { id: "od", name: "OneDragon", game: "ZZZ", accent: "#ea9a5e", version: "v2.5.4", latest: "v2.6.1", upToDate: false },
];

export function UpdatesCheckinSlice() {
  const reduced = useReducedMotion();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(false);
  const [phase, setPhase] = useState<JobPhase>("queued");
  const [pct, setPct] = useState(START_PCT);
  const [speed, setSpeed] = useState(0);
  const [checking, setChecking] = useState(false);
  const [checkedNote, setCheckedNote] = useState(false);
  const [bots, setBots] = useState<BotRow[]>(INITIAL_BOTS);
  const [updatingBot, setUpdatingBot] = useState<string | null>(null);
  const timers = useRef<number[]>([]);
  const claimTimers = useRef<number[]>([]);

  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };

  const clearClaimTimers = () => {
    claimTimers.current.forEach((t) => window.clearTimeout(t));
    claimTimers.current = [];
  };

  useEffect(() => {
    const list = timers.current;
    return () => {
      list.forEach((t) => window.clearTimeout(t));
      clearClaimTimers();
    };
  }, []);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setInView(true);
      setPhase((p) => (p === "queued" ? "running" : p));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        const visible = Boolean(entry?.isIntersecting);
        setInView(visible);
        if (visible && (entry.intersectionRatio >= 0.3 || entry.intersectionRect.height >= 120)) {
          setPhase((p) => (p === "queued" ? "running" : p));
        }
      },
      { threshold: [0, 0.3] }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (phase !== "running" || !inView) return;
    if (pct >= 100) {
      const t = window.setTimeout(() => setPhase("done"), 380);
      return () => window.clearTimeout(t);
    }
    const id = window.setInterval(() => {
      setSpeed(38.4 * 1024 ** 2 + Math.random() * 9 * 1024 ** 2);
      setPct((p) => Math.min(100, p + 2.6 + Math.random() * 1.6));
    }, 380);
    return () => window.clearInterval(id);
  }, [phase, inView, pct >= 100]); // eslint-disable-line react-hooks/exhaustive-deps

  const shownPct = Math.round(pct);
  const doneBytes = (pct / 100) * PATCH_BYTES;
  const eta = phase === "running" ? formatEta(doneBytes, PATCH_BYTES, speed) : null;
  const updated = phase === "done";
  const jobVisible = phase === "queued" || phase === "running" || phase === "paused";

  const handleCheck = () => {
    if (checking || phase === "running") return;
    setChecking(true);
    later(() => {
      setChecking(false);
      if (phase === "cancelled") {
        setPct(START_PCT);
        setPhase("running");
      } else {
        setCheckedNote(true);
      }
    }, 900);
  };

  const handleUpdateBot = (id: string) => {
    if (updatingBot) return;
    setUpdatingBot(id);
    later(() => {
      setBots((prev) =>
        prev.map((b) => (b.id === id ? { ...b, version: b.latest, upToDate: true } : b))
      );
      setUpdatingBot(null);
    }, 640);
  };

  /* Check-ins: Optimistic UI + Deadlock-Free timer cleanup + Live-drawn checkmark feedback */
  const [rows, setRows] = useState<CheckinRow[]>(INITIAL_CHECKINS);
  const [claiming, setClaiming] = useState<string | null>(null);
  const pending = rows.filter((r) => !r.signed).length;
  const allClaimed = pending === 0;
  const outdatedBots = bots.filter((b) => !b.upToDate).length;

  const markSigned = (id: string) => {
    setRows((prev) =>
      prev.map((r) =>
        r.id === id && !r.signed ? { ...r, signed: true, totalDays: r.totalDays + 1 } : r
      )
    );
  };

  const handleClaimAll = () => {
    if (claiming === "All") return;
    const ids = rows.filter((r) => !r.signed).map((r) => r.id);
    if (ids.length === 0) return;
    clearClaimTimers();
    setClaiming("All");
    // Optimistic rapid cascade (starts immediately, zero sluggish hang)
    ids.forEach((id, i) => {
      const delay = i === 0 ? 90 : 90 + i * 120;
      claimTimers.current.push(
        window.setTimeout(() => {
          markSigned(id);
          if (i === ids.length - 1) setClaiming(null);
        }, delay)
      );
    });
  };

  const handleClaim = (id: string) => {
    // True Optimistic UI: single-row claim updates instantly with zero lockup of sibling rows
    markSigned(id);
  };

  const handleResetCheckins = () => {
    clearClaimTimers();
    setClaiming(null);
    setRows(INITIAL_CHECKINS);
  };

  return (
    <div ref={hostRef} className="surface-card overflow-hidden rounded-2xl bg-[var(--bg-surface)]">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
        {/* Left column: Game Client & File Integrity patcher */}
        <div className="flex flex-col justify-between gap-3.5 p-3.5 sm:gap-4 sm:p-5 lg:p-6">
          <div className="space-y-3.5 sm:space-y-4">
            {/* Header */}
            <div className="flex items-center justify-between gap-2.5">
              <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-planet-soft)] text-[var(--accent-planet)]">
                  <HugeiconsIcon icon={ShieldCheckIcon} size={16} strokeWidth={2} />
                </span>
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <h4 className="truncate text-[13.5px] font-medium text-[var(--text-primary)]">
                    Game Client &amp; File Integrity
                  </h4>
                  <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] font-medium whitespace-nowrap text-[var(--text-secondary)]">
                    Sophon
                  </span>
                  <span className="font-mono-tech rounded-full bg-[var(--accent-planet-soft)] px-2 py-0.5 text-[10px] font-medium whitespace-nowrap text-[var(--accent-planet)]">
                    Global
                  </span>
                </div>
              </div>

              <button
                type="button"
                disabled={checking || phase === "running"}
                onClick={handleCheck}
                className="pressable inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--btn-secondary-bg)] px-2.5 text-[11.5px] font-medium whitespace-nowrap text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--btn-secondary-hover)] disabled:cursor-default disabled:opacity-45"
              >
                <ActionIconSwap iconKey={checking ? "checking" : "idle"} className="h-3 w-3">
                  {checking ? (
                    <PixelLoader size={11} />
                  ) : (
                    <HugeiconsIcon icon={RefreshCwIcon} size={12} strokeWidth={2} />
                  )}
                </ActionIconSwap>
                <StableLabel labels={["Check", "Checking…"]} active={checking ? 1 : 0} />
              </button>
            </div>

            {/* Telemetry & install path tonal bar (locked height -> 0px shift on Check or completion) */}
            <div className="tabular-nums flex h-[54px] flex-col justify-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-3.5 text-[11.5px] text-[var(--text-muted)] sm:h-[38px] sm:flex-row sm:items-center sm:justify-between sm:gap-2">
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <HugeiconsIcon
                  icon={FolderOpenIcon}
                  size={13}
                  strokeWidth={2}
                  className="shrink-0 text-[var(--text-subtle)]"
                />
                <span className="font-mono-tech truncate text-[var(--text-secondary)]">
                  D:\HoYoPlay\games\Star Rail Games
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2 whitespace-nowrap">
                {updated ? (
                  <>
                    <span>
                      Installed <strong className="font-mono-tech text-[var(--text-primary)]">v3.8.0</strong>
                    </span>
                    <span className="font-mono-tech text-[var(--tone-success)]">· Up to date</span>
                  </>
                ) : (
                  <>
                    <span>
                      Installed <strong className="font-mono-tech text-[var(--text-primary)]">v3.7.0</strong>
                    </span>
                    <ArrowRightIcon size={11} className="text-[var(--text-subtle)]" />
                    <strong className="font-mono-tech text-[var(--accent-planet)]">v3.8.0</strong>
                    {checkedNote && <span className="text-[var(--text-subtle)]">· Verified</span>}
                  </>
                )}
              </span>
            </div>

            {/* Active job / completion / cancelled panel (locked h-[108px] -> 0px shift across all states) */}
            <div className="grid h-[108px] overflow-hidden">
              <AnimatePresence mode="sync" initial={false}>
                {jobVisible ? (
                  <motion.div
                    key="active"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.16 }}
                    className="col-start-1 row-start-1 flex h-[108px] flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-3.5 py-3 sm:px-4"
                  >
                    <div className="flex h-6 items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2">
                        <span style={{ color: PATCH_ACCENT }}>
                          <ActionIconSwap
                            iconKey={phase === "paused" ? "paused-ind" : "running-ind"}
                            className="h-[15px] w-[15px]"
                          >
                            {phase === "paused" ? (
                              <PauseBarsIcon />
                            ) : (
                              <PixelLoader size={14} color={PATCH_ACCENT} />
                            )}
                          </ActionIconSwap>
                        </span>
                        <span className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                          {phase === "paused" ? "Paused · Updating to 3.8.0" : "Updating to 3.8.0"}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2.5">
                        <NumberFlow
                          value={shownPct}
                          suffix="%"
                          {...tickerFlowTimings}
                          className="font-mono-tech tabular-nums inline-flex shrink-0 items-center text-[12px] font-semibold whitespace-nowrap text-[var(--text-primary)]"
                        />
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPhase((p) => (p === "paused" ? "running" : "paused"))}
                            title={phase === "paused" ? "Resume download" : "Pause download"}
                            aria-label={phase === "paused" ? "Resume download" : "Pause download"}
                            className="pressable inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                          >
                            <ActionIconSwap
                              iconKey={phase === "paused" ? "play" : "pause"}
                              className="h-3.5 w-3.5"
                            >
                              {phase === "paused" ? (
                                <HugeiconsIcon icon={PlayIcon} size={11} strokeWidth={2} className="fill-current" />
                              ) : (
                                <PauseBarsIcon />
                              )}
                            </ActionIconSwap>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPhase("cancelled")}
                            title="Cancel job"
                            aria-label="Cancel job"
                            className="pressable inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--tone-error)]/15 hover:text-[var(--tone-error)]"
                          >
                            <HugeiconsIcon icon={Cancel01Icon} size={11} strokeWidth={2} />
                          </button>
                        </div>
                      </div>
                    </div>

                    <DotMatrixDitherBar
                      percent={shownPct}
                      color={PATCH_ACCENT}
                      mode="matrix"
                      heightPx={22}
                      animated={phase === "running"}
                      ariaLabel="Updating to 3.8.0"
                    />

                    <div className="tabular-nums flex h-[16px] items-center justify-between gap-3 text-[11.5px] leading-[16px] text-[var(--text-muted)]">
                      <span className="truncate whitespace-nowrap">
                        <span className="text-[var(--text-secondary)]">{formatBytes(doneBytes)}</span> /{" "}
                        {formatBytes(PATCH_BYTES)}
                      </span>
                      <span className="shrink-0 whitespace-nowrap">
                        {phase === "paused" ? (
                          "Paused"
                        ) : phase === "queued" ? (
                          "Preparing…"
                        ) : (
                          <>
                            {speed > 0 && (
                              <span className="font-mono-tech text-[var(--text-secondary)]">
                                {(speed / 1024 ** 2).toFixed(1)} MB/s
                              </span>
                            )}
                            {speed > 0 && eta && " · "}
                            {eta && `${eta} left`}
                          </>
                        )}
                      </span>
                    </div>
                  </motion.div>
                ) : updated ? (
                  <motion.div
                    key="done"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.18 }}
                    className="col-start-1 row-start-1 relative flex h-[108px] flex-col justify-between overflow-hidden rounded-xl border border-[var(--tone-success)]/25 bg-[var(--tone-success)]/12 px-3.5 py-3 sm:px-4"
                  >
                    <div className="relative flex h-6 items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="inline-flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-full bg-[var(--tone-success)]/18 text-[var(--tone-success)]">
                          <HugeiconsIcon icon={Tick02Icon} size={11} strokeWidth={2.6} />
                        </span>
                        <span className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                          Updated to v3.8.0
                        </span>
                      </div>
                      <span className="font-mono-tech tabular-nums shrink-0 text-[12px] font-semibold text-[var(--tone-success)]">
                        100%
                      </span>
                    </div>
                    <DotMatrixDitherBar
                      percent={100}
                      color="var(--tone-success)"
                      mode="matrix"
                      heightPx={22}
                      animated={false}
                      ariaLabel="Updated to v3.8.0"
                    />
                    <div className="tabular-nums flex h-[16px] items-center justify-between gap-3 text-[11.5px] leading-[16px] text-[var(--text-muted)]">
                      <span className="truncate whitespace-nowrap">
                        <span className="text-[var(--text-secondary)]">{formatBytes(PATCH_BYTES)}</span> /{" "}
                        {formatBytes(PATCH_BYTES)}
                      </span>
                      <span className="shrink-0 whitespace-nowrap text-[var(--tone-success)]">
                        Verified · Ready
                      </span>
                    </div>
                  </motion.div>
                ) : (
                  <motion.div
                    key="cancelled"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.16 }}
                    className="col-start-1 row-start-1 flex h-[108px] items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-3.5 py-3 text-[12px] text-[var(--text-muted)] sm:px-4"
                  >
                    <span className="truncate">Update cancelled.</span>
                    <button
                      type="button"
                      onClick={() => {
                        setPct((p) => (p >= 98 ? START_PCT : p));
                        setPhase("running");
                      }}
                      className="pressable inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-md bg-[var(--accent-planet-soft)] px-2.5 text-[11px] font-medium whitespace-nowrap text-[var(--accent-planet)] hover:bg-[var(--accent-planet)]/20"
                    >
                      <HugeiconsIcon icon={PlayIcon} size={10} strokeWidth={2} className="fill-current" />
                      <span>Resume update</span>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Client verification queue: balances left & right columns cleanly with 0px shift */}
          <div className="border-t border-[var(--border-subtle)] pt-3.5">
            <div className="mb-2 flex h-[18px] items-center justify-between gap-2">
              <span className="truncate text-[12px] font-medium text-[var(--text-secondary)]">
                Client verification queue
              </span>
              <span className="font-mono-tech shrink-0 whitespace-nowrap text-[10.5px] text-[var(--text-subtle)] tabular-nums">
                {updated
                  ? "3 / 3 verified"
                  : phase === "paused"
                    ? "2 verified · 1 paused"
                    : phase === "cancelled"
                      ? "2 verified · 1 cancelled"
                      : "2 verified · 1 updating"}
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="flex h-[38px] items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-3 text-[12px]">
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#e5bf6a]"
                  />
                  <span className="truncate font-medium text-[var(--text-primary)]">
                    Genshin Impact
                  </span>
                </span>
                <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[10.5px]">
                  <span className="font-mono-tech text-[var(--text-muted)] tabular-nums">
                    v5.7.0
                  </span>
                  <span className="text-[var(--text-subtle)]">·</span>
                  <span className="font-medium text-[var(--tone-success)]">Files verified</span>
                </span>
              </div>

              <div className="flex h-[38px] items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-3 text-[12px]">
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#ea9a5e]"
                  />
                  <span className="truncate font-medium text-[var(--text-primary)]">
                    Zenless Zone Zero
                  </span>
                </span>
                <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[10.5px]">
                  <span className="font-mono-tech text-[var(--text-muted)] tabular-nums">
                    v2.1.0
                  </span>
                  <span className="text-[var(--text-subtle)]">·</span>
                  <span className="font-medium text-[var(--accent-planet)]">
                    Pre-download ready
                  </span>
                </span>
              </div>
            </div>

            <div className="mt-2.5 flex items-center justify-between gap-2 text-[10.5px] leading-[16px] text-[var(--text-subtle)]">
              <span className="truncate">Direct official CDNs · SHA-256 verified</span>
              <span className="font-mono-tech shrink-0 whitespace-nowrap text-[var(--text-muted)] tabular-nums">
                {updated ? "All current" : "Sophon chunked"}
              </span>
            </div>
          </div>
        </div>

        {/* Right column: Daily web check-ins + Community bots on a calm recessed tonal surface */}
        <div className="flex flex-col justify-between gap-5 border-t border-[var(--border-hairline)] bg-[var(--bg-recessed-soft)] p-3.5 sm:gap-6 sm:p-5 lg:border-t-0 lg:border-l lg:p-6">
          {/* Daily web check-ins (HoYoLAB + SKPort) */}
          <div className="relative -m-1.5 overflow-hidden rounded-xl p-1.5">
            <div
              aria-hidden="true"
              className={`bayer-corner-dither pointer-events-none absolute right-0 bottom-0 h-20 w-44 transition-opacity duration-300 ${
                allClaimed ? "opacity-[0.28]" : "opacity-[0.16]"
              }`}
            />

            <div className="relative z-10 mb-2.5 flex h-7 items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-[var(--text-subtle)]"
                >
                  <HugeiconsIcon icon={CalendarCheckIcon} size={14} strokeWidth={2} />
                </span>
                <h4 className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                  Daily web check-ins
                </h4>
              </div>
              <button
                type="button"
                disabled={Boolean(claiming) && !allClaimed}
                onClick={allClaimed ? handleResetCheckins : handleClaimAll}
                title={allClaimed ? "Reset check-ins demo" : "Claim all pending daily check-ins"}
                className={`pressable inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium whitespace-nowrap transition-[background-color,border-color,color] duration-200 disabled:cursor-default disabled:opacity-60 ${
                  allClaimed
                    ? "border-[var(--tone-success)]/35 bg-[var(--tone-success)]/14 text-[var(--tone-success)] hover:bg-[var(--tone-success)]/20"
                    : "border-transparent bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
                }`}
              >
                {allClaimed && <AnimatedCheckmark size={12} strokeWidth={2.4} />}
                <StableLabel
                  className="tabular-nums"
                  labels={[
                    <>
                      Claim all (<NumberFlow value={Math.max(1, pending)} {...tickerFlowTimings} />)
                    </>,
                    "Claiming…",
                    "All claimed",
                  ]}
                  active={allClaimed ? 2 : claiming === "All" ? 1 : 0}
                />
              </button>
            </div>

            <div className="relative z-10 grid grid-cols-2 gap-2">
              {rows.map((row) => {
                const busy = claiming === row.id || (claiming === "All" && !row.signed);
                return (
                  <div
                    key={row.id}
                    className={`relative flex h-[44px] items-center justify-between gap-1.5 overflow-hidden rounded-lg border px-2.5 text-[12px] transition-[border-color,background-color] duration-250 sm:px-3 ${
                      row.signed
                        ? "border-[var(--tone-success)]/28 bg-[var(--bg-surface)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-0 transition-opacity duration-300 ${
                        row.signed ? "opacity-100" : "opacity-0"
                      }`}
                      style={{
                        background:
                          "linear-gradient(90deg, transparent 35%, color-mix(in srgb, var(--tone-success) 7%, transparent) 100%)",
                      }}
                    />
                    <span className="relative z-10 flex min-w-0 items-center gap-1.5">
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: row.accent }}
                      />
                      <span className="truncate font-medium text-[var(--text-secondary)]">
                        {row.shortName}
                      </span>
                      <span className="tabular-nums shrink-0 text-[10.5px] text-[var(--text-subtle)]">
                        <NumberFlow value={row.totalDays} prefix="D" {...tickerFlowTimings} />
                      </span>
                    </span>
                    <div className="relative z-10 flex h-5 min-w-[44px] shrink-0 items-center justify-end">
                      <AnimatePresence initial={false}>
                        {row.signed ? (
                          <motion.span
                            key="signed"
                            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.78 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.78 }}
                            transition={{ type: "spring", duration: 0.28, bounce: 0 }}
                            title="Signed in"
                            className="absolute right-0 inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--tone-success)]/16 text-[var(--tone-success)]"
                          >
                            <AnimatedCheckmark size={12} strokeWidth={2.4} />
                          </motion.span>
                        ) : (
                          <motion.button
                            key="claim"
                            type="button"
                            onClick={() => handleClaim(row.id)}
                            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.88 }}
                            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                            className="pressable absolute right-0 inline-flex h-5 cursor-pointer items-center rounded border border-[var(--border-hairline)] bg-[var(--btn-secondary-bg)] px-2 text-[10.5px] font-medium whitespace-nowrap text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--btn-secondary-hover)]"
                          >
                            {busy ? <PixelLoader size={10} /> : "Claim"}
                          </motion.button>
                        )}
                      </AnimatePresence>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Community bots */}
          <div className="-m-1.5 rounded-xl p-1.5">
            <div className="mb-2.5 flex h-[20px] items-center justify-between gap-2">
              <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                Community bots
              </span>
              <span
                className={`font-mono-tech shrink-0 whitespace-nowrap text-[10.5px] tabular-nums transition-colors duration-200 ${
                  outdatedBots === 0 ? "text-[var(--tone-success)]" : "text-[var(--text-muted)]"
                }`}
              >
                {outdatedBots === 0 ? "All 7 bots up to date" : `${outdatedBots} update ready · 7 tracked`}
              </span>
            </div>

            <div className="space-y-1.5">
              {bots.map((bot) => {
                const busy = updatingBot === bot.id;
                const initialBot = INITIAL_BOTS.find((b) => b.id === bot.id) ?? bot;
                return (
                  <div
                    key={bot.id}
                    className={`relative flex h-[52px] items-center justify-between gap-2 overflow-hidden rounded-lg border bg-[var(--bg-surface)] px-3 text-[12px] transition-[border-color] duration-250 ${
                      busy
                        ? "border-[var(--border-strong)]"
                        : bot.upToDate && !initialBot.upToDate
                          ? "border-[var(--tone-success)]/30"
                          : "border-[var(--border-subtle)]"
                    }`}
                  >
                    {/* Crisp bottom-edge install progress bar while updating */}
                    <AnimatePresence>
                      {busy && (
                        <motion.span
                          key="bot-progress"
                          aria-hidden="true"
                          initial={{ scaleX: 0, opacity: 0.95 }}
                          animate={{ scaleX: 1, opacity: 1 }}
                          exit={{ opacity: 0 }}
                          transition={{
                            scaleX: { duration: reduced ? 0.1 : 0.62, ease: [0.22, 1, 0.36, 1] },
                            opacity: { duration: 0.2 },
                          }}
                          className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] origin-left"
                          style={{ backgroundColor: bot.accent }}
                        />
                      )}
                    </AnimatePresence>

                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: bot.accent }}
                      />
                      <span className="truncate font-medium text-[var(--text-primary)]">
                        {bot.name}
                      </span>
                      <span className="hidden text-[11px] whitespace-nowrap text-[var(--text-subtle)] sm:inline">
                        {bot.game}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono-tech whitespace-nowrap text-[10.5px] text-[var(--text-muted)] tabular-nums">
                        {initialBot.version !== bot.latest ? (
                          <StableLabel
                            labels={[initialBot.version, bot.latest]}
                            active={bot.upToDate ? 1 : 0}
                          />
                        ) : (
                          bot.version
                        )}
                      </span>

                      {bot.upToDate ? (
                        <span className="inline-flex h-6 items-center gap-1 rounded-full border border-[var(--tone-success)]/28 bg-[var(--tone-success)]/14 px-2 text-[10px] font-medium whitespace-nowrap text-[var(--tone-success)] transition-[background-color,border-color,color] duration-200">
                          {!initialBot.upToDate ? (
                            <AnimatedCheckmark size={11} strokeWidth={2.4} />
                          ) : (
                            <span className="h-1 w-1 rounded-full bg-[var(--tone-success)]" />
                          )}
                          <span>Up to date</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(updatingBot)}
                          onClick={() => handleUpdateBot(bot.id)}
                          className="pressable inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-transparent bg-[var(--btn-primary-bg)] px-2 text-[10.5px] font-medium whitespace-nowrap text-[var(--btn-primary-text)] transition-[background-color,opacity] duration-150 hover:bg-[var(--btn-primary-hover)] disabled:opacity-75"
                        >
                          <ActionIconSwap iconKey={busy ? "installing" : "download"} className="h-3 w-3">
                            {busy ? (
                              <PixelLoader size={10} color="var(--btn-primary-text)" />
                            ) : (
                              <HugeiconsIcon icon={Download01Icon} size={11} strokeWidth={2} />
                            )}
                          </ActionIconSwap>
                          <StableLabel
                            labels={[`Update ${bot.latest}`, "Installing…"]}
                            active={busy ? 1 : 0}
                          />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
