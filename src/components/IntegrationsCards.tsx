import { useEffect, useState } from "react";
import {
  BellRing,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Globe,
  Link2,
  Mail,
  RefreshCw,
  Send,
  ShieldCheck,
  Unlink,
} from "lucide-react";
import { toast } from "sonner";
import {
  getRemoteAccessStatus,
  getWebhookConfig,
  saveWebhookConfig,
  setTailscaleServe,
  testDiscordWebhook,
  type ArknightsStatus,
  type RemoteAccessStatus,
  type WebhookConfig,
} from "../lib/tauri";
import { GAMES, cn } from "../lib/utils";
import { SegmentedControl } from "./SegmentedControl";

/* ===========================
   ARKNIGHTS (YOSTAR PASSPORT) CONNECT CARD
=========================== */

export function ArknightsConnectCard({
  status,
  syncing,
  onSendCode,
  onVerifyCode,
  onSaveToken,
  onDisconnect,
  onRefreshNotes,
}: {
  status: ArknightsStatus | null;
  syncing: boolean;
  onSendCode: (email: string, server: string) => Promise<void>;
  onVerifyCode: (email: string, code: string, server: string) => Promise<void>;
  onSaveToken: (channelUid: string, token: string, server: string) => Promise<void>;
  onDisconnect: () => Promise<void>;
  onRefreshNotes: () => void;
}) {
  const [server, setServer] = useState<"en" | "jp" | "kr">("en");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [verifying, setVerifying] = useState(false);

  const [tokenOpen, setTokenOpen] = useState(false);
  const [channelUid, setChannelUid] = useState("");
  const [tokenInput, setTokenInput] = useState("");
  const [savingToken, setSavingToken] = useState(false);

  const akMeta = GAMES.Arknights;

  const handleSendCode = async () => {
    const trimmed = email.trim();
    if (!trimmed.includes("@")) {
      toast.error("Enter a valid Yostar account email");
      return;
    }
    setSendingCode(true);
    try {
      await onSendCode(trimmed, server);
      setCodeSent(true);
    } finally {
      setSendingCode(false);
    }
  };

  const handleVerify = async () => {
    if (!email.trim() || !code.trim()) {
      toast.error("Enter both your email and 6-digit code");
      return;
    }
    setVerifying(true);
    try {
      await onVerifyCode(email.trim(), code.trim(), server);
      setCode("");
      setCodeSent(false);
    } finally {
      setVerifying(false);
    }
  };

  const handleSaveToken = async () => {
    if (!channelUid.trim() || !tokenInput.trim()) {
      toast.error("Enter both Yostar UID and Token");
      return;
    }
    setSavingToken(true);
    try {
      await onSaveToken(channelUid.trim(), tokenInput.trim(), server);
      setChannelUid("");
      setTokenInput("");
      setTokenOpen(false);
    } finally {
      setSavingToken(false);
    }
  };

  return (
    <section className="surface-card rounded-xl overflow-hidden">
      <div className="flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] px-5 py-3.5">
        <div>
          <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
            Yostar Passport (Arknights)
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            Show live Sanity, recovery timer, Recruitment slots, RIIC Base drones, LMD, and Orundum.
          </p>
        </div>
        {status?.connected && (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[11.5px] text-[#82be90]">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Connected
          </span>
        )}
      </div>

      {status?.connected ? (
        <div className="p-5 space-y-4">
          <div
            style={{ borderColor: `${akMeta.accent}66` }}
            className="flex w-full items-center justify-between rounded-lg border bg-[var(--bg-hover)]/80 px-3.5 py-2.5 text-[12.5px]"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: akMeta.accent }}
              />
              <span className="font-medium text-[var(--text-primary)] truncate">
                {status.account?.nickname || "Doctor"}
              </span>
              {status.account?.uid && (
                <span className="font-mono-tech text-[11px] text-[var(--text-subtle)]">
                  UID {status.account.uid}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2.5 text-[11.5px] text-[var(--text-muted)] shrink-0">
              {status.account && status.account.level > 0 && (
                <>
                  <span>Lv. {status.account.level}</span>
                  <span className="text-[var(--text-subtle)]">·</span>
                </>
              )}
              <span>{status.account?.server_name || "Global (EN)"}</span>
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                style={{
                  color: akMeta.accent,
                  backgroundColor: `${akMeta.accent}18`,
                }}
              >
                <CheckCircle2 className="h-2.5 w-2.5" />
                Active
              </span>
            </div>
          </div>

          <p className="m-0 text-[11.5px] text-[var(--text-muted)]">
            Live sync automatically pauses while <span className="font-mono-tech">Arknights.exe</span> is open (projecting Sanity locally instead) so your active game session is never interrupted.
          </p>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={syncing}
              onClick={onRefreshNotes}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              <RefreshCw className={cn("h-3 w-3", syncing ? "animate-spin" : "")} />
              <span>{syncing ? "Syncing..." : "Sync profile now"}</span>
            </button>

            <button
              type="button"
              onClick={onDisconnect}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 text-[12px] text-[var(--danger-text)] hover:bg-[var(--danger-hover)]"
            >
              <Unlink className="h-3 w-3" />
              <span>Disconnect</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] text-[var(--text-muted)]">Server</span>
            <SegmentedControl
              value={server}
              onChange={(v) => setServer(v as "en" | "jp" | "kr")}
              options={[
                { id: "en", label: "Global (EN)" },
                { id: "jp", label: "Japan" },
                { id: "kr", label: "Korea" },
              ]}
            />
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Yostar account email (e.g. doctor@gmail.com)"
              className="h-9 flex-1 min-w-[200px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
            />
            <button
              type="button"
              disabled={sendingCode || !email.trim().includes("@")}
              onClick={handleSendCode}
              className="btn-press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 text-[12.5px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
            >
              <Mail className="h-3.5 w-3.5" />
              <span>{sendingCode ? "Sending..." : codeSent ? "Resend code" : "Send code"}</span>
            </button>
          </div>

          {codeSent && (
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <input
                type="text"
                inputMode="numeric"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Enter 6-digit verification code from email"
                className="font-mono-tech h-9 flex-1 min-w-[180px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
              />
              <button
                type="button"
                disabled={verifying || !code.trim()}
                onClick={handleVerify}
                className="btn-press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>{verifying ? "Verifying..." : "Verify & connect"}</span>
              </button>
            </div>
          )}

          <p className="m-0 text-[11.5px] text-[var(--text-subtle)]">
            Halcyon exchanges your one-time email code for a local Yostar session token stored only in <span className="font-mono-tech">%APPDATA%\Halcyon\arknights.json</span>.
          </p>

          <button
            type="button"
            onClick={() => setTokenOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <ChevronDown
              className={cn(
                "h-3 w-3 transition-transform duration-150",
                tokenOpen ? "" : "-rotate-90"
              )}
            />
            <span>Or connect with existing Yostar UID &amp; Token</span>
          </button>

          {tokenOpen && (
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 pt-1">
              <input
                type="text"
                value={channelUid}
                onChange={(e) => setChannelUid(e.target.value)}
                placeholder="Yostar UID"
                className="font-mono-tech h-8 w-[140px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
              />
              <input
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Yostar Token"
                className="font-mono-tech h-8 flex-1 min-w-[160px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
              />
              <button
                type="button"
                disabled={savingToken || !channelUid.trim() || !tokenInput.trim()}
                onClick={handleSaveToken}
                className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
              >
                <span>{savingToken ? "Saving..." : "Connect"}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/* ===========================
   DISCORD WEBHOOK CARD
=========================== */

function InlineSwitch({
  checked,
  disabled,
  onToggle,
}: {
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={onToggle}
      className={cn(
        "btn-press group/sw relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150 disabled:opacity-40",
        checked
          ? "border-[var(--switch-on-bg)] bg-[var(--switch-on-bg)] hover:brightness-105"
          : "border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:border-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
      )}
    >
      <span
        className={cn(
          "switch-thumb inline-block h-3.5 w-3.5 rounded-full group-hover/sw:scale-105",
          checked
            ? "translate-x-[18px] bg-[var(--switch-thumb-on)]"
            : "translate-x-[2px] bg-[var(--text-subtle)] group-hover/sw:bg-[var(--text-secondary)]"
        )}
      />
    </button>
  );
}

export function DiscordWebhookCard() {
  const [cfg, setCfg] = useState<WebhookConfig>({
    enabled: false,
    url: "",
    notify_on_run_complete: true,
    notify_on_routine_complete: true,
    notify_on_failure: true,
    mention_on_failure: "",
    include_screenshot: true,
  });
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    getWebhookConfig()
      .then((res) => {
        setCfg(res);
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, []);

  const update = (patch: Partial<WebhookConfig>) => {
    setCfg((prev) => ({ ...prev, ...patch }));
    setDirty(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const saved = await saveWebhookConfig(cfg);
      setCfg(saved);
      setDirty(false);
      toast.success("Saved Discord webhook settings");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      const msg = await testDiscordWebhook(cfg.url.trim() || undefined);
      toast.success(msg);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
    }
  };

  return (
    <section className="surface-card rounded-xl overflow-hidden">
      <div className="flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] px-5 py-3.5">
        <div>
          <h2 className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)]">
            <BellRing className="h-3.5 w-3.5 text-[#a696d6]" />
            <span>Discord webhook notifications</span>
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            Send rich run summaries, routine results, failure alerts, and completion captures straight to a Discord channel.
          </p>
        </div>
        {loaded && (
          <InlineSwitch
            checked={cfg.enabled}
            onToggle={() => update({ enabled: !cfg.enabled })}
          />
        )}
      </div>

      <div className="p-5 space-y-4">
        <div className="space-y-1.5">
          <label className="block text-[11.5px] font-medium text-[var(--text-secondary)]">
            Webhook URL
          </label>
          <input
            type="password"
            value={cfg.url}
            onChange={(e) => update({ url: e.target.value })}
            placeholder="https://discord.com/api/webhooks/..."
            className="font-mono-tech h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
          />
        </div>

        <div className="divide-y divide-[var(--border-hairline)] rounded-lg bg-[var(--bg-canvas)]/35 px-3.5">
          <div className="flex items-center justify-between gap-3 py-2.5">
            <div>
              <div className="text-[12.5px] text-[var(--text-primary)]">Daily run completions</div>
              <div className="text-[11.5px] text-[var(--text-muted)]">Notify when single-game or All Dailies runs finish.</div>
            </div>
            <InlineSwitch
              checked={cfg.notify_on_run_complete}
              onToggle={() => update({ notify_on_run_complete: !cfg.notify_on_run_complete })}
            />
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5">
            <div>
              <div className="text-[12.5px] text-[var(--text-primary)]">Visual Routine summaries</div>
              <div className="text-[11.5px] text-[var(--text-muted)]">Post per-node completion results when a routine ends.</div>
            </div>
            <InlineSwitch
              checked={cfg.notify_on_routine_complete}
              onToggle={() => update({ notify_on_routine_complete: !cfg.notify_on_routine_complete })}
            />
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5">
            <div>
              <div className="text-[12.5px] text-[var(--text-primary)]">Failure &amp; warning alerts</div>
              <div className="text-[11.5px] text-[var(--text-muted)]">Alert immediately if a bot exits non-zero or a step fails.</div>
            </div>
            <InlineSwitch
              checked={cfg.notify_on_failure}
              onToggle={() => update({ notify_on_failure: !cfg.notify_on_failure })}
            />
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5">
            <div>
              <div className="text-[12.5px] text-[var(--text-primary)]">Attach completion screenshot</div>
              <div className="text-[11.5px] text-[var(--text-muted)]">Embed the latest completion capture PNG in the Discord message.</div>
            </div>
            <InlineSwitch
              checked={cfg.include_screenshot}
              onToggle={() => update({ include_screenshot: !cfg.include_screenshot })}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-[11.5px] font-medium text-[var(--text-secondary)]">
            Optional failure mention
          </label>
          <input
            type="text"
            value={cfg.mention_on_failure}
            onChange={(e) => update({ mention_on_failure: e.target.value })}
            placeholder="Optional ping on failures, e.g. <@123456789012345678>"
            className="font-mono-tech h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            disabled={testing || !cfg.url.trim()}
            onClick={handleTest}
            className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
          >
            <Send className="h-3 w-3" />
            <span>{testing ? "Sending test..." : "Send test message"}</span>
          </button>

          <button
            type="button"
            disabled={saving || !dirty}
            onClick={handleSave}
            className="btn-press btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
          >
            <span>{saving ? "Saving..." : "Save webhook"}</span>
          </button>
        </div>
      </div>
    </section>
  );
}

/* ===========================
   REMOTE ACCESS (TAILSCALE) CARD
=========================== */

export function RemoteAccessCard() {
  const [status, setStatus] = useState<RemoteAccessStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const refresh = async () => {
    setLoading(true);
    try {
      const res = await getRemoteAccessStatus();
      setStatus(res);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  const handleToggleServe = async () => {
    if (!status) return;
    setToggling(true);
    try {
      const next = await setTailscaleServe(!status.tailscale_serve_active);
      setStatus(next);
      toast.success(
        next.tailscale_serve_active
          ? "Enabled private Tailscale remote access"
          : "Disabled Tailscale remote access"
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setToggling(false);
    }
  };

  const handleCopy = (url: string) => {
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedUrl(url);
    toast.success("Copied URL");
    window.setTimeout(() => setCopiedUrl(null), 1800);
  };

  return (
    <section className="surface-card rounded-xl overflow-hidden">
      <div className="flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] px-5 py-3.5">
        <div>
          <h2 className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)]">
            <Globe className="h-3.5 w-3.5 text-[#7E97B8]" />
            <span>Remote access (Tailscale)</span>
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            Control Halcyon privately from your phone or tablet over Tailscale — never exposed to the public internet.
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={refresh}
          className="btn-press inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
        >
          <RefreshCw className={cn("h-3 w-3", loading ? "animate-spin" : "")} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="divide-y divide-[var(--border-hairline)]">
        <div className="flex items-center justify-between gap-4 px-5 py-3">
          <div>
            <div className="text-[13px] font-medium text-[var(--text-primary)]">
              Tailscale HTTPS Serve
            </div>
            <div className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              {status?.tailscale_installed
                ? status.tailscale_online
                  ? "Routes your private tailnet HTTPS URL directly to Halcyon's local bridge."
                  : "Tailscale is installed on this PC but currently disconnected."
                : "Install Tailscale on this PC and your phone to enable private 4G remote access."}
            </div>
          </div>
          <InlineSwitch
            checked={Boolean(status?.tailscale_serve_active)}
            disabled={toggling || !status?.tailscale_installed || !status?.tailscale_online}
            onToggle={handleToggleServe}
          />
        </div>

        {status?.https_url && (
          <div className="px-5 py-3.5 space-y-2 bg-[var(--bg-canvas)]/25">
            <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--bg-elevated)]/80 px-3 py-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-subtle)]">
                  <ShieldCheck className="h-3 w-3 text-[#82be90]" />
                  <span>Private Tailscale HTTPS URL</span>
                </div>
                <div className="font-mono-tech mt-0.5 text-[12.5px] text-[var(--text-primary)] truncate">
                  {status.https_url}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(status.https_url!)}
                className="btn-press inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                {copiedUrl === status.https_url ? (
                  <Check className="h-3 w-3 text-[#82be90]" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{copiedUrl === status.https_url ? "Copied" : "Copy"}</span>
              </button>
            </div>

            {status.http_ip_url && (
              <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--text-muted)] px-1">
                <span>
                  Direct IP fallback:{" "}
                  <span className="font-mono-tech text-[var(--text-secondary)]">
                    {status.http_ip_url}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(status.http_ip_url!)}
                  className="text-[11px] text-[var(--text-subtle)] hover:text-[var(--text-primary)]"
                >
                  {copiedUrl === status.http_ip_url ? "Copied" : "Copy IP"}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
