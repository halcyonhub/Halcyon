import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import NumberFlow from "@number-flow/react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowUpRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  Gift,
  Plus,
  RefreshCw,
  Sparkles,
  X,
} from "./icons";
import { halcyonToast } from "../lib/halcyonToast";
import { collapseRevealVariants, tickerFlowTimings } from "../lib/motion";
import { useVisualPrefs } from "../lib/preferences";
import {
  fetchActiveRedeemCodes,
  getUiState,
  redeemHoyolabCode,
  saveUiState,
  type GamePitySummary,
  type RedeemCodeEntry,
} from "../lib/tauri";
import { cachedFetch, invalidateCache } from "../lib/fetchCache";
import { GAMES, cn, formatRelativeTimestamp, type GameId } from "../lib/utils";
import { DotMatrixBar } from "./DotMatrixBar";
import { HalcyonSelect } from "./HalcyonSelect";
import { PixelLoader } from "./PixelLoader";
import {
  CORNER_DITHER_BR_MASK,
  ProfileDitherOverlay,
  hashProfileDitherOffset,
} from "./profiles/ProfilePrimitives";

type HoyoGameId = "GenshinImpact" | "StarRail" | "ZenlessZoneZero";
type PityBannerKey = "character" | "weapon" | "standard";

const HOYO_GAMES: HoyoGameId[] = [
  "GenshinImpact",
  "StarRail",
  "ZenlessZoneZero",
];

const PITY_BANNER_TABS: { key: PityBannerKey; label: string; shortLabel: string; title: string }[] = [
  { key: "character", label: "Char", shortLabel: "Char", title: "Character / Exclusive Event" },
  { key: "weapon", label: "Weapon", shortLabel: "Wpn", title: "Weapon / Light Cone / W-Engine" },
  { key: "standard", label: "Std", shortLabel: "Std", title: "Standard / Stellar / Stable" },
];

const REDEEMED_STORAGE_KEY = "halcyon.redeemedCodes.v1";

function loadRedeemedSet(): Set<string> {
  try {
    const raw = localStorage.getItem(REDEEMED_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed.map(String));
    }
  } catch {
    // ignore
  }
  return new Set();
}

function saveRedeemedSet(set: Set<string>) {
  try {
    localStorage.setItem(
      REDEEMED_STORAGE_KEY,
      JSON.stringify(Array.from(set).slice(-120))
    );
  } catch {
    // ignore
  }
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const el = document.createElement("textarea");
    el.value = text;
    el.setAttribute("readonly", "");
    el.style.position = "fixed";
    el.style.opacity = "0";
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

const CARD_DITHER_TR_MASK =
  "radial-gradient(ellipse 85% 82% at 100% 0%, black 0%, rgba(0, 0, 0, 0.48) 44%, transparent 78%)";
const CARD_DITHER_BR_MASK =
  "radial-gradient(ellipse 84% 82% at 100% 100%, black 0%, rgba(0, 0, 0, 0.48) 44%, transparent 78%)";
function redeemOriginFor(
  game: HoyoGameId,
  alreadyClaimed: boolean
): "redeemed" | "submitted" | "already" {
  if (alreadyClaimed) return "already";
  return game === "GenshinImpact" || game === "StarRail" || game === "ZenlessZoneZero"
    ? "submitted"
    : "redeemed";
}

function isHoyolabAuthErrorMessage(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes("cookie expired") ||
    lower.includes("cookie_token_v2") ||
    lower.includes("reconnect hoyolab") ||
    lower.includes("please log in") ||
    lower.includes("not connected")
  );
}

const CALM_AURA_DITHER_MASK =
  "radial-gradient(ellipse 88% 84% at 50% 50%, rgba(0, 0, 0, 0.36) 0%, rgba(0, 0, 0, 0.92) 56%, transparent 100%)";

function CalmDitherBox({
  backgroundPosition,
  className,
  showOrnament = false,
  children,
}: {
  backgroundPosition: string;
  className: string;
  showOrnament?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cn("relative flex flex-col items-center justify-center overflow-hidden rounded-lg text-center", className)}>
      <div
        aria-hidden="true"
        className="chrome-dither pointer-events-none absolute inset-0 opacity-[0.34]"
        style={{ maskImage: CALM_AURA_DITHER_MASK, WebkitMaskImage: CALM_AURA_DITHER_MASK, backgroundPosition }}
      />
      {showOrnament && (
        <span className="font-mono-tech relative z-10 text-[10px] text-[var(--text-subtle)] opacity-60">
          ·  ∘  ┄┄┄┄┄  ∘  ·
        </span>
      )}
      {children}
    </div>
  );
}

/* ===========================
   1-CLICK REDEEM CODES WIDGET
=========================== */

export interface RedeemCodesWidgetProps {
  connected: boolean;
  onOpenSettings: () => void;
  cols?: number;
  rows?: number;
  config?: Record<string, unknown>;
}

export function RedeemCodesWidget({
  connected,
  onOpenSettings,
  cols,
  rows,
  config,
}: RedeemCodesWidgetProps) {
  const [codes, setCodes] = useState<RedeemCodeEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [redeemed, setRedeemed] = useState<Set<string>>(loadRedeemedSet);
  const [claimOrigin, setClaimOrigin] = useState<
    Record<string, "redeemed" | "submitted" | "already" | "manual">
  >({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [customGame, setCustomGame] = useState<HoyoGameId>("GenshinImpact");
  const [customCode, setCustomCode] = useState("");
  const [hideClaimed, setHideClaimed] = useState<boolean>(() =>
    Boolean(config?.hideClaimed)
  );
  const [customFormOpen, setCustomFormOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const loadReqIdRef = useRef(0);

  const isNarrow = cols !== undefined && cols <= 2;
  const isCompact = rows === 1 || isNarrow;

  useEffect(() => {
    if (typeof config?.hideClaimed === "boolean") {
      setHideClaimed(config.hideClaimed);
    }
  }, [config?.hideClaimed]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const persistRedeemed = (next: Set<string>) => {
    const arr = Array.from(next).slice(-120);
    saveRedeemedSet(next);
    invalidateCache("ui-state");
    saveUiState({ redeemedCodes: arr }).catch(() => {});
  };

  const loadCodes = async (force = false) => {
    const reqId = ++loadReqIdRef.current;
    setLoading(true);
    try {
      const list = await cachedFetch(
        "active-redeem-codes",
        5 * 60_000,
        fetchActiveRedeemCodes,
        force
      );
      if (!mountedRef.current || reqId !== loadReqIdRef.current) return;
      setCodes(list);
    } catch {
      // ignore network error cleanly
    } finally {
      if (mountedRef.current && reqId === loadReqIdRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    void loadCodes(false);
    // Sync claimed codes with shared %APPDATA%\Halcyon\ui_state.json (Desktop <-> Tailscale)
    let active = true;
    cachedFetch("ui-state", 15_000, getUiState)
      .then((saved) => {
        if (!active || !saved || !Array.isArray(saved.redeemedCodes)) return;
        const remote = saved.redeemedCodes.map(String);
        setRedeemed((prev) => {
          const merged = new Set(prev);
          let changed = false;
          for (const k of remote) {
            if (!merged.has(k)) {
              merged.add(k);
              changed = true;
            }
          }
          if (changed) {
            saveRedeemedSet(merged);
            return merged;
          }
          // If local had codes missing on disk, push merged set up
          if (merged.size > remote.length) {
            invalidateCache("ui-state");
            saveUiState({ redeemedCodes: Array.from(merged).slice(-120) }).catch(() => {});
          }
          return prev;
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const markRedeemed = (
    key: string,
    origin: "redeemed" | "submitted" | "already" | "manual" = "manual"
  ) => {
    setClaimOrigin((prev) => ({ ...prev, [key]: origin }));
    setRedeemed((prev) => {
      const next = new Set(prev);
      next.add(key);
      persistRedeemed(next);
      return next;
    });
  };

  const unmarkRedeemed = (key: string) => {
    setClaimOrigin((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setRedeemed((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      persistRedeemed(next);
      return next;
    });
  };

  const handleCopyCode = async (key: string, code: string) => {
    const ok = await copyTextToClipboard(code);
    if (!ok) {
      halcyonToast.error("Could not copy code", {
        category: "Redeem",
        description:
          "Clipboard access was blocked — try copying the code manually.",
      });
      return;
    }
    if (!mountedRef.current) return;
    setCopiedKey(key);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) {
        setCopiedKey((cur) => (cur === key ? null : cur));
      }
      copyTimerRef.current = null;
    }, 1500);
    halcyonToast.info("Redeem code copied", {
      category: "Redeem",
      description: `Copied ${code} to your clipboard.`,
    });
  };

  const handleRedeemOne = async (game: HoyoGameId, code: string) => {
    const clean = code.trim();
    if (!clean) return;
    const key = `${game}:${clean.toUpperCase()}`;
    setBusyKey(key);
    try {
      const res = await redeemHoyolabCode(game, clean);
      const origin = redeemOriginFor(game, res.already_claimed);
      if (mountedRef.current) markRedeemed(key, origin);
      if (origin === "already") {
        halcyonToast.info(`${GAMES[game].shortName} code already claimed`, {
          category: "Redeem",
          description: `${clean} was already redeemed on this HoYoLAB account.`,
        });
      } else {
        const isSubmitted = origin === "submitted";
        halcyonToast.success(
          `${GAMES[game].shortName} code ${isSubmitted ? "submitted" : "redeemed"}`,
          {
            category: "Redeem",
            description: `${clean}: ${
              res.message ||
              (isSubmitted
                ? "Rewards will arrive in your in-game mailbox shortly."
                : "Rewards sent to your in-game mailbox.")
            }`,
          }
        );
      }
    } catch (err) {
      const detail =
        err instanceof Error
          ? err.message
          : typeof err === "string"
          ? err
          : "Redemption failed";
      halcyonToast.error(`${GAMES[game].shortName} redemption failed`, {
        category: "Redeem",
        description: `${clean}: ${detail}`,
      });
    } finally {
      if (mountedRef.current) setBusyKey(null);
    }
  };

  const sortedCodes = useMemo(() => {
    const entries = codes.map((entry, idx) => {
      const key = `${entry.game}:${entry.code.toUpperCase()}`;
      return { entry, key, isDone: redeemed.has(key), idx };
    });
    entries.sort((a, b) => {
      if (a.isDone !== b.isDone) return a.isDone ? 1 : -1;
      return a.idx - b.idx;
    });
    return entries;
  }, [codes, redeemed]);

  const unredeemed = useMemo(
    () => sortedCodes.filter((c) => !c.isDone).map((c) => c.entry),
    [sortedCodes]
  );

  const visibleCodes = useMemo(
    () => (hideClaimed ? sortedCodes.filter((c) => !c.isDone) : sortedCodes),
    [sortedCodes, hideClaimed]
  );

  const handleRedeemAll = async () => {
    const queue = [...unredeemed];
    if (queue.length === 0) return;
    setBusyKey("__all__");
    setBatchProgress({ current: 1, total: queue.length });
    let okCount = 0;
    let alreadyCount = 0;
    let errCount = 0;
    let firstError: string | null = null;
    let abortedForAuth = false;
    try {
      for (let i = 0; i < queue.length; i++) {
        if (!mountedRef.current) break;
        setBatchProgress({ current: i + 1, total: queue.length });
        const entry = queue[i];
        const key = `${entry.game}:${entry.code.toUpperCase()}`;
        try {
          const res = await redeemHoyolabCode(entry.game, entry.code);
          const origin = redeemOriginFor(entry.game, res.already_claimed);
          if (mountedRef.current) markRedeemed(key, origin);
          if (origin === "already") alreadyCount += 1;
          else okCount += 1;
        } catch (err) {
          errCount += 1;
          const detail =
            err instanceof Error
              ? err.message
              : typeof err === "string"
              ? err
              : "Redemption failed";
          if (!firstError) firstError = detail;
          if (isHoyolabAuthErrorMessage(detail)) {
            abortedForAuth = true;
            break;
          }
        }
        // HoYoLAB enforces ~5s cooldown between consecutive cdkey calls
        if (i < queue.length - 1 && mountedRef.current) {
          await new Promise((r) => setTimeout(r, 5200));
        }
      }
    } finally {
      if (mountedRef.current) {
        setBatchProgress(null);
        setBusyKey(null);
      }
    }
    if (abortedForAuth && okCount === 0 && alreadyCount === 0) {
      halcyonToast.error("HoYoLAB authentication required", {
        category: "Redeem",
        description:
          firstError ||
          "HoYoLAB cookie expired or missing cookie_token_v2 — reconnect HoYoLAB in Settings.",
      });
    } else if (okCount > 0) {
      halcyonToast.success("Batch redemption finished", {
        category: "Redeem",
        description: `Submitted ${okCount} code${okCount === 1 ? "" : "s"}${
          alreadyCount > 0 ? ` · ${alreadyCount} already claimed` : ""
        }${errCount > 0 ? ` · ${errCount} failed` : ""}${
          abortedForAuth && firstError ? ` (${firstError})` : ""
        }.`,
      });
    } else if (alreadyCount > 0 && errCount === 0) {
      halcyonToast.info("No new codes to claim", {
        category: "Redeem",
        description: "All active redeem codes were already claimed on your account.",
      });
    } else if (errCount > 0) {
      halcyonToast.warning("Redemption finished with errors", {
        category: "Redeem",
        description: firstError
          ? `${errCount} code${errCount === 1 ? "" : "s"} failed — ${firstError}`
          : `${errCount} code${errCount === 1 ? "" : "s"} failed — reconnect HoYoLAB in Settings and retry.`,
      });
    }
  };

  const showCustomForm = !isCompact || customFormOpen;
  const isCalmState = !connected || codes.length === 0 || visibleCodes.length === 0;

  return (
    <div className="surface-card surface-dot-grid relative rounded-xl border border-white/[0.07] p-4 h-full flex flex-col overflow-hidden">
      {!isCalmState && (
        <div
          aria-hidden="true"
          className="chrome-dither pointer-events-none absolute right-0 top-0 h-28 max-h-[70%] w-52 max-w-[70%] opacity-[0.28]"
          style={{
            maskImage: CARD_DITHER_TR_MASK,
            WebkitMaskImage: CARD_DITHER_TR_MASK,
            backgroundPosition: "52px 118px",
          }}
        />
      )}
      <div className="relative z-10 flex items-center justify-between gap-2 mb-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Gift className="h-3.5 w-3.5 text-[var(--tone-warning)] shrink-0" />
          <h3 className="text-[13px] font-medium text-[var(--text-primary)] truncate">
            Redeem codes
          </h3>
          {unredeemed.length > 0 && (
            <span className="tabular-nums-ui rounded-full bg-[var(--tone-warning)]/14 px-1.5 py-0.5 text-[10px] font-medium text-[var(--tone-warning)] shrink-0">
              {unredeemed.length}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {connected && (codes.length > 0 || hideClaimed) && (
            <button
              type="button"
              onClick={() => setHideClaimed((v) => !v)}
              title={hideClaimed ? "Show claimed codes" : "Hide claimed codes"}
              aria-pressed={hideClaimed}
              className={cn(
                "btn-press inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[10.5px] font-medium transition-colors",
                hideClaimed
                  ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)]"
                  : "text-[var(--text-subtle)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              )}
            >
              {hideClaimed ? (
                <Eye className="h-3 w-3 shrink-0" />
              ) : (
                <EyeOff className="h-3 w-3 shrink-0" />
              )}
              {!isNarrow && <span>Hide claimed</span>}
            </button>
          )}
          {connected && isCompact && (
            <button
              type="button"
              onClick={() => setCustomFormOpen((v) => !v)}
              title={customFormOpen ? "Hide custom code input" : "Redeem a custom code"}
              aria-expanded={customFormOpen}
              className={cn(
                "btn-press inline-flex h-6 items-center gap-0.5 rounded-md px-1.5 text-[10.5px] font-medium transition-colors",
                customFormOpen
                  ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)]"
                  : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              )}
            >
              {customFormOpen ? (
                <X className="h-3 w-3 shrink-0" />
              ) : (
                <Plus className="h-3 w-3 shrink-0" />
              )}
              {!isNarrow && <span>Custom</span>}
            </button>
          )}
          {connected && (unredeemed.length > 0 || busyKey === "__all__") && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              disabled={Boolean(busyKey)}
              onClick={() => void handleRedeemAll()}
              className="tabular-nums-ui inline-flex h-6 items-center gap-1 rounded-md bg-[var(--btn-primary-bg)] px-2 text-[10.5px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:opacity-45"
            >
              {busyKey === "__all__" && <PixelLoader variant="configuring" size={11} />}
              <span>
                {busyKey === "__all__"
                  ? batchProgress
                    ? `Redeeming ${batchProgress.current}/${batchProgress.total}…`
                    : "Redeeming…"
                  : "Redeem all"}
              </span>
            </motion.button>
          )}
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            disabled={loading}
            onClick={() => void loadCodes(true)}
            title="Refresh active codes"
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)] disabled:opacity-40"
          >
            {loading ? (
              <PixelLoader variant="verifying" size={12} />
            ) : (
              <RefreshCw className="h-3 w-3" />
            )}
          </motion.button>
        </div>
      </div>

      {!connected ? (
        <CalmDitherBox
          backgroundPosition="128px 64px"
          className="z-10 flex-1 px-2"
        >
          <p className="relative z-10 text-[12px] text-[var(--text-muted)]">
            Connect HoYoLAB in Settings to redeem Genshin, Star Rail, and ZZZ codes in 1 click.
          </p>
          <button
            type="button"
            onClick={onOpenSettings}
            className="btn-press relative z-10 mt-2.5 inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-3 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <span>Open Game Accounts</span>
            <ArrowUpRight className="h-3 w-3" />
          </button>
        </CalmDitherBox>
      ) : (
        <>
          <div className="relative z-10 flex-1 min-h-0 divide-y divide-[var(--border-subtle)] overflow-y-auto overflow-x-hidden pr-0.5">
            {codes.length === 0 ? (
              <CalmDitherBox
                backgroundPosition="184px 36px"
                className="min-h-[96px] py-6"
                showOrnament
              >
                <span className="relative z-10 mt-1.5 text-[11.5px] text-[var(--text-subtle)]">
                  {loading ? "Checking active codes..." : "No active codes right now."}
                </span>
              </CalmDitherBox>
            ) : visibleCodes.length === 0 ? (
              <CalmDitherBox
                backgroundPosition="28px 164px"
                className="min-h-[96px] py-5"
                showOrnament
              >
                <span className="relative z-10 mt-1 text-[11.5px] text-[var(--text-subtle)]">
                  All active codes claimed.
                </span>
                <button
                  type="button"
                  onClick={() => setHideClaimed(false)}
                  className="btn-press relative z-10 mt-1.5 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  Show claimed
                </button>
              </CalmDitherBox>
            ) : (
              visibleCodes.map(({ entry, key, isDone }) => {
                const isBusy = busyKey === key || busyKey === "__all__";
                const isCopied = copiedKey === key;
                const meta = GAMES[entry.game];
                return (
                  <div
                    key={key}
                    className={cn(
                      "flex items-center justify-between gap-2 py-1.5 text-[11.5px]",
                      isDone ? "opacity-75" : ""
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: meta.accent }}
                        />
                        <button
                          type="button"
                          onClick={() => void handleCopyCode(key, entry.code)}
                          title={`Copy ${entry.code}`}
                          className="group/code inline-flex items-center gap-1 min-w-0 rounded px-0.5 -mx-0.5 text-left hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--border-strong)]"
                        >
                          <span className="font-mono-tech text-[11.5px] font-medium text-[var(--text-primary)] truncate">
                            {entry.code}
                          </span>
                          {isCopied ? (
                            <Check className="h-2.5 w-2.5 shrink-0 text-[var(--tone-success)]" />
                          ) : (
                            <Copy className="h-2.5 w-2.5 shrink-0 text-[var(--text-subtle)] opacity-0 transition-opacity group-hover/code:opacity-100" />
                          )}
                        </button>
                        <span className="text-[10px] text-[var(--text-subtle)] shrink-0">
                          {meta.shortName}
                        </span>
                      </div>
                      {entry.rewards && (
                        <div className="mt-0.5 text-[10.5px] text-[var(--text-subtle)] truncate">
                          {entry.rewards}
                        </div>
                      )}
                    </div>

                    {isDone ? (
                      <button
                        type="button"
                        onClick={() => unmarkRedeemed(key)}
                        title={
                          claimOrigin[key] === "submitted"
                            ? "Submitted to HoYoLAB (already-used codes are silently ignored in-game). Click to undo."
                            : claimOrigin[key] === "already"
                            ? "Already redeemed on this account. Click to undo."
                            : "Marked as claimed. Click to undo."
                        }
                        className={cn(
                          "btn-press inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] shrink-0 hover:bg-[var(--bg-hover)]",
                          claimOrigin[key] === "already"
                            ? "text-[var(--text-muted)]"
                            : "text-[var(--tone-success)]"
                        )}
                      >
                        <Check className="h-3 w-3" />
                        <span>
                          {claimOrigin[key] === "already"
                            ? "Already claimed"
                            : claimOrigin[key] === "submitted"
                            ? "Submitted"
                            : "Claimed"}
                        </span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={Boolean(busyKey)}
                          onClick={() => markRedeemed(key, "manual")}
                          title="Already redeemed in-game — mark as claimed"
                          aria-label={`Mark ${entry.code} as already claimed`}
                          className="btn-press inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-subtle)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
                        >
                          <Check className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(busyKey)}
                          onClick={() => void handleRedeemOne(entry.game, entry.code)}
                          className="btn-press inline-flex h-6 shrink-0 items-center rounded-md bg-[var(--bg-elevated)] px-2 text-[10.5px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)] disabled:opacity-45"
                        >
                          {isBusy ? "..." : "Redeem"}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <AnimatePresence initial={false}>
            {showCustomForm && (
              <motion.form
                key="custom-redeem-form"
                variants={collapseRevealVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!customCode.trim()) return;
                  const code = customCode.trim();
                  setCustomCode("");
                  void handleRedeemOne(customGame, code);
                }}
                className="relative z-10 flex items-center gap-1.5 shrink-0 overflow-hidden"
              >
                <HalcyonSelect
                  value={customGame}
                  searchable={false}
                  onChange={(v) => setCustomGame(v as HoyoGameId)}
                  options={HOYO_GAMES.map((g) => ({
                    value: g,
                    label: GAMES[g].shortName,
                  }))}
                  className={
                    isNarrow
                      ? "w-[78px] shrink-0"
                      : "w-[100px] sm:w-[100px] shrink-0"
                  }
                />
                <input
                  type="text"
                  value={customCode}
                  onChange={(e) => setCustomCode(e.target.value.toUpperCase())}
                  onKeyDown={(e) => {
                    if (e.key === "Escape" && isCompact) {
                      setCustomFormOpen(false);
                    }
                  }}
                  placeholder="Paste code..."
                  className="font-mono-tech h-8 flex-1 min-w-0 rounded-lg bg-[var(--bg-sidebar)] px-2.5 text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none border border-white/[0.07] focus:border-[var(--border-strong)]"
                />
                <motion.button
                  type="submit"
                  whileTap={{ scale: 0.97 }}
                  disabled={!customCode.trim() || Boolean(busyKey)}
                  className="inline-flex h-8 shrink-0 items-center rounded-lg border border-white/[0.07] bg-[var(--bg-elevated)] px-3 text-[11.5px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
                >
                  Redeem
                </motion.button>
              </motion.form>
            )}
          </AnimatePresence>
        </>
      )}
    </div>
  );
}

/* ===========================
   PITY / PULL COUNTER (DETAIL + WIDGET)
=========================== */

function softPityThreshold(hardPity: number): number {
  return hardPity <= 80 ? 63 : 74;
}

function computePityProgress(currentPity: number, hardPity: number) {
  const hard = Math.max(1, hardPity);
  const soft = softPityThreshold(hard);
  const pct = Math.min(100, Math.round((currentPity / hard) * 100));
  const softPct = Math.min(98, Math.max(2, (soft / hard) * 100));
  return { hard, soft, pct, softPct, inSoftPity: currentPity >= soft };
}

function PitySyncButton({
  syncing,
  enableAnimations,
  idleLabel,
  size,
  onClick,
}: {
  syncing: boolean;
  enableAnimations: boolean;
  idleLabel: string;
  size: "sm" | "md";
  onClick: () => void;
}) {
  return (
    <motion.button
      type="button"
      whileTap={enableAnimations ? { scale: 0.97 } : undefined}
      disabled={syncing}
      onClick={onClick}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-45",
        size === "md" ? "relative z-10 h-8 px-3 text-[12px]" : "h-7 px-2.5 text-[11.5px]"
      )}
    >
      {syncing ? (
        <PixelLoader variant="verifying" size={12} />
      ) : (
        <RefreshCw className="h-3 w-3" />
      )}
      <span>{syncing ? "Syncing..." : idleLabel}</span>
    </motion.button>
  );
}

function pityTone(pity: number, hardPity: number): string {
  if (pity >= softPityThreshold(hardPity)) return "text-[var(--tone-warning)]";
  return "text-[var(--text-primary)]";
}

function pullBadgeTone(pity: number, hardPity: number): string {
  if (pity <= 35) return "text-[#82be90] bg-[#82be90]/12";
  if (pity >= (hardPity <= 80 ? 66 : 75)) return "text-[#eba5ad] bg-[#eba5ad]/12";
  return "text-[var(--text-secondary)] bg-[var(--bg-elevated)]";
}

function pullTextTone(pity: number, hardPity: number): string {
  if (pity <= 35) return "text-[var(--tone-success)]";
  if (pity >= (hardPity <= 80 ? 66 : 75)) return "text-[var(--tone-error)]";
  return "text-[var(--text-secondary)]";
}

function parseBannerKey(raw: unknown): PityBannerKey {
  if (raw === "weapon" || raw === "standard" || raw === "character") return raw;
  return "character";
}

function VirtualizedPullHistoryList({
  items,
  hardPity,
}: {
  items: GamePitySummary["banners"][number]["recent_five_stars"];
  hardPity: number;
}) {
  const parentRef = useRef<HTMLDivElement | null>(null);
  const rowVirtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 26,
    overscan: 8,
  });

  return (
    <div
      ref={parentRef}
      className="mt-1.5 max-h-44 overflow-y-auto rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55"
    >
      <div
        className="relative w-full"
        style={{ height: `${rowVirtualizer.getTotalSize()}px` }}
      >
        {rowVirtualizer.getVirtualItems().map((virtualRow) => {
          const f = items[virtualRow.index];
          if (!f) return null;
          return (
            <div
              key={`${f.name}-${f.time}-${virtualRow.index}`}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                height: `${virtualRow.size}px`,
                transform: `translateY(${virtualRow.start}px)`,
              }}
              className="tabular-nums-ui flex items-center justify-between gap-2 border-b border-[var(--border-subtle)]/70 px-2 text-[10.5px]"
            >
              <span className="truncate text-[var(--text-primary)]" title={f.name}>
                {f.name}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                {f.time && (
                  <span className="text-[9.5px] text-[var(--text-subtle)]">
                    {f.time.split(" ")[0]}
                  </span>
                )}
                <span
                  className={cn(
                    "rounded px-1.5 py-0.5 text-[10px] font-medium leading-none",
                    pullBadgeTone(f.pity, hardPity)
                  )}
                >
                  {f.pity}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function GamePitySection({
  gameId,
  summary,
  syncing,
  onSync,
}: {
  gameId: GameId;
  summary?: GamePitySummary | null;
  syncing: boolean;
  onSync: (game: HoyoGameId) => Promise<void>;
}) {
  const { enableAnimations } = useVisualPrefs();
  const [expandedBanners, setExpandedBanners] = useState<Record<string, boolean>>({});

  if (
    gameId !== "GenshinImpact" &&
    gameId !== "StarRail" &&
    gameId !== "ZenlessZoneZero"
  ) {
    return null;
  }

  const accent = GAMES[gameId].accent;
  const hasPulls = (summary?.total_pulls ?? 0) > 0;
  const rarityLabel = gameId === "ZenlessZoneZero" ? "S-Rank" : "5★";
  const midLabel = gameId === "ZenlessZoneZero" ? "A-Rank" : "4★";
  const historyLabel =
    gameId === "GenshinImpact"
      ? "Wish"
      : gameId === "StarRail"
      ? "Warp"
      : "Signal Search";

  if (!hasPulls) {
    return (
      <section className="surface-card relative mt-4 overflow-hidden rounded-2xl border border-white/[0.07] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(300px 120px at 8% 50%, color-mix(in srgb, ${accent} 9%, transparent), transparent 74%)`,
          }}
        />
        <div className="relative z-10 flex items-center gap-3 min-w-0">
          <Sparkles className="h-4 w-4 shrink-0" style={{ color: accent }} />
          <div className="min-w-0">
            <div className="flex items-baseline gap-2 min-w-0">
              <h2 className="text-[13px] font-medium leading-snug text-[var(--text-primary)] truncate">
                Banner pity &amp; pull history
              </h2>
              {summary?.synced_at && (
                <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)] shrink-0">
                  · Synced {formatRelativeTimestamp(summary.synced_at)}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11.5px] leading-snug text-[var(--text-subtle)] truncate">
              Open {historyLabel} history in-game once on PC, then sync to track live {rarityLabel} pity and 50/50 status.
            </p>
          </div>
        </div>

        <PitySyncButton
          syncing={syncing}
          enableAnimations={enableAnimations}
          idleLabel="Sync from game cache"
          size="md"
          onClick={() => void onSync(gameId)}
        />
      </section>
    );
  }

  const visibleBanners = summary!.banners.filter(
    (b) => b.total_pulls > 0 || b.key === "character"
  );

  return (
    <section className="surface-card relative mt-4 overflow-hidden rounded-2xl border border-white/[0.07]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(460px 150px at 10% 0%, color-mix(in srgb, ${accent} 8%, transparent), transparent 72%)`,
        }}
      />

      {/* Unified header bar */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-3">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: accent }} />
            <h2 className="text-[13px] font-medium text-[var(--text-primary)] truncate">
              Banner pity &amp; pull history
            </h2>
          </div>
          <div className="tabular-nums-ui flex items-center gap-1.5 text-[11px] text-[var(--text-subtle)]">
            <span>
              <NumberFlow
                value={summary!.total_pulls}
                animated={enableAnimations}
                {...tickerFlowTimings}
              />{" "}
              total pulls
            </span>
            {summary?.synced_at && (
              <>
                <span aria-hidden="true">·</span>
                <span>Synced {formatRelativeTimestamp(summary.synced_at)}</span>
              </>
            )}
          </div>
        </div>

        <PitySyncButton
          syncing={syncing}
          enableAnimations={enableAnimations}
          idleLabel="Sync"
          size="sm"
          onClick={() => void onSync(gameId)}
        />
      </div>

      {/* 3-column hairline-divided banner matrix */}
      <div
        className={cn(
          "relative z-10 grid divide-y md:divide-y-0 md:divide-x divide-white/[0.06]",
          visibleBanners.length === 1
            ? "grid-cols-1"
            : visibleBanners.length === 2
            ? "grid-cols-1 md:grid-cols-2"
            : "grid-cols-1 md:grid-cols-3"
        )}
      >
        {visibleBanners.map((b) => {
          const { soft, pct, softPct, inSoftPity } = computePityProgress(
            b.current_pity,
            b.hard_pity
          );
          const isSparseBanner = b.recent_five_stars.length === 0;
          const showGuarantee =
            b.key === "character" || (b.key === "weapon" && b.guaranteed);
          const isExpanded = Boolean(expandedBanners[b.key]);

          return (
            <div
              key={b.key}
              className="relative overflow-hidden px-5 py-4 flex flex-col justify-between gap-3"
            >
              {isSparseBanner && (
                <ProfileDitherOverlay
                  className="right-0 bottom-0 h-16 w-32 max-w-[55%] opacity-[0.20]"
                  style={{
                    maskImage: CORNER_DITHER_BR_MASK,
                    WebkitMaskImage: CORNER_DITHER_BR_MASK,
                    backgroundPosition: hashProfileDitherOffset(
                      `pity-banner:${gameId}:${b.key}`
                    ),
                  }}
                />
              )}

              <div className="relative z-10">
                <div className="flex items-baseline justify-between gap-2 min-w-0">
                  <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                    {b.label}
                  </span>
                  <span className="tabular-nums-ui shrink-0 text-[11px] font-medium">
                    {inSoftPity && (
                      <span className="text-[var(--tone-warning)]">
                        Soft pity
                        {showGuarantee ? " · " : ""}
                      </span>
                    )}
                    {showGuarantee ? (
                      <span
                        className={
                          b.guaranteed
                            ? "text-[var(--tone-success)]"
                            : "text-[var(--text-subtle)]"
                        }
                      >
                        {b.guaranteed ? "Guaranteed" : "50/50"}
                      </span>
                    ) : !inSoftPity ? (
                      <span className="font-normal text-[var(--text-subtle)]">
                        Soft {soft}
                      </span>
                    ) : null}
                  </span>
                </div>

                <div className="tabular-nums-ui mt-2 flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline">
                    <span
                      className={cn(
                        "font-display text-[24px] font-semibold leading-none tracking-[-0.025em]",
                        pityTone(b.current_pity, b.hard_pity)
                      )}
                    >
                      <NumberFlow
                        value={b.current_pity}
                        animated={enableAnimations}
                        {...tickerFlowTimings}
                      />
                    </span>
                    <span className="ml-1.5 text-[12px] font-medium text-[var(--text-subtle)]">
                      / {b.hard_pity} {rarityLabel}
                    </span>
                  </div>
                  <span className="text-[11px] text-[var(--text-subtle)] shrink-0">
                    {midLabel}{" "}
                    <NumberFlow
                      value={b.four_star_pity}
                      animated={enableAnimations}
                      {...tickerFlowTimings}
                    />
                    /10
                  </span>
                </div>

                <div
                  className="mt-2.5"
                  title={`Soft pity starts at ${soft}/${b.hard_pity}`}
                >
                  <DotMatrixBar
                    percent={pct}
                    color={inSoftPity ? "var(--tone-warning)" : accent}
                    size="xs"
                    ticks={[softPct]}
                    ariaLabel={`${b.label} pity ${b.current_pity} of ${b.hard_pity}`}
                  />
                </div>
              </div>

              {b.recent_five_stars.length > 0 ? (
                <div className="relative z-10 border-t border-white/[0.05] pt-2.5">
                  <div className="space-y-1">
                    {b.recent_five_stars.slice(0, 3).map((f, idx) => (
                      <div
                        key={`${f.name}-${idx}`}
                        title={`${f.name} at ${f.pity} pity${f.time ? ` (${f.time})` : ""}`}
                        className="tabular-nums-ui flex items-center justify-between gap-2 text-[11px] leading-snug"
                      >
                        <span className="truncate text-[var(--text-secondary)]">
                          {f.name}
                        </span>
                        <span
                          className={cn(
                            "shrink-0 font-medium",
                            pullTextTone(f.pity, b.hard_pity)
                          )}
                        >
                          {f.pity}
                        </span>
                      </div>
                    ))}
                  </div>

                  {isExpanded && b.recent_five_stars.length > 3 && (
                    <VirtualizedPullHistoryList
                      items={b.recent_five_stars}
                      hardPity={b.hard_pity}
                    />
                  )}

                  <div className="tabular-nums-ui mt-2 flex items-center justify-between gap-2 text-[10.5px] text-[var(--text-subtle)]">
                    <span>
                      <NumberFlow
                        value={b.total_pulls}
                        animated={enableAnimations}
                        {...tickerFlowTimings}
                      />{" "}
                      pulls ·{" "}
                      <NumberFlow
                        value={b.recent_five_stars.length}
                        animated={enableAnimations}
                        {...tickerFlowTimings}
                      />{" "}
                      {rarityLabel}
                    </span>

                    <div className="flex items-center gap-2 shrink-0">
                      {b.avg_pity != null && b.avg_pity > 0 && (
                        <span>
                          Avg{" "}
                          <NumberFlow
                            value={b.avg_pity}
                            format={{ maximumFractionDigits: 1 }}
                            animated={enableAnimations}
                            {...tickerFlowTimings}
                          />
                        </span>
                      )}
                      {b.recent_five_stars.length > 3 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedBanners((prev) => ({
                              ...prev,
                              [b.key]: !prev[b.key],
                            }))
                          }
                          className="btn-press text-[10.5px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
                        >
                          {isExpanded
                            ? "Hide"
                            : `+${b.recent_five_stars.length - 3} more`}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="relative z-10 border-t border-white/[0.05] pt-2.5 tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                  <NumberFlow
                    value={b.total_pulls}
                    animated={enableAnimations}
                    {...tickerFlowTimings}
                  />{" "}
                  pulls tracked · No {rarityLabel} yet
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export interface PityTrackerWidgetProps {
  summaries: GamePitySummary[];
  syncingGame: string | null;
  onSync: (game: HoyoGameId) => Promise<void>;
  cols?: number;
  rows?: number;
  enabledGames?: GameId[];
  config?: Record<string, unknown>;
  onSelectGame?: (g: GameId) => void;
}

export function PityTrackerWidget({
  summaries,
  syncingGame,
  onSync,
  cols,
  rows,
  enabledGames,
  config,
  onSelectGame,
}: PityTrackerWidgetProps) {
  const { enableAnimations } = useVisualPrefs();
  const [bannerKey, setBannerKey] = useState<PityBannerKey>(() =>
    parseBannerKey(config?.defaultBanner)
  );
  const [syncingAll, setSyncingAll] = useState(false);

  useEffect(() => {
    if (config?.defaultBanner !== undefined) {
      setBannerKey(parseBannerKey(config.defaultBanner));
    }
  }, [config?.defaultBanner]);

  const displayedGames = useMemo<HoyoGameId[]>(() => {
    if (!enabledGames || enabledGames.length === 0) return HOYO_GAMES;
    const filtered = HOYO_GAMES.filter((g) => enabledGames.includes(g));
    return filtered.length > 0 ? filtered : HOYO_GAMES;
  }, [enabledGames]);

  const isNarrow = cols !== undefined && cols <= 2;
  const isTall = rows !== undefined && rows >= 2;
  const isWide = cols !== undefined && cols >= 4;
  const isRoomy = isTall || isWide;

  const rowsData = useMemo(
    () =>
      displayedGames.map((gid) => {
        const s = summaries.find((x) => x.game === gid);
        const banner = s?.banners.find((b) => b.key === bannerKey);
        const defaultHard = bannerKey === "weapon" ? 80 : 90;
        const showGuaranteeBadge =
          bannerKey === "character" ||
          (bannerKey === "weapon" &&
            (gid === "StarRail" ||
              gid === "ZenlessZoneZero" ||
              Boolean(banner?.guaranteed)));
        return {
          gid,
          meta: GAMES[gid],
          gameTotal: s?.total_pulls ?? 0,
          bannerTotal: banner?.total_pulls ?? 0,
          pity: banner?.current_pity ?? 0,
          hard: banner?.hard_pity ?? defaultHard,
          avgPity: banner?.avg_pity ?? null,
          guaranteed: banner?.guaranteed ?? false,
          showGuaranteeBadge,
          lastFive: banner?.recent_five_stars[0] ?? null,
        };
      }),
    [displayedGames, summaries, bannerKey]
  );

  const anySyncing = syncingAll || Boolean(syncingGame);

  const handleSyncAll = async () => {
    if (anySyncing) return;
    setSyncingAll(true);
    try {
      for (const gid of displayedGames) {
        await onSync(gid);
      }
    } finally {
      setSyncingAll(false);
    }
  };

  const isSparsePity =
    rowsData.every((r) => r.gameTotal === 0) ||
    rowsData.every((r) => r.bannerTotal === 0);

  return (
    <div className="surface-card surface-dot-grid relative rounded-xl border border-white/[0.07] p-4 h-full flex flex-col overflow-hidden">
      <div
        aria-hidden="true"
        className={cn(
          "chrome-dither pointer-events-none absolute right-0 bottom-0",
          isSparsePity
            ? "h-32 max-h-[82%] w-60 max-w-[78%] opacity-[0.34]"
            : "h-28 max-h-[70%] w-52 max-w-[68%] opacity-[0.28]"
        )}
        style={{
          maskImage: CARD_DITHER_BR_MASK,
          WebkitMaskImage: CARD_DITHER_BR_MASK,
          backgroundPosition: "204px 132px",
        }}
      />
      <div className="relative z-10 flex items-center justify-between gap-2 mb-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sparkles className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
          <h3 className="text-[13px] font-medium text-[var(--text-primary)] truncate">
            Banner pity
          </h3>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div
            role="tablist"
            aria-label="Banner type"
            className="inline-flex items-center rounded-md bg-[var(--bg-sidebar)] p-0.5 border border-[var(--border-hairline)]"
          >
            {PITY_BANNER_TABS.map((tab) => {
              const active = bannerKey === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  title={tab.title}
                  onClick={() => setBannerKey(tab.key)}
                  className={cn(
                    "btn-press rounded px-1.5 py-0.5 text-[10px] font-medium leading-none transition-colors",
                    active
                      ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)]"
                      : "text-[var(--text-subtle)] hover:text-[var(--text-primary)]"
                  )}
                >
                  {isNarrow ? tab.shortLabel : tab.label}
                </button>
              );
            })}
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            disabled={anySyncing}
            onClick={() => void handleSyncAll()}
            title="Sync all enabled games from local webcache"
            className={cn(
              "inline-flex h-6 items-center justify-center gap-1 rounded-md text-[10.5px] font-medium text-[var(--text-muted)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)] disabled:opacity-40",
              isNarrow ? "w-6" : "px-1.5"
            )}
          >
            {syncingAll ? (
              <PixelLoader variant="verifying" size={12} />
            ) : (
              <RefreshCw className="h-3 w-3 shrink-0" />
            )}
            {!isNarrow && <span>Sync all</span>}
          </motion.button>
        </div>
      </div>

      <div className="relative z-10 flex-1 min-h-0 divide-y divide-[var(--border-subtle)] overflow-y-auto overflow-x-hidden pr-0.5">
        {rowsData.map((r) => {
          const { hard, soft, pct, softPct } = computePityProgress(
            r.pity,
            r.hard
          );
          const busy = syncingGame === r.gid;
          const hasBannerPulls = r.bannerTotal > 0;
          const isSynced = r.gameTotal > 0;
          const clickable = Boolean(onSelectGame);

          const metaText =
            isRoomy && hasBannerPulls
              ? [
                  r.lastFive ? `Last: ${r.lastFive.name} · ${r.lastFive.pity}` : null,
                  r.avgPity != null && r.avgPity > 0
                    ? `Avg ${r.avgPity.toFixed(1)}`
                    : null,
                ].filter(Boolean)
              : [];

          return (
            <div
              key={r.gid}
              role={clickable ? "button" : undefined}
              tabIndex={clickable ? 0 : undefined}
              onClick={clickable ? () => onSelectGame?.(r.gid) : undefined}
              onKeyDown={
                clickable
                  ? (e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectGame?.(r.gid);
                      }
                    }
                  : undefined
              }
              className={cn(
                "rounded-md px-1.5",
                isTall ? "py-2.5" : "py-1.5",
                clickable
                  ? "row-interactive cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--border-strong)]"
                  : ""
              )}
            >
              <div className="flex items-center justify-between gap-2 text-[11.5px]">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: r.meta.accent }}
                  />
                  <span className="font-medium text-[var(--text-primary)] truncate">
                    {r.meta.shortName}
                  </span>
                  {hasBannerPulls && r.showGuaranteeBadge && (
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-0.5 text-[9.5px] font-medium shrink-0",
                        r.guaranteed
                          ? "bg-[#82be90]/14 text-[#82be90]"
                          : "bg-[var(--bg-elevated)] text-[var(--text-subtle)]"
                      )}
                    >
                      {r.guaranteed ? "Guar." : "50/50"}
                    </span>
                  )}
                </div>

                {isWide && !isTall && metaText.length > 0 && (
                  <div className="tabular-nums-ui flex items-center gap-2 min-w-0 text-[10.5px] text-[var(--text-subtle)] truncate">
                    {metaText.map((part, idx) => (
                      <span
                        key={idx}
                        className={idx === 0 ? "truncate" : "shrink-0"}
                      >
                        {part}
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-1.5 shrink-0">
                  {hasBannerPulls ? (
                    <span
                      className={cn(
                        "tabular-nums-ui text-[11.5px] font-semibold",
                        pityTone(r.pity, hard)
                      )}
                    >
                      <NumberFlow
                        value={r.pity}
                        animated={enableAnimations}
                        {...tickerFlowTimings}
                      />
                      /{hard}
                    </span>
                  ) : isSynced ? (
                    <span className="text-[10.5px] text-[var(--text-subtle)]">
                      No pulls
                    </span>
                  ) : (
                    <span className="text-[10.5px] text-[var(--text-subtle)]">
                      Not synced
                    </span>
                  )}
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.93 }}
                    disabled={anySyncing}
                    onClick={(e) => {
                      e.stopPropagation();
                      void onSync(r.gid);
                    }}
                    title={`Sync ${r.meta.shortName} pulls from game webcache`}
                    className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)] disabled:opacity-40"
                  >
                    {busy ? (
                      <PixelLoader variant="verifying" size={11} />
                    ) : (
                      <RefreshCw className="h-2.5 w-2.5" />
                    )}
                  </motion.button>
                </div>
              </div>

              {hasBannerPulls && (
                <div className="mt-1.5" title={`Soft pity at ${soft}/${hard}`}>
                  <DotMatrixBar
                    percent={pct}
                    color={r.pity >= soft ? "#d6b46a" : r.meta.accent}
                    size="xs"
                    ticks={[softPct]}
                    ariaLabel={`${r.meta.shortName} pity ${r.pity} of ${hard}`}
                  />
                </div>
              )}

              {isTall && metaText.length > 0 && (
                <div className="tabular-nums-ui mt-1.5 flex items-center justify-between gap-2 text-[10.5px] text-[var(--text-subtle)]">
                  <span className="truncate">{r.lastFive ? `Last: ${r.lastFive.name} · ${r.lastFive.pity}` : ""}</span>
                  {r.avgPity != null && r.avgPity > 0 && (
                    <span className="shrink-0">
                      Avg{" "}
                      <NumberFlow
                        value={r.avgPity}
                        format={{ maximumFractionDigits: 1 }}
                        animated={enableAnimations}
                        {...tickerFlowTimings}
                      />
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
