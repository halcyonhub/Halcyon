import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  BellOffIcon,
  Image01Icon,
  MoonIcon,
  SendIcon,
  ViewIcon,
  ViewOffSlashIcon,
} from "@hugeicons/core-free-icons";
import {
  ActionIconSwap,
  AnimatedCheckmark,
  CozySegmented,
  CozySwitch,
  PixelLoader,
  SecretVeil,
  StableLabel,
} from "../ui/Primitives";

type EmbedKind = "daily" | "failure" | "stamina";

interface WebhookCfg {
  enabled: boolean;
  screenshot: boolean;
  compact: boolean;
  silent: boolean;
  quiet: boolean;
}

const INITIAL: WebhookCfg = {
  enabled: true,
  screenshot: true,
  compact: false,
  silent: true,
  quiet: false,
};

const RUN_ROWS = [
  { g: "Genshin Impact", short: "Genshin", d: "4m 10s" },
  { g: "Honkai: Star Rail", short: "Star Rail", d: "3m 24s" },
  { g: "Zenless Zone Zero", short: "ZZZ", d: "4m 08s" },
];

const BRAILLE_MASK = "⠒⠂⠌⠁⠅⠄⠓⠙⠄⠚⠛⠆⠂⠄⠁⠔⠏⠙⠎⠐⠋⠓⠄⠉⠊";

function ToggleRow({
  title,
  checked,
  onToggle,
}: {
  title: string;
  checked: boolean;
  onToggle: (next: boolean) => void;
}) {
  return (
    <div
      data-switch-row=""
      onClick={() => onToggle(!checked)}
      className="-mx-2 flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-2.5 select-none transition-colors duration-150 hover:bg-[var(--bg-hover)]/60"
    >
      <span className="min-w-0 truncate text-[12.5px] font-medium text-[var(--text-primary)]">
        {title}
      </span>
      <CozySwitch checked={checked} onChange={onToggle} label={title} />
    </div>
  );
}

function EmbedPreview({
  cfg,
  kind,
  justSent,
  impactTick,
  reduced,
}: {
  cfg: WebhookCfg;
  kind: EmbedKind;
  justSent: boolean;
  impactTick: number;
  reduced: boolean | null;
}) {
  const accent =
    kind === "failure"
      ? "var(--discord-err)"
      : kind === "stamina"
        ? "var(--discord-warn)"
        : "var(--discord-success)";
  const timestamp = justSent
    ? "Just now"
    : kind === "stamina"
      ? "Today at 7:22 AM"
      : "Today at 4:12 AM";

  return (
    <motion.div
      key={`discord-msg-${impactTick}`}
      initial={
        impactTick > 0 && !reduced
          ? { opacity: 0.72, y: 7, scale: 0.99 }
          : false
      }
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: "spring", duration: 0.34, bounce: 0 }}
      className="rounded-xl border border-[var(--discord-border)] bg-[var(--discord-bg)] px-3 py-3 text-[var(--discord-text)] sm:px-3.5"
    >
      <div className="flex items-start gap-2.5">
        <img
          src="./assets/icon-halcyon.png"
          alt="Halcyon webhook avatar"
          width={30}
          height={30}
          loading="lazy"
          decoding="async"
          className="h-7.5 w-7.5 shrink-0 rounded-full object-cover ring-1 ring-[var(--discord-border)]"
        />

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 leading-none">
            <span className="text-[12.5px] font-medium text-[var(--discord-text-hi)]">Halcyon</span>
            <span className="rounded-[3px] bg-[#5865f2] px-1 py-[2px] text-[9px] font-semibold tracking-wide text-[#eef4fb]">
              APP
            </span>
            <span className="tabular-nums text-[10.5px] text-[var(--discord-text-dim)]">{timestamp}</span>
            <AnimatePresence initial={false}>
              {cfg.silent && (
                <motion.span
                  key="silent"
                  initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  className="inline-flex items-center gap-1 rounded bg-[var(--discord-chip-bg)] px-1.5 py-0.5 text-[10px] text-[var(--discord-chip-text)]"
                >
                  <HugeiconsIcon icon={BellOffIcon} size={10} strokeWidth={2} />
                  <span>@silent</span>
                </motion.span>
              )}
              {cfg.quiet && (
                <motion.span
                  key="quiet"
                  initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  className="tabular-nums inline-flex items-center gap-1 rounded bg-[var(--discord-chip-bg)] px-1.5 py-0.5 text-[10px] text-[var(--discord-chip-text)]"
                >
                  <HugeiconsIcon icon={MoonIcon} size={10} strokeWidth={2} />
                  <span>Quiet 23:00–08:00</span>
                </motion.span>
              )}
            </AnimatePresence>
          </div>

          <div className="mt-2 grid max-w-[520px] items-start">
            <AnimatePresence mode="sync" initial={false}>
              <motion.div
                key={`${kind}-${cfg.compact ? "c" : "r"}`}
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
                transition={{ duration: reduced ? 0.1 : 0.18, ease: [0.22, 1, 0.36, 1] }}
                className="col-start-1 row-start-1 overflow-hidden rounded-[6px] border border-[var(--discord-border)] bg-[var(--discord-embed-bg)]"
                style={{ borderLeft: `3.5px solid ${accent}` }}
              >
              <div className="space-y-1.5 px-3 py-2.5 text-[12px] text-[var(--discord-text)] sm:space-y-2">
                {kind === "daily" && (
                  <>
                    <div className="text-[10.5px] font-medium text-[var(--discord-text-muted)]">Daily run</div>
                    <div className="text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--discord-text-hi)]">
                      All 3 games cleared
                    </div>

                    {cfg.compact ? (
                      <div className="tabular-nums space-y-1 text-[11px] text-[var(--discord-text)]">
                        <div className="leading-relaxed">
                          {RUN_ROWS.map((r, i) => (
                            <span key={r.g} className="whitespace-nowrap">
                              {i > 0 && <span className="mx-1.5 text-[var(--discord-text-dim)]">·</span>}
                              <span className="text-[var(--discord-success)]">✓</span> {r.short}{" "}
                              <code className="font-mono-tech tabular-nums rounded bg-[var(--discord-well-bg)] px-1 py-0.5 text-[10px] text-[var(--discord-text-muted)]">
                                {r.d}
                              </code>
                            </span>
                          ))}
                        </div>
                        <div className="text-[10px] text-[var(--discord-text-dim)]">Finished in 11m 42s</div>
                      </div>
                    ) : (
                      <>
                        <div className="tabular-nums text-[11px] text-[var(--discord-text-muted)]">
                          Finished in <strong className="text-[var(--discord-text-hi)]">11m 42s</strong>
                        </div>
                        <div className="grid grid-cols-1 gap-1 sm:grid-cols-3 sm:gap-2">
                          {RUN_ROWS.map((row) => (
                            <div
                              key={row.g}
                              className="flex items-center justify-between gap-2 sm:block sm:min-w-0"
                            >
                              <div className="truncate text-[11px] font-semibold text-[var(--discord-text-hi)] sm:text-[10.5px]">{row.g}</div>
                              <div className="flex shrink-0 items-center gap-1 text-[10.5px] text-[var(--discord-success)] sm:mt-0.5">
                                <span>✓</span>
                                <code className="font-mono-tech tabular-nums rounded bg-[var(--discord-well-bg)] px-1 py-0.5 text-[10px] whitespace-nowrap text-[var(--discord-text-muted)]">
                                  {row.d}
                                </code>
                              </div>
                            </div>
                          ))}
                        </div>
                        <div
                          aria-hidden={!cfg.screenshot}
                          className={`grid transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                            cfg.screenshot ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                          }`}
                        >
                          <div className="overflow-hidden">
                            <div className="flex items-center justify-between gap-2 rounded-md bg-[var(--discord-well-bg)] px-2.5 py-1.5 text-[10.5px] text-[var(--discord-text-muted)]">
                              <span className="flex min-w-0 items-center gap-1.5">
                                <HugeiconsIcon icon={Image01Icon} size={13} strokeWidth={2} className="shrink-0 text-[var(--discord-success)]" />
                                <span className="font-mono-tech truncate text-[var(--discord-text-muted)]">
                                  genshin_0412.png
                                </span>
                              </span>
                              <span className="tabular-nums shrink-0 whitespace-nowrap text-[10px] text-[var(--discord-text-dim)]">1920×1080</span>
                            </div>
                          </div>
                        </div>
                      </>
                    )}
                  </>
                )}

                {kind === "failure" && (
                  <>
                    <div className="text-[10.5px] font-medium text-[var(--discord-err)]">Failure alert</div>
                    <div className="text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--discord-text-hi)]">
                      BetterGI exited early on step 1
                    </div>
                    <div className="text-[11px] leading-relaxed text-[var(--discord-text-muted)]">
                      Genshin Impact update prompt blocked login. Remaining steps skipped; PC kept awake for inspection.
                    </div>
                    <div className="font-mono-tech tabular-nums rounded bg-[var(--discord-well-bg)] px-2 py-1.5 text-[10px] text-[var(--discord-err)]">
                      exit_code=1 · logs\2026-12-04_0402_genshin.log
                    </div>
                  </>
                )}

                {kind === "stamina" && (
                  <>
                    <div className="text-[10.5px] font-medium text-[var(--discord-warn)]">Stamina overcap alert</div>
                    <div className="tabular-nums text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--discord-text-hi)]">
                      Original Resin at 188 / 200 (94%)
                    </div>
                    <div className="tabular-nums text-[11px] leading-relaxed text-[var(--discord-text-muted)]">
                      Caps in <strong className="text-[var(--discord-text-hi)]">1h 36m</strong> · Trailblaze Power 214/300 · Battery 180/240
                    </div>
                  </>
                )}

                <div className="tabular-nums pt-0.5 text-[10px] text-[var(--discord-text-dim)]">
                  Automated run • {timestamp}
                </div>
              </div>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

export function DiscordPeekSlice() {
  const reduced = useReducedMotion();
  const [cfg, setCfg] = useState<WebhookCfg>(INITIAL);
  const [kind, setKind] = useState<EmbedKind>("daily");
  const [revealed, setRevealed] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [impactTick, setImpactTick] = useState(0);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    const list = timers.current;
    return () => list.forEach((t) => window.clearTimeout(t));
  }, []);

  const update = (p: Partial<WebhookCfg>) => setCfg((prev) => ({ ...prev, ...p }));

  const handleTest = () => {
    if (sending || !cfg.enabled) return;
    setSending(true);
    setSent(false);
    timers.current.push(
      window.setTimeout(() => {
        setSending(false);
        setSent(true);
        setImpactTick((n) => n + 1);
        timers.current.push(window.setTimeout(() => setSent(false), 2200));
      }, 540)
    );
  };

  const paused = !cfg.enabled;
  const sendIconKey = sending ? "sending" : sent ? "sent" : "idle";

  return (
    <section className="surface-card overflow-hidden rounded-2xl bg-[var(--bg-surface)]">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        {/* Left panel: Live embed preview + Daily run / Failure / Stamina tabs + Send test */}
        <div className="flex min-w-0 flex-col justify-center gap-3.5 p-3.5 sm:gap-4 sm:p-5 lg:p-6">
          <div className="space-y-3.5 sm:space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div
                role="tablist"
                aria-label="Preview Discord notification type"
                className="inline-flex items-center gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-1"
              >
                {(
                  [
                    { id: "daily", label: "Daily run" },
                    { id: "failure", label: "Failure" },
                    { id: "stamina", label: "Stamina" },
                  ] as const
                ).map((tab) => {
                  const active = kind === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setKind(tab.id)}
                      className={`pressable relative cursor-pointer rounded-md px-3 py-1.5 text-[11.5px] font-medium whitespace-nowrap transition-colors duration-150 ${
                        active
                          ? "text-[var(--text-primary)]"
                          : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="discord-kind-pill"
                          transition={reduced ? { duration: 0 } : { type: "spring", duration: 0.34, bounce: 0 }}
                          className="absolute inset-0 rounded-md bg-[var(--seg-active-bg)] ring-1 ring-[var(--border-hairline)]"
                        />
                      )}
                      <span className="relative z-10">{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={sending || paused}
                onClick={handleTest}
                title="Send a test embed to Discord"
                className={`pressable inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-[11.5px] font-medium whitespace-nowrap transition-[background-color,border-color,color] duration-200 disabled:cursor-default disabled:opacity-45 ${
                  sent
                    ? "border-[var(--tone-success)]/45 bg-[var(--tone-success)]/14 text-[var(--tone-success)]"
                    : "border-[var(--border-hairline)] bg-[var(--btn-secondary-bg)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--btn-secondary-hover)]"
                }`}
              >
                <ActionIconSwap iconKey={sendIconKey} className="h-3.5 w-3.5">
                  {sending ? (
                    <PixelLoader size={11} />
                  ) : sent ? (
                    <AnimatedCheckmark size={13} strokeWidth={2.4} className="text-[var(--tone-success)]" />
                  ) : (
                    <HugeiconsIcon icon={SendIcon} size={11} strokeWidth={2} />
                  )}
                </ActionIconSwap>
                <StableLabel
                  labels={["Send test", "Sending…", "Sent"]}
                  active={sending ? 1 : sent ? 2 : 0}
                />
              </button>
            </div>

            {/* Locked-height embed stage -> 0px shift on tab, density, screenshot, silent, or quiet toggles */}
            <div
              className={`flex h-[284px] flex-col justify-center overflow-hidden transition-opacity duration-150 sm:h-[248px] ${
                paused ? "opacity-45" : ""
              }`}
            >
              <EmbedPreview
                cfg={cfg}
                kind={kind}
                justSent={sent}
                impactTick={impactTick}
                reduced={reduced}
              />
            </div>
          </div>
        </div>

        {/* Right panel: Tonal webhook settings surface balanced to the live embed height */}
        <div className="flex min-w-0 flex-col justify-between gap-4 border-t border-[var(--border-hairline)] bg-[var(--bg-recessed-soft)] p-3.5 sm:p-5 lg:border-t-0 lg:border-l lg:p-6">
          {/* Header + master toggle */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-nowrap items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 shrink-0 rounded-full ${paused ? "bg-[var(--tone-warning)]" : "bg-[var(--tone-success)]"}`}
                  />
                  <h4 className="truncate text-[13.5px] font-medium text-[var(--text-primary)]">
                    Discord Webhook
                  </h4>
                  <span
                    className={`shrink-0 whitespace-nowrap text-[11px] leading-none font-medium ${paused ? "text-[var(--tone-warning)]" : "text-[var(--tone-success)]"}`}
                  >
                    <StableLabel labels={["· Connected", "· Paused"]} active={paused ? 1 : 0} />
                  </span>
                </div>
              </div>
              <CozySwitch
                checked={cfg.enabled}
                onChange={(v) => update({ enabled: v })}
                label="Webhook delivery"
              />
            </div>

            {/* Redacted webhook URL strip */}
            <div className="flex min-w-0 items-center justify-between gap-2 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-3 py-1.5">
              <div className="font-mono-tech flex min-w-0 flex-1 items-center gap-1 overflow-hidden text-[11px] text-[var(--text-muted)]">
                <span className="shrink-0 truncate">discord.com/api/webhooks/</span>
                <SecretVeil
                  masked={BRAILLE_MASK}
                  revealedText="12840918472/hAlcY0n_d3m0_t0k3n"
                  revealed={revealed}
                  onToggle={() => setRevealed((r) => !r)}
                  ariaLabel={revealed ? "Mask webhook token" : "Reveal demo webhook token"}
                  className="min-w-0 flex-1 text-[11px] text-[var(--text-primary)]"
                />
              </div>
              <button
                type="button"
                onClick={() => setRevealed((r) => !r)}
                aria-label={revealed ? "Mask webhook token" : "Reveal demo webhook token"}
                className="pressable inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <HugeiconsIcon icon={revealed ? ViewOffSlashIcon : ViewIcon} size={13} strokeWidth={2} />
              </button>
            </div>
          </div>

          {/* Delivery controls stack */}
          <div className={`divide-y divide-[var(--border-subtle)] transition-opacity duration-150 ${paused ? "opacity-55" : ""}`}>
            <div className="flex items-center justify-between gap-2 pb-2.5">
              <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
                Embed density
              </span>
              <div className="w-[126px] shrink-0">
                <CozySegmented
                  size="sm"
                  ariaLabel="Embed density"
                  value={cfg.compact ? "compact" : "rich"}
                  onChange={(v) => update({ compact: v === "compact" })}
                  options={[
                    { value: "rich", label: "Rich" },
                    { value: "compact", label: "Compact" },
                  ]}
                />
              </div>
            </div>

            <ToggleRow
              title="Attach screenshots"
              checked={cfg.screenshot}
              onToggle={(v) => update({ screenshot: v })}
            />
            <ToggleRow
              title="Silent delivery (@silent)"
              checked={cfg.silent}
              onToggle={(v) => update({ silent: v })}
            />
            <ToggleRow
              title="Quiet hours (23:00–08:00)"
              checked={cfg.quiet}
              onToggle={(v) => update({ quiet: v })}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
