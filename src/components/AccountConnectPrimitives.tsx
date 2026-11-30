import { useState, type ReactNode } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  ArrowUpRight,
  ChevronDown,
  ClipboardPaste,
  ExternalLink,
  Link2,
  LogIn,
  X,
} from "./icons";
import { toast } from "sonner";
import {
  cancelAccountLogin,
  isTauriEnv,
  openAccountLogin,
  type AccountLoginProvider,
} from "../lib/tauri";
import { GAMES, cn, type GameId } from "../lib/utils";
import { SecretField } from "./SecretField";
import { ThinkingOrb } from "./ThinkingOrb";

export function openExternalUrl(url: string) {
  if (isTauriEnv()) {
    openUrl(url).catch(() => window.open(url, "_blank", "noopener,noreferrer"));
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

function KeyCap({ children }: { children: ReactNode }) {
  return (
    <kbd className="font-mono-tech inline-flex h-[18px] min-w-[20px] items-center justify-center rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-1.5 text-[10px] font-medium text-[var(--text-primary)] shadow-[0_1px_0_rgba(0,0,0,0.28)]">
      {children}
    </kbd>
  );
}

function StepBadge({ n, accent }: { n: number; accent: string }) {
  return (
    <span
      style={{
        color: accent,
        borderColor: `${accent}44`,
        backgroundColor: `${accent}14`,
      }}
      className="tabular-nums-ui mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10.5px] font-semibold"
    >
      {n}
    </span>
  );
}

function DevToolsMiniGuide({
  mode,
  accent,
  domainLabel,
  targetName,
}: {
  mode: "network" | "cookies";
  accent: string;
  domainLabel: string;
  targetName: string;
}) {
  if (mode === "cookies") {
    return (
      <div className="mt-2 overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/90 text-[11px]">
        {/* Browser DevTools tab strip */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/70 px-2.5 py-1.5 text-[10.5px] text-[var(--text-subtle)]">
          <div className="flex items-center gap-3">
            <span>Console</span>
            <span>Network</span>
            <span
              style={{ color: accent, borderColor: accent }}
              className="border-b pb-0.5 font-medium"
            >
              Application
            </span>
          </div>
          <span className="text-[10px] text-[var(--text-subtle)]">
            Firefox: <strong className="font-medium text-[var(--text-muted)]">Storage</strong>
          </span>
        </div>

        {/* Miniature Application -> Cookies layout */}
        <div className="grid grid-cols-[minmax(0,130px)_1fr] divide-x divide-[var(--border-hairline)]">
          <div className="space-y-1 p-2 text-[10.5px] text-[var(--text-muted)]">
            <div className="text-[var(--text-subtle)]">▾ Cookies</div>
            <div
              style={{
                backgroundColor: `${accent}16`,
                color: "var(--text-primary)",
              }}
              className="truncate rounded px-1.5 py-0.5 font-mono-tech text-[10px]"
            >
              {domainLabel}
            </div>
          </div>

          <div className="p-2 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[9.5px] uppercase tracking-wider text-[var(--text-subtle)]">
              <span>Name</span>
              <span>Value</span>
            </div>
            <div
              style={{
                borderColor: `${accent}55`,
                backgroundColor: `${accent}12`,
              }}
              className="flex flex-wrap items-center justify-between gap-1.5 rounded border px-2 py-1"
            >
              <span className="font-mono-tech text-[10.5px] font-medium text-[var(--text-primary)]">
                {targetName}
              </span>
              <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                Double-click Value → Copy
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-2 overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/90 text-[11px]">
      {/* Browser DevTools tab strip */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/70 px-2.5 py-1.5 text-[10.5px] text-[var(--text-subtle)]">
        <div className="flex items-center gap-3">
          <span>Elements</span>
          <span>Console</span>
          <span
            style={{ color: accent, borderColor: accent }}
            className="border-b pb-0.5 font-medium"
          >
            Network
          </span>
          <span>Application</span>
        </div>
        <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[9.5px] text-[var(--text-secondary)]">
          Fetch/XHR
        </span>
      </div>

      {/* Miniature Network -> Request Headers -> Cookie layout */}
      <div className="grid grid-cols-[minmax(0,136px)_1fr] divide-x divide-[var(--border-hairline)]">
        <div className="space-y-1 p-2 text-[10px] text-[var(--text-subtle)]">
          <div className="text-[9.5px] uppercase tracking-wider">Requests</div>
          <div
            style={{
              backgroundColor: `${accent}16`,
              color: "var(--text-primary)",
            }}
            className="truncate rounded px-1.5 py-0.5 font-mono-tech"
          >
            {domainLabel}
          </div>
          <div className="truncate px-1.5 opacity-50">getUserInfo…</div>
        </div>

        <div className="p-2 space-y-1.5">
          <div className="text-[9.5px] uppercase tracking-wider text-[var(--text-subtle)]">
            Headers ▸ Request Headers
          </div>
          <div
            style={{
              borderColor: `${accent}55`,
              backgroundColor: `${accent}12`,
            }}
            className="flex flex-wrap items-center justify-between gap-1.5 rounded border px-2 py-1"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-mono-tech text-[10.5px] font-medium text-[var(--text-primary)]">
                {targetName}:
              </span>
              <span className="font-mono-tech text-[10px] text-[var(--text-subtle)] truncate">
                ••••••••••
              </span>
            </div>
            <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
              Right-click → Copy value
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export interface BrowserAccountConnectFlowProps {
  provider: AccountLoginProvider;
  serviceName: string;
  accent: string;
  siteUrl: string;
  siteLabel: string;
  waitingHint: string;
  step1Hint: string;
  manualMode: "network" | "cookies";
  devtoolsDomain: string;
  devtoolsTarget: string;
  manualPlaceholder: string;
  manualAriaLabel: string;
  emptyErrorText: string;
  onConnect: (capturedValue: string) => Promise<void>;
}

export function BrowserAccountConnectFlow({
  provider,
  serviceName,
  accent,
  siteUrl,
  siteLabel,
  waitingHint,
  step1Hint,
  manualMode,
  devtoolsDomain,
  devtoolsTarget,
  manualPlaceholder,
  manualAriaLabel,
  emptyErrorText,
  onConnect,
}: BrowserAccountConnectFlowProps) {
  const inDesktopApp = isTauriEnv();
  const [signingIn, setSigningIn] = useState(false);
  const [manualOpen, setManualOpen] = useState(!inDesktopApp);
  const [manualInput, setManualInput] = useState("");
  const [connectingManual, setConnectingManual] = useState(false);

  const handleBrowserSignIn = async () => {
    setSigningIn(true);
    try {
      const captured = await openAccountLogin(provider);
      await onConnect(captured);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // Silent exit if the user intentionally closed the login popup or clicked Cancel
      if (!msg.toLowerCase().includes("cancelled")) {
        toast.error(msg || `Could not sign in to ${serviceName}`);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleCancelSignIn = async () => {
    try {
      await cancelAccountLogin();
    } catch {
      // ignore
    }
  };

  const handlePasteClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        toast.info("Your clipboard is empty");
        return;
      }
      setManualInput(text.trim());
      toast.success("Pasted from clipboard");
    } catch {
      toast.error("Couldn't read clipboard — press Ctrl+V in the box instead");
    }
  };

  const handleManualConnect = async () => {
    const trimmed = manualInput.trim();
    if (!trimmed) {
      toast.error(emptyErrorText);
      return;
    }
    setConnectingManual(true);
    try {
      await onConnect(trimmed);
      setManualInput("");
    } finally {
      setConnectingManual(false);
    }
  };

  return (
    <div className="p-5 space-y-3.5">
      {/* Primary 1-click browser sign-in */}
      {inDesktopApp ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            {signingIn ? (
              <>
                <div
                  style={{
                    borderColor: `${accent}55`,
                    backgroundColor: `${accent}12`,
                  }}
                  className="inline-flex h-9 items-center gap-2 rounded-lg border px-3.5 text-[12.5px] font-medium text-[var(--text-primary)]"
                >
                  <ThinkingOrb variant="braille" color={accent} />
                  <span>Waiting for {serviceName} sign-in…</span>
                </div>
                <button
                  type="button"
                  onClick={handleCancelSignIn}
                  className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Cancel</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleBrowserSignIn}
                className="btn-press btn-tactile inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[12.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Sign in to {serviceName}</span>
              </button>
            )}
          </div>

          {signingIn && (
            <p className="m-0 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
              {waitingHint}
            </p>
          )}
        </div>
      ) : (
        <p className="m-0 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
          One-click sign-in is available in the Halcyon desktop app. You can paste your session below from a browser instead.
        </p>
      )}

      {/* Collapsible manual fallback */}
      <div className="pt-0.5">
        <button
          type="button"
          onClick={() => setManualOpen((o) => !o)}
          className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
        >
          <ChevronDown
            className={cn(
              "h-3 w-3 transition-transform duration-150",
              manualOpen ? "" : "-rotate-90"
            )}
          />
          <span>
            {inDesktopApp
              ? "Having trouble or already signed in elsewhere? Connect manually"
              : `How to connect ${serviceName} manually`}
          </span>
        </button>

        <div className="collapsible-grid" data-open={manualOpen}>
          <div>
            <div className="surface-strip mt-2.5 rounded-lg p-3.5 space-y-3.5">
              {/* Step 1 */}
              <div className="flex items-start gap-2.5">
                <StepBadge n={1} accent={accent} />
                <div className="min-w-0 flex-1 space-y-1.5 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>Open the site and sign in:</span>
                    <button
                      type="button"
                      onClick={() => openExternalUrl(siteUrl)}
                      className="btn-press inline-flex h-6 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
                    >
                      <span>{siteLabel}</span>
                      <ExternalLink className="h-2.5 w-2.5 text-[var(--text-muted)]" />
                    </button>
                  </div>
                  <p className="m-0 text-[11.5px] text-[var(--text-muted)]">{step1Hint}</p>
                </div>
              </div>

              {/* Step 2 */}
              <div className="flex items-start gap-2.5">
                <StepBadge n={2} accent={accent} />
                <div className="min-w-0 flex-1 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                  {manualMode === "cookies" ? (
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                      <span>Press</span>
                      <KeyCap>F12</KeyCap>
                      <span>to open DevTools, click</span>
                      <strong className="font-medium text-[var(--text-primary)]">Application</strong>
                      <span className="text-[var(--text-muted)]">(or Storage in Firefox)</span>
                      <span>→</span>
                      <strong className="font-medium text-[var(--text-primary)]">Cookies</strong>
                      <span>, then copy the</span>
                      <span className="font-mono-tech text-[11.5px] text-[var(--text-primary)]">
                        {devtoolsTarget}
                      </span>
                      <span>value.</span>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                      <span>Press</span>
                      <KeyCap>F12</KeyCap>
                      <span>→ open the</span>
                      <strong className="font-medium text-[var(--text-primary)]">Network</strong>
                      <span>tab → press</span>
                      <KeyCap>F5</KeyCap>
                      <span>to refresh → click any</span>
                      <span className="font-mono-tech text-[11.5px] text-[var(--text-primary)]">
                        {devtoolsDomain}
                      </span>
                      <span>entry and copy its</span>
                      <strong className="font-medium text-[var(--text-primary)]">Cookie</strong>
                      <span>value under Request Headers.</span>
                    </div>
                  )}

                  <DevToolsMiniGuide
                    mode={manualMode}
                    accent={accent}
                    domainLabel={devtoolsDomain}
                    targetName={devtoolsTarget}
                  />
                </div>
              </div>

              {/* Step 3 */}
              <div className="flex items-start gap-2.5">
                <StepBadge n={3} accent={accent} />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                    <SecretField
                      size="sm"
                      kind="token"
                      value={manualInput}
                      onChange={setManualInput}
                      placeholder={manualPlaceholder}
                      ariaLabel={manualAriaLabel}
                      className="flex-1 min-w-[200px]"
                    />
                    <button
                      type="button"
                      onClick={handlePasteClipboard}
                      title="Paste from clipboard"
                      className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                    >
                      <ClipboardPaste className="h-3.5 w-3.5" />
                      <span>Paste</span>
                    </button>
                    <button
                      type="button"
                      disabled={connectingManual || !manualInput.trim()}
                      onClick={handleManualConnect}
                      className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      <span>{connectingManual ? "Connecting…" : "Connect"}</span>
                    </button>
                  </div>
                  <p className="m-0 text-[11px] text-[var(--text-subtle)]">
                    Tip: You can paste just the value, the entire Request Headers block, or Copy as cURL — Halcyon extracts what it needs automatically.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ===========================
   DISMISSIBLE GAME OVERVIEW CONNECT BANNER
=========================== */

const STORAGE_OVERVIEW_CONNECT_DISMISSED = "halcyon.overviewConnectDismissed.v1";

function loadDismissedOverviewConnect(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_OVERVIEW_CONNECT_DISMISSED);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.filter((v): v is string => typeof v === "string"))
      : new Set();
  } catch {
    return new Set();
  }
}

function saveDismissedOverviewConnect(next: Set<string>) {
  try {
    localStorage.setItem(
      STORAGE_OVERVIEW_CONNECT_DISMISSED,
      JSON.stringify(Array.from(next))
    );
  } catch {
    // ignore storage quota errors
  }
}

interface OverviewConnectMeta {
  serviceName: string;
  title: string;
  subtitle: string;
  browserProvider?: AccountLoginProvider;
}

const OVERVIEW_CONNECT_META: Partial<Record<GameId, OverviewConnectMeta>> = {
  GenshinImpact: {
    serviceName: "HoYoLAB",
    title: "Connect HoYoLAB for live notes",
    subtitle:
      "See Original Resin, daily commissions, expeditions, Realm Currency, and claim daily check-in right here.",
    browserProvider: "hoyolab",
  },
  StarRail: {
    serviceName: "HoYoLAB",
    title: "Connect HoYoLAB for live notes",
    subtitle:
      "See Trailblaze Power, Reserve Power, Daily Training, Assignments, and claim daily check-in right here.",
    browserProvider: "hoyolab",
  },
  ZenlessZoneZero: {
    serviceName: "HoYoLAB",
    title: "Connect HoYoLAB for live notes",
    subtitle:
      "See Battery Charge, Engagement, Video Store, Scratch Card, and claim daily check-in right here.",
    browserProvider: "hoyolab",
  },
  Endfield: {
    serviceName: "SKPort",
    title: "Connect SKPort for live notes",
    subtitle:
      "See Sanity, Daily Activity, Protocol Pass, and claim daily SKPort check-in rewards right here.",
    browserProvider: "skport",
  },
  Arknights: {
    serviceName: "Yostar Passport",
    title: "Connect Yostar Passport for live notes",
    subtitle:
      "See Sanity, recovery timer, Recruitment slots, RIIC Base drones, LMD, and Orundum right here.",
  },
  Nikke: {
    serviceName: "BlaBlaLink",
    title: "Connect BlaBlaLink for live stats",
    subtitle:
      "See Outpost Defense level, Synchro Device, Campaign progress, and your Nikke roster right here.",
    browserProvider: "blablalink",
  },
};

const CONNECT_BANNER_DITHER_MASK =
  "radial-gradient(ellipse 85% 88% at 100% 0%, black 0%, rgba(0, 0, 0, 0.48) 44%, transparent 78%)";

function hashBannerDitherOffset(seed: string): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const x = (h >>> 0) % 240;
  const y = (((h >>> 8) ^ (h >>> 16)) >>> 0) % 240;
  return `${x}px ${y}px`;
}

export function GameOverviewConnectBanner({
  gameId,
  onDirectConnect,
  onOpenSettings,
}: {
  gameId: GameId;
  onDirectConnect?: (capturedValue: string) => Promise<void>;
  onOpenSettings?: () => void;
}) {
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() =>
    loadDismissedOverviewConnect()
  );
  const [signingIn, setSigningIn] = useState(false);

  const info = OVERVIEW_CONNECT_META[gameId];
  if (!info || dismissedIds.has(gameId)) return null;

  const accent = GAMES[gameId].accent;
  const canDirectSignIn =
    isTauriEnv() && Boolean(info.browserProvider) && Boolean(onDirectConnect);

  const handleDismiss = () => {
    const next = new Set(dismissedIds);
    next.add(gameId);
    setDismissedIds(next);
    saveDismissedOverviewConnect(next);
  };

  const handleDirectSignIn = async () => {
    if (!info.browserProvider || !onDirectConnect) return;
    setSigningIn(true);
    try {
      const captured = await openAccountLogin(info.browserProvider);
      await onDirectConnect(captured);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.toLowerCase().includes("cancelled")) {
        toast.error(msg || `Could not sign in to ${info.serviceName}`);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleCancel = async () => {
    try {
      await cancelAccountLogin();
    } catch {
      // ignore
    }
  };

  return (
    <section className="surface-card relative mt-4 overflow-hidden rounded-xl px-4 py-3.5 pr-10">
      <div
        aria-hidden="true"
        className="chrome-dither pointer-events-none absolute right-0 top-0 h-full w-60 max-w-[65%] opacity-[0.32]"
        style={{
          maskImage: CONNECT_BANNER_DITHER_MASK,
          WebkitMaskImage: CONNECT_BANNER_DITHER_MASK,
          backgroundPosition: hashBannerDitherOffset(`connect-banner:${gameId}`),
        }}
      />
      <button
        type="button"
        onClick={handleDismiss}
        title="Dismiss"
        aria-label={`Dismiss ${info.serviceName} prompt`}
        className="btn-press absolute right-2.5 top-2.5 z-10 inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-subtle)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      >
        <X className="h-3.5 w-3.5" />
      </button>

      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--text-primary)]">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: accent }}
            />
            <span>{info.title}</span>
          </div>
          <p className="m-0 text-[12px] leading-relaxed text-[var(--text-muted)]">
            {info.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canDirectSignIn ? (
            signingIn ? (
              <>
                <div
                  style={{
                    borderColor: `${accent}55`,
                    backgroundColor: `${accent}12`,
                  }}
                  className="inline-flex h-8 items-center gap-2 rounded-lg border px-3 text-[12px] font-medium text-[var(--text-primary)]"
                >
                  <ThinkingOrb variant="braille" color={accent} />
                  <span>Waiting…</span>
                </div>
                <button
                  type="button"
                  onClick={handleCancel}
                  className="btn-press inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3 w-3" />
                  <span>Cancel</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleDirectSignIn}
                  className="btn-press btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  <span>Sign in to {info.serviceName}</span>
                </button>
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="btn-press inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  >
                    <span>Manual setup</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </button>
                )}
              </>
            )
          ) : (
            onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="btn-press btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
              >
                <span>Connect {info.serviceName}</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            )
          )}
        </div>
      </div>
    </section>
  );
}
