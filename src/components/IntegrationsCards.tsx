import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { create as createQrCode } from "qrcode";
import {
  BellOff,
  Check,
  ChevronDown,
  Copy,
  Gamepad2,
  Globe,
  Image as ImageIcon,
  Link2,
  Mail,
  Moon,
  RefreshCw,
  Send,
  ShieldCheck,
  Unlink,
  X,
} from "./icons";
import { halcyonToast } from "../lib/halcyonToast";
import discordAvatarImg from "../assets/discord-avatar.png";
import { collapseRevealVariants, pillSpring } from "../lib/motion";
import { useVisualPrefs } from "../lib/preferences";
import {
  DISCORD_RPC_APPS,
  DISCORD_RPC_GAME_ASSETS,
  getBridgePairingUrl,
  getRemoteAccessStatus,
  getWebhookConfig,
  isTauriEnv,
  saveWebhookConfig,
  setBridgeEnabled,
  setTailscaleServe,
  testDiscordWebhook,
  type ArknightsStatus,
  type FgoStatus,
  type RemoteAccessStatus,
  type WebhookConfig,
  type WebhookPreviewKind,
} from "../lib/tauri";
import { cachedFetch, primeCache } from "../lib/fetchCache";
import { GAME_LIST, GAMES, cn, type GameId } from "../lib/utils";
import {
  AccountCardActionFooter,
  ConnectedStatusIndicator,
  MaskedUid,
} from "./AccountConnectPrimitives";
import { HalcyonSelect, type SelectOption } from "./HalcyonSelect";
import { PixelLoader } from "./PixelLoader";
import { SegmentedControl } from "./SegmentedControl";
import { SecretField } from "./SecretField";

const ARKNIGHTS_SERVER_OPTIONS = [
  { id: "en", label: "Global (EN)" },
  { id: "jp", label: "Japan" },
  { id: "kr", label: "Korea" },
] as const;

type ArknightsServerOption = (typeof ARKNIGHTS_SERVER_OPTIONS)[number]["id"];

const ARKNIGHTS_SERVER_SELECT_OPTIONS: SelectOption[] = [
  { value: "en", label: "Global (EN)", sublabel: "Yostar EN server" },
  { value: "jp", label: "Japan", sublabel: "Yostar JP server" },
  { value: "kr", label: "Korea", sublabel: "Yostar KR server" },
];

function normalizeAkServer(server?: string | null): ArknightsServerOption {
  const lower = (server ?? "").trim().toLowerCase();
  if (lower === "jp" || lower.includes("japan")) return "jp";
  if (lower === "kr" || lower.includes("korea")) return "kr";
  return "en";
}

const FGO_REGION_OPTIONS = [
  { id: "NA", label: "NA" },
  { id: "JP", label: "JP" },
  { id: "CN", label: "CN" },
  { id: "TW", label: "TW" },
  { id: "KR", label: "KR" },
] as const;

type FgoRegionOption = (typeof FGO_REGION_OPTIONS)[number]["id"];

const FGO_REGION_SELECT_OPTIONS: SelectOption[] = [
  { value: "NA", label: "NA", sublabel: "North America" },
  { value: "JP", label: "JP", sublabel: "Japan" },
  { value: "CN", label: "CN", sublabel: "China" },
  { value: "TW", label: "TW", sublabel: "Taiwan" },
  { value: "KR", label: "KR", sublabel: "Korea" },
];

function normalizeFgoRegion(region?: string | null): FgoRegionOption {
  const upper = (region ?? "NA").trim().toUpperCase();
  if (
    upper === "NA" ||
    upper === "JP" ||
    upper === "CN" ||
    upper === "TW" ||
    upper === "KR"
  ) {
    return upper;
  }
  return "NA";
}

/* ===========================
   FATE/GRAND ORDER (RAYSHIFT & ATLAS ACADEMY) CONNECT CARD
=========================== */

export function FgoConnectCard({
  status,
  syncing,
  onConnect,
  onDisconnect,
  onRefresh,
}: {
  status: FgoStatus | null;
  syncing: boolean;
  onConnect: (input: {
    region: string;
    friendCode: string;
    masterName?: string;
    masterLevel?: number;
  }) => Promise<void>;
  onDisconnect: () => Promise<void>;
  onRefresh: () => void;
}) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const [region, setRegion] = useState<FgoRegionOption>("NA");
  const [friendCode, setFriendCode] = useState("");
  const [masterName, setMasterName] = useState("");
  const [masterLevel, setMasterLevel] = useState("");
  const [saving, setSaving] = useState(false);
  const [switchingRegion, setSwitchingRegion] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  const fgoMeta = GAMES.FateGrandOrder;
  const account = status?.account ?? null;
  const currentRegion = normalizeFgoRegion(account?.region);

  const handleConnect = async () => {
    const trimmedCode = friendCode.trim();
    if (!trimmedCode) {
      halcyonToast.error("Friend Code required", {
        category: "Integrations",
        description:
          "Enter your 9-digit FGO Friend Code or paste a Rayshift.io profile URL.",
      });
      return;
    }
    const parsedLv = masterLevel.trim() ? Number(masterLevel.trim()) : undefined;
    if (
      parsedLv !== undefined &&
      (!Number.isFinite(parsedLv) || parsedLv < 1 || parsedLv > 200)
    ) {
      halcyonToast.error("Invalid Master level", {
        category: "Integrations",
        description: "Enter a whole number between 1 and 200, or leave it blank.",
      });
      return;
    }
    setSaving(true);
    try {
      await onConnect({
        region,
        friendCode: trimmedCode,
        masterName: masterName.trim() || undefined,
        masterLevel: parsedLv !== undefined ? Math.round(parsedLv) : undefined,
      });
      setFriendCode("");
      setMasterName("");
      setMasterLevel("");
      setEditOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleSwitchRegion = async (nextVal: string) => {
    const nextRegion = normalizeFgoRegion(nextVal);
    if (!account || nextRegion === currentRegion || switchingRegion) return;
    setSwitchingRegion(true);
    try {
      await onConnect({
        region: nextRegion,
        friendCode: account.friend_code,
        masterName: account.master_name || undefined,
        masterLevel: account.master_level > 0 ? account.master_level : undefined,
      });
    } finally {
      setSwitchingRegion(false);
    }
  };

  const fgoEditPanel = (
    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/65 p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-[var(--text-secondary)]">
          Switch Friend Code or Master details
        </span>
        <button
          type="button"
          onClick={() => setEditOpen(false)}
          className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] text-[var(--text-muted)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
        >
          <X className="h-3 w-3" />
          <span>Cancel</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11.5px] text-[var(--text-muted)]">Server region</span>
        <SegmentedControl
          value={region}
          onChange={(v) => setRegion(v as FgoRegionOption)}
          options={FGO_REGION_OPTIONS}
        />
      </div>

      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
        <input
          type="text"
          value={friendCode}
          onChange={(e) => setFriendCode(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && friendCode.trim() && !saving) {
              void handleConnect();
            }
          }}
          placeholder="9-digit Friend Code (e.g. 123,456,789) or Rayshift.io URL"
          className="tabular-nums-ui h-8 flex-1 min-w-[180px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
        />
        <motion.button
          type="button"
          whileTap={enableAnimations ? { scale: 0.97 } : undefined}
          disabled={saving || !friendCode.trim()}
          onClick={handleConnect}
          className="btn-tactile inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
        >
          {saving ? (
            <PixelLoader variant="configuring" size={12} />
          ) : (
            <Link2 className="h-3 w-3" />
          )}
          <span>{saving ? "Saving..." : "Save account"}</span>
        </motion.button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <input
          type="text"
          value={masterName}
          onChange={(e) => setMasterName(e.target.value)}
          placeholder="Master name (optional override)"
          className="h-8 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
        />
        <input
          type="number"
          min={1}
          max={200}
          value={masterLevel}
          onChange={(e) => setMasterLevel(e.target.value)}
          placeholder="Master Lv. (optional, sets Max AP)"
          className="tabular-nums-ui h-8 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
        />
      </div>
    </div>
  );

  return (
    <section className="surface-card rounded-xl border border-white/[0.07] overflow-hidden">
      <div
        className={cn(
          "relative flex items-center justify-between gap-4 border-b border-white/[0.07] px-5 py-3.5",
          showDitherTextures && "surface-dot-grid"
        )}
      >
        <div className="relative z-10">
          <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
            Fate/Grand Order (Rayshift &amp; Atlas Academy)
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            Sync Rayshift Support Lists, daily Chaldea Gate rotation, weekly Master Missions, and active Atlas Academy events.
          </p>
        </div>
        {status?.connected && (
          <ConnectedStatusIndicator className="relative z-10" />
        )}
      </div>

      {status?.connected ? (
        <div className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 rounded-lg bg-[var(--bg-canvas)]/45 px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: fgoMeta.accent }}
              />
              <span className="text-[13px] font-medium leading-none text-[var(--text-primary)] truncate">
                {account?.master_name || "Master"}
              </span>
              {(account?.formatted_friend_code || account?.friend_code) && (
                <MaskedUid
                  uid={account.formatted_friend_code || account.friend_code}
                  copyLabel="Friend Code"
                />
              )}
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <div className="tabular-nums-ui inline-flex items-center gap-2 text-[11.5px] leading-none text-[var(--text-muted)]">
                {account && account.master_level > 0 && (
                  <span>Lv. {account.master_level}</span>
                )}
                {account?.rayshift_synced && (
                  <>
                    {account.master_level > 0 && (
                      <span className="text-[var(--text-subtle)]">·</span>
                    )}
                    <span className="text-[var(--text-subtle)]">Rayshift synced</span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {switchingRegion && (
                  <PixelLoader variant="configuring" size={12} />
                )}
                <HalcyonSelect
                  value={currentRegion}
                  options={FGO_REGION_SELECT_OPTIONS}
                  searchable={false}
                  onChange={(nextVal) => void handleSwitchRegion(nextVal)}
                  className="w-[104px] sm:w-[112px]"
                />
              </div>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5">
            <p className="m-0 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
              Support Lists, active events, weekly Master Missions, and the Servant Index sync automatically from Rayshift.io and Atlas Academy.
            </p>
            <button
              type="button"
              onClick={() => {
                setEditOpen((open) => {
                  const next = !open;
                  if (next) {
                    setRegion(currentRegion);
                    setFriendCode(account?.friend_code ?? "");
                    setMasterName(account?.master_name ?? "");
                    setMasterLevel(
                      account && account.master_level > 0
                        ? String(account.master_level)
                        : ""
                    );
                  }
                  return next;
                });
              }}
              className="inline-flex shrink-0 items-center gap-1 text-[11.5px] text-[var(--text-subtle)] transition-colors hover:text-[var(--text-primary)]"
            >
              <ChevronDown
                className={cn(
                  "h-3 w-3 transition-transform duration-150",
                  editOpen ? "" : "-rotate-90"
                )}
              />
              <span>Switch Friend Code</span>
            </button>
          </div>

          {enableAnimations ? (
            <AnimatePresence initial={false}>
              {editOpen && (
                <motion.div
                  key="fgo-edit-account-panel"
                  variants={collapseRevealVariants}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                  className="overflow-hidden"
                >
                  {fgoEditPanel}
                </motion.div>
              )}
            </AnimatePresence>
          ) : (
            editOpen && <div className="mt-2.5">{fgoEditPanel}</div>
          )}

          <AccountCardActionFooter>
            <motion.button
              type="button"
              whileTap={enableAnimations ? { scale: 0.97 } : undefined}
              disabled={syncing || switchingRegion}
              onClick={onRefresh}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              {syncing ? (
                <PixelLoader variant="verifying" size={13} />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
              <span>{syncing ? "Syncing..." : "Sync profile now"}</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={enableAnimations ? { scale: 0.97 } : undefined}
              onClick={onDisconnect}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 text-[12px] text-[var(--danger-text)] transition-colors hover:bg-[var(--danger-hover)]"
            >
              <Unlink className="h-3 w-3" />
              <span>Disconnect</span>
            </motion.button>
          </AccountCardActionFooter>
        </div>
      ) : (
        <div className="p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] text-[var(--text-muted)]">Server region</span>
            <SegmentedControl
              value={region}
              onChange={(v) => setRegion(v as FgoRegionOption)}
              options={FGO_REGION_OPTIONS}
            />
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <input
              type="text"
              value={friendCode}
              onChange={(e) => setFriendCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && friendCode.trim() && !saving) {
                  void handleConnect();
                }
              }}
              placeholder="9-digit Friend Code (e.g. 123,456,789) or Rayshift.io URL"
              className="tabular-nums-ui h-9 flex-1 min-w-[200px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
            />
            <button
              type="button"
              disabled={saving || !friendCode.trim()}
              onClick={handleConnect}
              className="btn-press btn-tactile inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>{saving ? "Connecting..." : "Connect"}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={masterName}
              onChange={(e) => setMasterName(e.target.value)}
              placeholder="Master name (optional override)"
              className="h-8 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
            />
            <input
              type="number"
              min={1}
              max={200}
              value={masterLevel}
              onChange={(e) => setMasterLevel(e.target.value)}
              placeholder="Master Lv. (optional, sets Max AP)"
              className="tabular-nums-ui h-8 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
            />
          </div>

          <p className="m-0 text-[11px] leading-relaxed text-[var(--text-subtle)]">
            No login or password required — Halcyon reads public Support Lists from Rayshift.io and official event/servant data from Atlas Academy.
          </p>
        </div>
      )}
    </section>
  );
}

const STAMINA_COOLDOWN_OPTIONS = [
  { id: "0", label: "Once per cap" },
  { id: "6", label: "6h" },
  { id: "12", label: "12h" },
  { id: "24", label: "Daily" },
] as const;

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
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const [server, setServer] = useState<ArknightsServerOption>("en");
  const [pendingServer, setPendingServer] =
    useState<ArknightsServerOption | null>(null);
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
  const activeServer = normalizeAkServer(
    status?.account?.server || status?.account?.server_name
  );
  const effectiveAuthServer = pendingServer ?? server;
  const pendingServerLabel =
    ARKNIGHTS_SERVER_OPTIONS.find((s) => s.id === pendingServer)?.label ??
    "Global (EN)";

  const handleSendCode = async () => {
    const trimmed = email.trim();
    if (!trimmed.includes("@")) {
      halcyonToast.error("Valid email required", {
        category: "Integrations",
        description:
          "Enter the email address linked to your Yostar Passport account.",
      });
      return;
    }
    setSendingCode(true);
    try {
      await onSendCode(trimmed, effectiveAuthServer);
      setCodeSent(true);
    } finally {
      setSendingCode(false);
    }
  };

  const handleVerify = async () => {
    if (!email.trim() || !code.trim()) {
      halcyonToast.error("Missing verification code", {
        category: "Integrations",
        description:
          "Enter both your Yostar account email and the 6-digit login code.",
      });
      return;
    }
    setVerifying(true);
    try {
      await onVerifyCode(email.trim(), code.trim(), effectiveAuthServer);
      setCode("");
      setCodeSent(false);
      setPendingServer(null);
    } finally {
      setVerifying(false);
    }
  };

  const handleSaveToken = async () => {
    if (!channelUid.trim() || !tokenInput.trim()) {
      halcyonToast.error("Missing Yostar credentials", {
        category: "Integrations",
        description: "Provide both your Yostar UID and session token to connect.",
      });
      return;
    }
    setSavingToken(true);
    try {
      await onSaveToken(channelUid.trim(), tokenInput.trim(), effectiveAuthServer);
      setChannelUid("");
      setTokenInput("");
      setTokenOpen(false);
      setPendingServer(null);
    } finally {
      setSavingToken(false);
    }
  };

  const handleServerDropdownChange = (nextVal: string) => {
    const next = normalizeAkServer(nextVal);
    if (next === activeServer) {
      setPendingServer(null);
      setCodeSent(false);
      setCode("");
      setTokenOpen(false);
      return;
    }
    setPendingServer(next);
    setServer(next);
    if (!email && status?.account?.email) {
      setEmail(status.account.email);
    }
    setCodeSent(false);
    setCode("");
    setTokenOpen(false);
  };

  const tokenPanelContent = (
    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 pt-0.5">
      <input
        type="text"
        value={channelUid}
        onChange={(e) => setChannelUid(e.target.value)}
        placeholder="Yostar UID"
        className="tabular-nums-ui h-8 w-[140px] rounded-lg border border-white/[0.07] bg-[var(--bg-canvas)] px-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
      />
      <SecretField
        size="sm"
        kind="token"
        value={tokenInput}
        onChange={setTokenInput}
        placeholder="Yostar Token"
        ariaLabel="Yostar Token"
        className="flex-1 min-w-[160px]"
      />
      <motion.button
        type="button"
        whileTap={enableAnimations ? { scale: 0.97 } : undefined}
        disabled={savingToken || !channelUid.trim() || !tokenInput.trim()}
        onClick={handleSaveToken}
        className="btn-tactile inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
      >
        {savingToken && <PixelLoader variant="configuring" size={12} />}
        <span>{savingToken ? "Saving..." : "Connect"}</span>
      </motion.button>
    </div>
  );

  const serverSwitchPanel = (
    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/65 p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[12px] font-medium text-[var(--text-primary)]">
          Sign in to {pendingServerLabel}
        </div>
        <button
          type="button"
          onClick={() => {
            setPendingServer(null);
            setCodeSent(false);
            setCode("");
            setTokenOpen(false);
          }}
          className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] text-[var(--text-muted)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
        >
          <X className="h-3 w-3" />
          <span>Cancel</span>
        </button>
      </div>
      <p className="m-0 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
        Yostar Passport keeps each regional server separate. Verify an email code or paste a session token for {pendingServerLabel} to switch.
      </p>

      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Yostar account email (e.g. doctor@gmail.com)"
          className="h-8 flex-1 min-w-[180px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
        />
        <button
          type="button"
          disabled={sendingCode || !email.trim().includes("@")}
          onClick={handleSendCode}
          className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
        >
          <Mail className="h-3 w-3" />
          <span>
            {sendingCode ? "Sending..." : codeSent ? "Resend code" : "Send code"}
          </span>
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
            className="tabular-nums-ui h-8 flex-1 min-w-[180px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
          />
          <button
            type="button"
            disabled={verifying || !code.trim()}
            onClick={handleVerify}
            className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
          >
            <Link2 className="h-3 w-3" />
            <span>{verifying ? "Verifying..." : "Verify & switch"}</span>
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={() => setTokenOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
      >
        <ChevronDown
          className={cn(
            "h-3 w-3 transition-transform duration-150",
            tokenOpen ? "" : "-rotate-90"
          )}
        />
        <span>Or switch with existing Yostar UID &amp; Token</span>
      </button>

      {tokenOpen && tokenPanelContent}
    </div>
  );

  return (
    <section className="surface-card rounded-xl border border-white/[0.07] overflow-hidden">
      <div
        className={cn(
          "relative flex items-center justify-between gap-4 border-b border-white/[0.07] px-5 py-3.5",
          showDitherTextures && "surface-dot-grid"
        )}
      >
        <div className="relative z-10">
          <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
            Yostar Passport (Arknights)
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            Show live Sanity, recovery timer, Recruitment slots, RIIC Base drones, LMD, and Orundum.
          </p>
        </div>
        {status?.connected && (
          <ConnectedStatusIndicator className="relative z-10" />
        )}
      </div>

      {status?.connected ? (
        <div className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 rounded-lg bg-[var(--bg-canvas)]/45 px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: akMeta.accent }}
              />
              <span className="text-[13px] font-medium leading-none text-[var(--text-primary)] truncate">
                {status.account?.nickname || "Doctor"}
              </span>
              {status.account?.uid && (
                <MaskedUid
                  uid={status.account.uid}
                  prefix="UID"
                  copyLabel="Arknights UID"
                />
              )}
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {status.account && status.account.level > 0 && (
                <span className="tabular-nums-ui text-[11.5px] leading-none text-[var(--text-muted)]">
                  Lv. {status.account.level}
                </span>
              )}
              <HalcyonSelect
                value={pendingServer ?? activeServer}
                options={ARKNIGHTS_SERVER_SELECT_OPTIONS}
                searchable={false}
                onChange={handleServerDropdownChange}
                className="w-[144px] sm:w-[152px]"
              />
            </div>
          </div>

          {enableAnimations ? (
            <AnimatePresence initial={false}>
              {pendingServer && pendingServer !== activeServer && (
                <motion.div
                  key="arknights-server-switch-panel"
                  variants={collapseRevealVariants}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                  className="overflow-hidden"
                >
                  {serverSwitchPanel}
                </motion.div>
              )}
            </AnimatePresence>
          ) : (
            pendingServer &&
            pendingServer !== activeServer && (
              <div className="mt-2.5">{serverSwitchPanel}</div>
            )
          )}

          <p className="m-0 mt-3 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
            Live sync automatically pauses while{" "}
            <span className="font-mono-tech text-[11px] text-[var(--text-secondary)]">
              Arknights.exe
            </span>{" "}
            is open (projecting Sanity locally instead) so your active game session is never interrupted.
          </p>

          <AccountCardActionFooter>
            <motion.button
              type="button"
              whileTap={enableAnimations ? { scale: 0.97 } : undefined}
              disabled={syncing}
              onClick={onRefreshNotes}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              {syncing ? (
                <PixelLoader variant="verifying" size={13} />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
              <span>{syncing ? "Syncing..." : "Sync profile now"}</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={enableAnimations ? { scale: 0.97 } : undefined}
              onClick={onDisconnect}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 text-[12px] text-[var(--danger-text)] transition-colors hover:bg-[var(--danger-hover)]"
            >
              <Unlink className="h-3 w-3" />
              <span>Disconnect</span>
            </motion.button>
          </AccountCardActionFooter>
        </div>
      ) : (
        <div className="p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] text-[var(--text-muted)]">Server</span>
            <SegmentedControl
              value={server}
              onChange={(v) => setServer(v as ArknightsServerOption)}
              options={ARKNIGHTS_SERVER_OPTIONS}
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
                className="tabular-nums-ui h-9 flex-1 min-w-[180px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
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

          {enableAnimations ? (
            <AnimatePresence initial={false}>
              {tokenOpen && (
                <motion.div
                  key="arknights-token-panel"
                  variants={collapseRevealVariants}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                  className="overflow-hidden"
                >
                  {tokenPanelContent}
                </motion.div>
              )}
            </AnimatePresence>
          ) : (
            tokenOpen && <div className="mt-2">{tokenPanelContent}</div>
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

const WEBHOOK_ALERT_GAMES: GameId[] = [
  "GenshinImpact",
  "StarRail",
  "ZenlessZoneZero",
  "Endfield",
  "Arknights",
  "WutheringWaves",
  "FateGrandOrder",
];

const PREVIEW_TABS: readonly { id: WebhookPreviewKind; label: string }[] = [
  { id: "daily_run", label: "Daily run" },
  { id: "routine", label: "Routine" },
  { id: "failure", label: "Failure" },
  { id: "stamina", label: "Stamina" },
  { id: "endgame", label: "Reset" },
];

const EMBED_DENSITY_OPTIONS = [
  { id: "rich", label: "Rich" },
  { id: "compact", label: "Compact" },
] as const;

function formatCooldownFooter(hours: number): string {
  if (hours === 0) return "Reminds once per cap";
  if (hours === 24) return "Reminds once a day";
  return `Reminds every ${hours}h`;
}

function DiscordEmbedPreview({
  kind,
  cfg,
}: {
  kind: WebhookPreviewKind;
  cfg: WebhookConfig;
}) {
  const { enableAnimations } = useVisualPrefs();
  const accent =
    kind === "failure"
      ? "#EBA5AD"
      : kind === "stamina"
      ? "#D6B46A"
      : kind === "endgame"
      ? "#A696D6"
      : "#82BE90";

  const authorLabel =
    kind === "daily_run"
      ? "Daily run"
      : kind === "routine"
      ? "Visual routine"
      : kind === "failure"
      ? "Needs attention"
      : kind === "stamina"
      ? cfg.batch_stamina_alerts
        ? "Stamina digest"
        : "Stamina watch"
      : "Reset radar";

  const footerText =
    kind === "daily_run"
      ? "Automated run"
      : kind === "routine"
      ? cfg.compact_mode
        ? "3 steps"
        : "3 steps in pipeline"
      : kind === "failure"
      ? cfg.compact_mode
        ? "Open History → Run log in Halcyon"
        : "Halcyon run guard"
      : kind === "stamina"
      ? cfg.batch_stamina_alerts
        ? `Bundled digest · ${formatCooldownFooter(cfg.stamina_cooldown_hours)}`
        : cfg.compact_mode
        ? formatCooldownFooter(cfg.stamina_cooldown_hours)
        : cfg.suppress_notifications
        ? "Silent delivery"
        : "Stamina alerts"
      : "Endgame reminder";

  const showMention = kind === "failure" && cfg.mention_on_failure.trim().length > 0;

  return (
    <div className="rounded-xl border border-[var(--border-hairline)] bg-[#191a1e] px-3 py-3">
      <div className="flex items-start gap-2.5">
        {/* Circular Halcyon Discord PFP */}
        <img
          src={discordAvatarImg}
          alt="Halcyon webhook avatar"
          className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-white/10"
        />

        <div className="min-w-0 flex-1">
          {/* Discord sender header */}
          <div className="flex flex-wrap items-center gap-1.5 leading-none">
            <span className="text-[13px] font-medium text-[#f2f3f5]">Halcyon</span>
            <span className="rounded-[3px] bg-[#5865f2] px-1 py-[2px] text-[9px] font-semibold tracking-wide text-white">
              APP
            </span>
            <span className="text-[10.5px] text-[#80848e]">Today at 10:24 PM</span>
            {cfg.suppress_notifications && (
              <span className="inline-flex items-center gap-1 rounded bg-white/6 px-1.5 py-0.5 text-[10px] text-[#949ba4]">
                <BellOff className="h-2.5 w-2.5" />
                <span>@silent</span>
              </span>
            )}
            {cfg.quiet_hours_enabled && (
              <span className="inline-flex items-center gap-1 rounded bg-white/6 px-1.5 py-0.5 text-[10px] text-[#949ba4]">
                <Moon className="h-2.5 w-2.5" />
                <span>
                  Quiet {cfg.quiet_start}–{cfg.quiet_end}
                </span>
              </span>
            )}
          </div>

          {showMention && (
            <div className="mt-1.5 text-[12px] text-[#dbdee1]">
              <span className="rounded bg-[#5865f2]/28 px-1 py-0.5 font-medium text-[#c9cdfb]">
                {cfg.mention_on_failure.trim()}
              </span>
            </div>
          )}

          {/* Discord Embed Container */}
          <div
            key={`${kind}-${cfg.compact_mode ? "c" : "r"}-${cfg.batch_stamina_alerts ? "b" : "s"}`}
            className={cn(
              "mt-2 max-w-[468px] overflow-hidden rounded-[6px] bg-[#232429] border border-white/[0.04]",
              enableAnimations && "animate-tab-enter-fade"
            )}
            style={{ borderLeft: `3.5px solid ${accent}` }}
          >
            <div className="px-3.5 py-2.5 space-y-2 text-[12px] text-[#dbdee1]">
              <div className="text-[11px] font-medium text-[#b5bac1]">
                {authorLabel}
              </div>

              {kind === "daily_run" && (
                <>
                  <div className="text-[14px] font-semibold tracking-[-0.01em] text-[#f2f3f5]">
                    All 3 games cleared
                  </div>
                  {cfg.compact_mode ? (
                    <div className="space-y-1 text-[11.5px] text-[#dbdee1]">
                      <div>
                        ✓ Genshin{" "}
                        <code className="rounded bg-[#17181c] px-1 py-0.5 font-mono-tech text-[10.5px] text-[#b5bac1]">
                          4m 10s
                        </code>
                        <span className="mx-1.5 text-[#6d717a]">·</span>✓ Star Rail{" "}
                        <code className="rounded bg-[#17181c] px-1 py-0.5 font-mono-tech text-[10.5px] text-[#b5bac1]">
                          3m 24s
                        </code>
                        <span className="mx-1.5 text-[#6d717a]">·</span>✓ ZZZ{" "}
                        <code className="rounded bg-[#17181c] px-1 py-0.5 font-mono-tech text-[10.5px] text-[#b5bac1]">
                          4m 08s
                        </code>
                      </div>
                      <div className="text-[10.5px] text-[#80848e]">
                        Finished in 11m 42s
                      </div>
                      <div className="collapsible-grid" data-open={cfg.include_screenshot}>
                        <div>
                          <div className="mt-1.5 flex items-center justify-between gap-2 rounded-md border border-white/[0.06] bg-gradient-to-r from-[#1a1b20] via-[#1f2027] to-[#1a1b20] px-2.5 py-2 text-[10.5px] text-[#949ba4]">
                            <span className="flex items-center gap-2 min-w-0">
                              <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[#82BE90]" />
                              <span className="truncate font-mono-tech text-[10px] text-[#b5bac1]">
                                step_03_ZenlessZoneZero.jpg
                              </span>
                            </span>
                            <span className="shrink-0 tabular-nums-ui text-[10px] text-[#80848e]">
                              1280×720
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="space-y-0.5 text-[11.5px] text-[#b5bac1]">
                        <div>
                          Finished in <strong className="text-[#f2f3f5]">11m 42s</strong>
                        </div>
                        {cfg.include_screenshot && (
                          <div className="text-[10.5px] text-[#80848e]">
                            Completion capture attached below
                          </div>
                        )}
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-0.5">
                        {[
                          { g: "Genshin Impact", d: "4m 10s" },
                          { g: "Honkai: Star Rail", d: "3m 24s" },
                          { g: "Zenless Zone Zero", d: "4m 08s" },
                        ].map((row) => (
                          <div key={row.g} className="min-w-0">
                            <div className="truncate text-[11px] font-semibold text-[#f2f3f5]">
                              {row.g}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[#82BE90]">
                              <span>✓</span>
                              <code className="rounded bg-[#17181c] px-1 py-0.5 font-mono-tech text-[10px] text-[#b5bac1]">
                                {row.d}
                              </code>
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="collapsible-grid" data-open={cfg.include_screenshot}>
                        <div>
                          <div className="mt-1 flex items-center justify-between gap-2 rounded-md border border-white/[0.06] bg-gradient-to-r from-[#1a1b20] via-[#1f2027] to-[#1a1b20] px-3 py-2.5 text-[11px] text-[#949ba4]">
                            <span className="flex items-center gap-2 min-w-0">
                              <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[#82BE90]" />
                              <span className="truncate font-mono-tech text-[10.5px] text-[#b5bac1]">
                                latest_GenshinImpact.png
                              </span>
                            </span>
                            <span className="shrink-0 text-[10px] text-[#80848e]">
                              1920×1080
                            </span>
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </>
              )}

              {kind === "routine" && (
                <>
                  <div className="text-[14px] font-semibold tracking-[-0.01em] text-[#f2f3f5]">
                    Daily Commissions
                  </div>
                  {cfg.compact_mode ? (
                    <div className="space-y-1 text-[11.5px] text-[#dbdee1]">
                      <div>
                        <span className="text-[#82BE90]">✓</span> Genshin
                        <span className="mx-1.5 text-[#6d717a]">→</span>
                        <span className="text-[#82BE90]">✓</span> Star Rail
                        <span className="mx-1.5 text-[#6d717a]">→</span>
                        <span className="text-[#82BE90]">✓</span> ZZZ
                      </div>
                      <div className="text-[10.5px] text-[#80848e]">
                        All 3 steps finished in 11m 42s
                      </div>
                      <div className="collapsible-grid" data-open={cfg.include_screenshot}>
                        <div>
                          <div className="mt-1.5 flex items-center justify-between gap-2 rounded-md border border-white/[0.06] bg-gradient-to-r from-[#1a1b20] via-[#1f2027] to-[#1a1b20] px-2.5 py-2 text-[10.5px] text-[#949ba4]">
                            <span className="flex items-center gap-2 min-w-0">
                              <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[#82BE90]" />
                              <span className="truncate font-mono-tech text-[10px] text-[#b5bac1]">
                                step_03_ZenlessZoneZero.jpg
                              </span>
                            </span>
                            <span className="shrink-0 tabular-nums-ui text-[10px] text-[#80848e]">
                              1280×720
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2 text-[11.5px] text-[#b5bac1]">
                      <div>
                        All 3 steps finished in{" "}
                        <strong className="text-[#f2f3f5]">11m 42s</strong>.
                      </div>
                      <div className="space-y-1">
                        {[
                          { n: "01", g: "Genshin Impact", d: "4m 10s" },
                          { n: "02", g: "Honkai: Star Rail", d: "3m 24s" },
                          { n: "03", g: "Zenless Zone Zero", d: "4m 08s" },
                        ].map((row) => (
                          <div key={row.n} className="flex items-center gap-2">
                            <code className="rounded bg-[#17181c] px-1 py-0.5 font-mono-tech text-[10px] text-[#949ba4]">
                              {row.n}
                            </code>
                            <span className="text-[#82BE90]">✓</span>
                            <strong className="text-[#f2f3f5]">{row.g}</strong>
                            <span className="text-[#6d717a]">—</span>
                            <span className="tabular-nums-ui text-[#b5bac1]">{row.d}</span>
                          </div>
                        ))}
                      </div>
                      {cfg.include_screenshot && (
                        <div className="text-[10.5px] text-[#80848e]">
                          3 completion captures attached below
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {kind === "failure" && (
                <>
                  {!cfg.compact_mode && (
                    <div className="text-[14px] font-semibold tracking-[-0.01em] text-[#f2f3f5]">
                      Genshin Impact (BetterGI) stopped early
                    </div>
                  )}
                  {cfg.compact_mode ? (
                    <div className="space-y-1.5 text-[11.5px] text-[#dbdee1]">
                      <div>
                        <strong className="text-[#f2f3f5]">
                          Genshin Impact (BetterGI)
                        </strong>{" "}
                        stopped early after <strong className="text-[#f2f3f5]">46s</strong> (
                        <code className="rounded bg-[#17181c] px-1 py-0.5 font-mono-tech text-[10.5px]">
                          code 1
                        </code>
                        )
                      </div>
                      <div className="border-l-2 border-[#4e5058] pl-2.5 text-[11px] text-[#b5bac1]">
                        window focus lost during domain run
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="text-[11.5px] text-[#b5bac1]">
                        Exited with{" "}
                        <code className="rounded bg-[#17181c] px-1 py-0.5 font-mono-tech text-[10.5px] text-[#dbdee1]">
                          code 1
                        </code>{" "}
                        after <strong className="text-[#f2f3f5]">46s</strong>.
                      </div>
                      <pre className="m-0 overflow-x-auto rounded bg-[#17181c] px-2.5 py-2 font-mono-tech text-[10.5px] leading-relaxed text-[#dbdee1] whitespace-pre-wrap">
                        window focus lost during domain run
                      </pre>
                      <div className="grid grid-cols-2 gap-2 pt-0.5">
                        <div>
                          <div className="text-[11px] font-semibold text-[#f2f3f5]">
                            Bot / step
                          </div>
                          <div className="text-[11px] text-[#b5bac1]">
                            Genshin Impact (BetterGI)
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] font-semibold text-[#f2f3f5]">
                            Diagnostics
                          </div>
                          <div className="text-[11px] text-[#b5bac1]">
                            History → Run log
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </>
              )}

              {kind === "stamina" &&
                (cfg.batch_stamina_alerts ? (
                  <>
                    <div className="text-[14px] font-semibold tracking-[-0.01em] text-[#f2f3f5]">
                      1 capped · 2 nearly full
                    </div>
                    <div
                      className={cn(
                        "text-[11.5px] text-[#b5bac1]",
                        cfg.compact_mode ? "space-y-1.5" : "space-y-2.5"
                      )}
                    >
                      {[
                        {
                          g: "Genshin Impact",
                          short: "Genshin",
                          r: "Original Resin",
                          bar: "▰▰▰▰▰▰▰▰  200/200",
                          cBar: "▰▰▰▰▰▰  200/200",
                          eta: "Capped",
                          capped: true,
                        },
                        {
                          g: "Honkai: Star Rail",
                          short: "Star Rail",
                          r: "Trailblaze Power",
                          bar: "▰▰▰▰▰▰▰▱  282/300",
                          cBar: "▰▰▰▰▰▱  282/300",
                          eta: "Full in 2 hours",
                          capped: false,
                        },
                        {
                          g: "Arknights",
                          short: "Arknights",
                          r: "Sanity",
                          bar: "▰▰▰▰▰▰▰▱  196/210",
                          cBar: "▰▰▰▰▰▱  196/210",
                          eta: "Full in 1 hour",
                          capped: false,
                        },
                      ].map((row) => (
                        <div key={row.g}>
                          {cfg.compact_mode ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <code className="rounded bg-[#17181c] px-1.5 py-0.5 font-mono-tech text-[10.5px] text-[#d6b46a]">
                                {row.cBar}
                              </code>
                              <strong className="text-[#f2f3f5]">{row.short}</strong>
                              <span
                                className={
                                  row.capped
                                    ? "font-semibold text-[#f2f3f5]"
                                    : "text-[#949ba4]"
                                }
                              >
                                · {row.eta}
                              </span>
                            </div>
                          ) : (
                            <>
                              <div>
                                <strong className="text-[#f2f3f5]">{row.g}</strong>
                                <span className="text-[#949ba4]"> · {row.r}</span>
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                                <code className="rounded bg-[#17181c] px-1.5 py-0.5 font-mono-tech text-[10.5px] text-[#d6b46a]">
                                  {row.bar}
                                </code>
                                <span
                                  className={
                                    row.capped
                                      ? "font-semibold text-[#f2f3f5]"
                                      : "text-[#949ba4]"
                                  }
                                >
                                  · {row.eta}
                                </span>
                              </div>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <>
                    {!cfg.compact_mode && (
                      <div className="text-[14px] font-semibold tracking-[-0.01em] text-[#f2f3f5]">
                        Original Resin nearly full
                      </div>
                    )}
                    <div className="text-[11.5px] text-[#b5bac1] space-y-1">
                      {cfg.compact_mode && (
                        <div>
                          <strong className="text-[#f2f3f5]">Genshin Impact</strong> · Original Resin
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <code className="rounded bg-[#17181c] px-1.5 py-0.5 font-mono-tech text-[11px] text-[#d6b46a]">
                          ▰▰▰▰▰▰▰▰▰▱  192/200
                        </code>
                        {cfg.compact_mode ? (
                          <span>· Full in 1 hour</span>
                        ) : (
                          <span className="text-[#949ba4]">(96%)</span>
                        )}
                      </div>
                      {!cfg.compact_mode && (
                        <div className="text-[10.5px] text-[#80848e]">
                          Genshin Impact · Full in 1 hour
                        </div>
                      )}
                    </div>
                    {!cfg.compact_mode && (
                      <div className="grid grid-cols-2 gap-2 pt-0.5">
                        <div>
                          <div className="text-[11px] font-semibold text-[#f2f3f5]">
                            Full at
                          </div>
                          <div className="text-[11px] text-[#b5bac1]">
                            11:28 PM (in 1 hour)
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] font-semibold text-[#f2f3f5]">
                            Cadence
                          </div>
                          <div className="text-[11px] text-[#b5bac1]">
                            {formatCooldownFooter(cfg.stamina_cooldown_hours)}
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                ))}

              {kind === "endgame" && (
                <>
                  {!cfg.compact_mode && (
                    <div className="text-[14px] font-semibold tracking-[-0.01em] text-[#f2f3f5]">
                      Memory of Chaos resets soon
                    </div>
                  )}
                  <div className="text-[11.5px] text-[#b5bac1]">
                    {cfg.compact_mode ? (
                      <div className="space-y-1">
                        <div>
                          <strong className="text-[#f2f3f5]">Memory of Chaos</strong>{" "}
                          (Star Rail) resets{" "}
                          <span className="rounded bg-white/8 px-1 py-0.5 text-[#dbdee1]">
                            in 18 hours
                          </span>
                        </div>
                        <div className="text-[10.5px] text-[#80848e]">
                          Progress: <strong className="text-[#b5bac1]">33 / 36★</strong> · Rewards unclaimed
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-0.5">
                        <div>
                          <strong className="text-[#f2f3f5]">Honkai: Star Rail</strong> · Resets{" "}
                          <span className="rounded bg-white/8 px-1 py-0.5 text-[#dbdee1]">
                            in 18 hours
                          </span>
                        </div>
                        <div className="text-[10.5px] text-[#80848e]">
                          Unclaimed cycle rewards are still available
                        </div>
                      </div>
                    )}
                  </div>
                  {!cfg.compact_mode && (
                    <div className="grid grid-cols-2 gap-2 pt-0.5">
                      <div>
                        <div className="text-[11px] font-semibold text-[#f2f3f5]">
                          Current progress
                        </div>
                        <div className="text-[11.5px] font-semibold text-[#f2f3f5]">
                          33 / 36★
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-semibold text-[#f2f3f5]">
                          Deadline
                        </div>
                        <div className="text-[11px] text-[#b5bac1]">
                          Mon, Nov 30, 4:00 AM
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* Discord Embed Footer */}
              <div className="pt-1 text-[10px] text-[#80848e]">
                {footerText} • Today at 10:24 PM
              </div>
            </div>
          </div>

          {kind === "routine" && !cfg.compact_mode && (
            <div className="collapsible-grid max-w-[468px]" data-open={cfg.include_screenshot}>
              <div>
                <div className="mt-1.5 space-y-1.5">
                  {[
                    {
                      n: "01",
                      g: "Genshin Impact",
                      d: "4m 10s",
                      file: "step_01_GenshinImpact.jpg",
                      color: "#D6B46A",
                    },
                    {
                      n: "02",
                      g: "Honkai: Star Rail",
                      d: "3m 24s",
                      file: "step_02_StarRail.jpg",
                      color: "#A696D6",
                    },
                    {
                      n: "03",
                      g: "Zenless Zone Zero",
                      d: "4m 08s",
                      file: "step_03_ZenlessZoneZero.jpg",
                      color: "#E08E52",
                    },
                  ].map((cap) => (
                    <div
                      key={cap.n}
                      className="overflow-hidden rounded-[6px] border border-white/[0.04] bg-[#232429] px-3 py-2"
                      style={{ borderLeft: `3.5px solid ${cap.color}` }}
                    >
                      <div className="text-[10.5px] font-medium text-[#b5bac1]">
                        {cap.n} · {cap.g} · {cap.d}
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 rounded-md border border-white/[0.06] bg-gradient-to-r from-[#1a1b20] via-[#1f2027] to-[#1a1b20] px-2.5 py-1.5 text-[10.5px] text-[#949ba4]">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <ImageIcon className="h-3 w-3 shrink-0" style={{ color: cap.color }} />
                          <span className="truncate font-mono-tech text-[10px] text-[#b5bac1]">
                            {cap.file}
                          </span>
                        </span>
                        <span className="shrink-0 tabular-nums-ui text-[9.5px] text-[#80848e]">
                          1280×720
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function DiscordWebhookCard() {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const previewTabScope = useId();
  const [cfg, setCfg] = useState<WebhookConfig>({
    enabled: false,
    url: "",
    notify_on_run_complete: true,
    notify_on_routine_complete: true,
    notify_on_failure: true,
    mention_on_failure: "",
    include_screenshot: true,
    stamina_cooldown_hours: 0,
    batch_stamina_alerts: true,
    suppress_notifications: false,
    compact_mode: false,
    quiet_hours_enabled: false,
    quiet_start: "23:00",
    quiet_end: "08:00",
    muted_games: [],
  });
  const [savedUrl, setSavedUrl] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncingAvatar, setSyncingAvatar] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [testingKind, setTestingKind] = useState<WebhookPreviewKind | null>(null);
  const [previewKind, setPreviewKind] = useState<WebhookPreviewKind>("daily_run");
  const [emptyPreviewOpen, setEmptyPreviewOpen] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    let active = true;
    cachedFetch("ops:webhook-config", 30_000, getWebhookConfig)
      .then((res) => {
        if (!active) return;
        const hydrated: WebhookConfig = {
          ...res,
          stamina_cooldown_hours: res.stamina_cooldown_hours ?? 0,
          batch_stamina_alerts: res.batch_stamina_alerts ?? true,
          suppress_notifications: res.suppress_notifications ?? false,
          compact_mode: res.compact_mode ?? false,
          quiet_hours_enabled: res.quiet_hours_enabled ?? false,
          quiet_start: res.quiet_start || "23:00",
          quiet_end: res.quiet_end || "08:00",
          muted_games: Array.isArray(res.muted_games) ? res.muted_games : [],
        };
        setCfg(hydrated);
        setSavedUrl(hydrated.url.trim());
        setLoaded(true);
      })
      .catch(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const update = (patch: Partial<WebhookConfig>) => {
    setCfg((prev) => ({ ...prev, ...patch }));
    setDirty(true);
  };

  const toggleMutedGame = (gameId: GameId) => {
    const exists = cfg.muted_games.includes(gameId);
    const next = exists
      ? cfg.muted_games.filter((g) => g !== gameId)
      : [...cfg.muted_games, gameId];
    update({ muted_games: next });
  };

  const hasSavedUrl = savedUrl.length > 0;
  const hasDraftUrl = cfg.url.trim().length > 0;
  const hasAnyUrl = hasSavedUrl || hasDraftUrl;

  const handleSave = async () => {
    setSaving(true);
    try {
      const trimmedUrl = cfg.url.trim();
      const payload: WebhookConfig = {
        ...cfg,
        url: trimmedUrl,
        enabled: !hasSavedUrl && trimmedUrl ? true : trimmedUrl ? cfg.enabled : false,
      };
      const saved = await saveWebhookConfig(payload);
      primeCache("ops:webhook-config", saved, 30_000);
      setCfg(saved);
      setSavedUrl(saved.url.trim());
      setDirty(false);
      window.dispatchEvent(
        new CustomEvent("halcyon:webhook-config-updated", { detail: saved })
      );
      halcyonToast.success("Webhook settings saved", {
        category: "Integrations",
        description:
          "Updated Discord webhook delivery rules and synced Halcyon's avatar.",
      });
    } catch (err) {
      halcyonToast.error("Could not save webhook settings", {
        category: "Integrations",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSyncAvatar = async () => {
    if (!cfg.url.trim() || syncingAvatar) return;
    setSyncingAvatar(true);
    try {
      const saved = await saveWebhookConfig({ ...cfg, url: cfg.url.trim() });
      primeCache("ops:webhook-config", saved, 30_000);
      setCfg(saved);
      setSavedUrl(saved.url.trim());
      setDirty(false);
      window.dispatchEvent(
        new CustomEvent("halcyon:webhook-config-updated", { detail: saved })
      );
      halcyonToast.success("Discord avatar synced", {
        category: "Integrations",
        description: "Updated the webhook profile name and circular Halcyon icon.",
      });
    } catch (err) {
      halcyonToast.error("Could not sync avatar", {
        category: "Integrations",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSyncingAvatar(false);
    }
  };

  const handleClear = async () => {
    if (!hasAnyUrl || clearing) return;
    if (!hasSavedUrl) {
      setCfg((prev) => ({ ...prev, url: "", enabled: false }));
      setDirty(false);
      return;
    }
    setClearing(true);
    try {
      const clearedPayload: WebhookConfig = {
        ...cfg,
        url: "",
        enabled: false,
      };
      const saved = await saveWebhookConfig(clearedPayload);
      primeCache("ops:webhook-config", saved, 30_000);
      setCfg(saved);
      setSavedUrl("");
      setDirty(false);
      window.dispatchEvent(
        new CustomEvent("halcyon:webhook-config-updated", { detail: saved })
      );
      halcyonToast.success("Webhook disconnected", {
        category: "Integrations",
        description: "Removed the saved Discord webhook URL.",
      });
    } catch (err) {
      halcyonToast.error("Could not clear webhook", {
        category: "Integrations",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setClearing(false);
    }
  };

  const handleTest = async (kind: WebhookPreviewKind) => {
    setTestingKind(kind);
    try {
      const msg = await testDiscordWebhook(cfg.url.trim() || undefined, kind, cfg);
      halcyonToast.success("Test webhook delivered", {
        category: "Integrations",
        description: msg || "Sent a live preview embed to your Discord channel.",
      });
    } catch (err) {
      halcyonToast.error("Webhook test failed", {
        category: "Integrations",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTestingKind(null);
    }
  };

  const activePreviewLabel =
    PREVIEW_TABS.find((t) => t.id === previewKind)?.label ?? "Daily run";

  const statusMeta = !loaded
    ? { dot: "bg-[var(--text-subtle)]/40", label: "Loading", tone: "text-[var(--text-subtle)]" }
    : hasSavedUrl && cfg.enabled
      ? { dot: "bg-[#82be90]", label: "Connected", tone: "text-[#82be90]" }
      : hasSavedUrl
        ? { dot: "bg-[#d6b46a]", label: "Paused", tone: "text-[#d6b46a]" }
        : hasDraftUrl
          ? { dot: "bg-[#d6b46a]", label: "Unsaved", tone: "text-[#d6b46a]" }
          : {
              dot: "bg-[var(--text-subtle)]/45",
              label: "Not configured",
              tone: "text-[var(--text-subtle)]",
            };

  const previewTabsBar = (
    <div
      role="tablist"
      aria-label="Discord embed preview type"
      className="flex w-full items-center rounded-lg bg-[var(--bg-sidebar)]/90 p-0.5 select-none"
    >
      {PREVIEW_TABS.map((tab) => {
        const active = tab.id === previewKind;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => setPreviewKind(tab.id)}
            className={cn(
              "btn-press relative flex-1 whitespace-nowrap rounded-md px-1.5 py-1 text-center text-[11px] font-medium transition-colors duration-150",
              active
                ? "text-[var(--text-primary)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            )}
          >
            {active && (
              <motion.span
                layoutId={`webhook-preview-tab-${previewTabScope}`}
                aria-hidden="true"
                transition={enableAnimations ? pillSpring : { duration: 0 }}
                className="pointer-events-none absolute inset-0 z-0 rounded-md bg-[var(--bg-hover)] shadow-[inset_0_1px_0_var(--surface-highlight)]"
              />
            )}
            <span className="relative z-10">{tab.label}</span>
          </button>
        );
      })}
    </div>
  );

  return (
    <section className="surface-card rounded-xl border border-white/[0.07] overflow-hidden">
      {/* Header */}
      <div
        className={cn(
          "relative flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] px-5 py-3.5",
          showDitherTextures && "surface-dot-grid"
        )}
      >
        <div className="relative z-10 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span
              aria-hidden="true"
              className={cn("h-2 w-2 shrink-0 rounded-full", statusMeta.dot)}
            />
            <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
              Discord Webhook
            </h2>
            <span
              className={cn(
                "text-[11.5px] font-medium leading-none",
                statusMeta.tone
              )}
            >
              · {statusMeta.label}
            </span>
          </div>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            Send run summaries, routine pipelines, failure alerts, and stamina digests to a Discord channel.
          </p>
        </div>

        {loaded && hasAnyUrl && (
          <div className="relative z-10 flex items-center gap-2.5 shrink-0">
            <span className="hidden sm:inline text-[11.5px] text-[var(--text-muted)]">
              {cfg.enabled ? "Active" : "Paused"}
            </span>
            <InlineSwitch
              checked={cfg.enabled}
              onToggle={() => update({ enabled: !cfg.enabled })}
            />
          </div>
        )}
      </div>

      {/* Connection Strip */}
      <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/25 px-5 py-3.5">
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          <SecretField
            kind="webhook"
            size="sm"
            value={cfg.url}
            onChange={(url) => update({ url })}
            placeholder={loaded ? "https://discord.com/api/webhooks/..." : ""}
            ariaLabel="Discord Webhook URL"
            className="min-w-[200px] flex-1"
          />

          <div className="flex items-center gap-1.5 shrink-0">
            {dirty || !hasSavedUrl ? (
              <motion.button
                type="button"
                whileTap={enableAnimations ? { scale: 0.97 } : undefined}
                disabled={saving || (!hasDraftUrl && !dirty)}
                onClick={handleSave}
                className="btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
              >
                {saving && <PixelLoader variant="configuring" size={12} />}
                <span>
                  {saving ? "Saving..." : hasSavedUrl ? "Save" : "Connect"}
                </span>
              </motion.button>
            ) : (
              <button
                type="button"
                disabled={syncingAvatar || clearing}
                onClick={handleSyncAvatar}
                title="Re-upload Halcyon's circular avatar and name to this webhook"
                className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
              >
                {syncingAvatar ? (
                  <PixelLoader variant="configuring" size={12} />
                ) : (
                  <RefreshCw className="h-3 w-3" />
                )}
                <span>{syncingAvatar ? "Syncing..." : "Sync avatar"}</span>
              </button>
            )}

            {hasAnyUrl && (
              <button
                type="button"
                disabled={clearing || saving}
                onClick={handleClear}
                title={hasSavedUrl ? "Clear and disconnect webhook" : "Clear input"}
                className="btn-press inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[11.5px] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
              >
                <X className="h-3 w-3" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Body: Compact onboarding when no URL, or balanced 2-column Controls + Live Preview */}
      {!hasAnyUrl ? (
        <div className="px-5 py-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="m-0 text-[12px] leading-relaxed text-[var(--text-muted)]">
              Create a webhook in Discord (Channel Settings → Integrations → Webhooks) and paste its URL above to unlock delivery rules and test sends.
            </p>
            <button
              type="button"
              onClick={() => setEmptyPreviewOpen((open) => !open)}
              className="btn-press inline-flex shrink-0 items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
            >
              <ChevronDown
                className={cn(
                  "h-3 w-3 transition-transform duration-150",
                  emptyPreviewOpen ? "" : "-rotate-90"
                )}
              />
              <span>{emptyPreviewOpen ? "Hide embed preview" : "Preview Discord embeds"}</span>
            </button>
          </div>

          <div className="collapsible-grid" data-open={emptyPreviewOpen}>
            <div>
              <div className="pt-1 space-y-2.5">
                <div className="max-w-[360px]">{previewTabsBar}</div>
                <div className="max-w-[480px]">
                  <DiscordEmbedPreview kind={previewKind} cfg={cfg} />
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
          {/* Left column: Grouped Controls */}
          <div className="p-5 space-y-5 min-w-0">
            {hasSavedUrl && !cfg.enabled && (
              <div className="rounded-lg border border-[#d6b46a]/22 bg-[#d6b46a]/8 px-3 py-2 text-[11.5px] text-[var(--text-secondary)]">
                Webhook delivery is paused. Turn the switch on in the header to resume sending embeds.
              </div>
            )}

            {/* Events group */}
            <div
              className={cn(
                "space-y-1 transition-opacity duration-150",
                hasSavedUrl && !cfg.enabled && "opacity-65"
              )}
            >
              <div className="pb-1 text-[11.5px] font-medium text-[var(--text-subtle)]">
                Events
              </div>
              <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]">
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                      Daily run summary
                    </div>
                    <div className="text-[11.5px] text-[var(--text-muted)]">
                      Post results when single-game or All Dailies runs finish.
                    </div>
                  </div>
                  <InlineSwitch
                    checked={cfg.notify_on_run_complete}
                    onToggle={() =>
                      update({ notify_on_run_complete: !cfg.notify_on_run_complete })
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                      Visual Routine summaries
                    </div>
                    <div className="text-[11.5px] text-[var(--text-muted)]">
                      Post per-step completion results when a routine ends.
                    </div>
                  </div>
                  <InlineSwitch
                    checked={cfg.notify_on_routine_complete}
                    onToggle={() =>
                      update({
                        notify_on_routine_complete: !cfg.notify_on_routine_complete,
                      })
                    }
                  />
                </div>

                <div className="py-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                        Failure alerts
                      </div>
                      <div className="text-[11.5px] text-[var(--text-muted)]">
                        Alert immediately if a bot exits early or a step fails.
                      </div>
                    </div>
                    <InlineSwitch
                      checked={cfg.notify_on_failure}
                      onToggle={() =>
                        update({ notify_on_failure: !cfg.notify_on_failure })
                      }
                    />
                  </div>
                  {cfg.notify_on_failure && (
                    <input
                      type="text"
                      value={cfg.mention_on_failure}
                      onChange={(e) =>
                        update({ mention_on_failure: e.target.value })
                      }
                      placeholder="Optional failure mention, e.g. <@123456789012345678>"
                      aria-label="Optional failure mention"
                      className="font-mono-tech h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none transition-colors duration-150 focus:border-[var(--border-strong)]"
                    />
                  )}
                </div>

                <div className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                      Attach screenshots
                    </div>
                    <div className="text-[11.5px] text-[var(--text-muted)]">
                      Include completion captures in daily run and visual routine embeds.
                    </div>
                  </div>
                  <InlineSwitch
                    checked={cfg.include_screenshot}
                    onToggle={() =>
                      update({ include_screenshot: !cfg.include_screenshot })
                    }
                  />
                </div>
              </div>
            </div>

            {/* Delivery & quiet hours group */}
            <div
              className={cn(
                "space-y-1 transition-opacity duration-150",
                hasSavedUrl && !cfg.enabled && "opacity-65"
              )}
            >
              <div className="pb-1 text-[11.5px] font-medium text-[var(--text-subtle)]">
                Delivery &amp; quiet hours
              </div>
              <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]">
                <div className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                      Embed density
                    </div>
                    <div className="text-[11.5px] text-[var(--text-muted)]">
                      Rich shows multi-column grids; Compact uses tighter single blocks.
                    </div>
                  </div>
                  <SegmentedControl
                    size="sm"
                    variant="primary"
                    value={cfg.compact_mode ? "compact" : "rich"}
                    onChange={(v) => update({ compact_mode: v === "compact" })}
                    options={EMBED_DENSITY_OPTIONS}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                      Silent delivery (@silent)
                    </div>
                    <div className="text-[11.5px] text-[var(--text-muted)]">
                      Post without triggering phone or desktop notification sounds.
                    </div>
                  </div>
                  <InlineSwitch
                    checked={cfg.suppress_notifications}
                    onToggle={() =>
                      update({
                        suppress_notifications: !cfg.suppress_notifications,
                      })
                    }
                  />
                </div>

                <div className="py-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-primary)]">
                        <Moon className="h-3 w-3 text-[var(--text-muted)]" />
                        <span>Quiet hours</span>
                      </div>
                      <div className="text-[11.5px] text-[var(--text-muted)]">
                        Pause alerts during your sleep or focus window (local time).
                      </div>
                    </div>
                    <InlineSwitch
                      checked={cfg.quiet_hours_enabled}
                      onToggle={() =>
                        update({ quiet_hours_enabled: !cfg.quiet_hours_enabled })
                      }
                    />
                  </div>

                  {enableAnimations ? (
                    <AnimatePresence initial={false}>
                      {cfg.quiet_hours_enabled && (
                        <motion.div
                          key="quiet-hours-panel"
                          variants={collapseRevealVariants}
                          initial="initial"
                          animate="animate"
                          exit="exit"
                          className="overflow-hidden"
                        >
                          <div className="mt-2.5 flex flex-wrap items-center gap-2.5 text-[11.5px] text-[var(--text-secondary)]">
                            <label className="flex items-center gap-1.5">
                              <span className="text-[var(--text-muted)]">From</span>
                              <input
                                type="time"
                                value={cfg.quiet_start}
                                onChange={(e) =>
                                  update({ quiet_start: e.target.value })
                                }
                                className="tabular-nums-ui h-7 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 text-[11.5px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
                              />
                            </label>
                            <span className="text-[var(--text-subtle)]">–</span>
                            <label className="flex items-center gap-1.5">
                              <span className="text-[var(--text-muted)]">To</span>
                              <input
                                type="time"
                                value={cfg.quiet_end}
                                onChange={(e) =>
                                  update({ quiet_end: e.target.value })
                                }
                                className="tabular-nums-ui h-7 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 text-[11.5px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
                              />
                            </label>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  ) : (
                    cfg.quiet_hours_enabled && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-2.5 text-[11.5px] text-[var(--text-secondary)]">
                        <label className="flex items-center gap-1.5">
                          <span className="text-[var(--text-muted)]">From</span>
                          <input
                            type="time"
                            value={cfg.quiet_start}
                            onChange={(e) =>
                              update({ quiet_start: e.target.value })
                            }
                            className="tabular-nums-ui h-7 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 text-[11.5px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
                          />
                        </label>
                        <span className="text-[var(--text-subtle)]">–</span>
                        <label className="flex items-center gap-1.5">
                          <span className="text-[var(--text-muted)]">To</span>
                          <input
                            type="time"
                            value={cfg.quiet_end}
                            onChange={(e) =>
                              update({ quiet_end: e.target.value })
                            }
                            className="tabular-nums-ui h-7 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 text-[11.5px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
                          />
                        </label>
                      </div>
                    )
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5 py-2.5">
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                      Stamina reminder cadence
                    </div>
                    <div className="text-[11.5px] text-[var(--text-muted)]">
                      Minimum gap between near-cap pings per game.
                    </div>
                  </div>
                  <SegmentedControl
                    size="sm"
                    variant="primary"
                    value={String(cfg.stamina_cooldown_hours)}
                    onChange={(v) => update({ stamina_cooldown_hours: Number(v) })}
                    options={STAMINA_COOLDOWN_OPTIONS}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                      Bundle stamina alerts into one digest
                    </div>
                    <div className="text-[11.5px] text-[var(--text-muted)]">
                      Combines multiple capped games into a single clean message.
                    </div>
                  </div>
                  <InlineSwitch
                    checked={cfg.batch_stamina_alerts}
                    onToggle={() =>
                      update({ batch_stamina_alerts: !cfg.batch_stamina_alerts })
                    }
                  />
                </div>

                <div className="py-2.5 space-y-2">
                  <div>
                    <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                      Mute alerts per game
                    </div>
                    <div className="text-[11.5px] text-[var(--text-muted)]">
                      Click any game to silence its Discord stamina and reset pings.
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {WEBHOOK_ALERT_GAMES.map((gid) => {
                      const meta = GAMES[gid];
                      const muted = cfg.muted_games.includes(gid);
                      return (
                        <button
                          key={gid}
                          type="button"
                          onClick={() => toggleMutedGame(gid)}
                          className={cn(
                            "btn-press inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] transition-colors duration-150",
                            muted
                              ? "bg-[var(--bg-sidebar)]/55 text-[var(--text-subtle)] line-through"
                              : "bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                          )}
                        >
                          <span
                            className={cn(
                              "h-1.5 w-1.5 rounded-full transition-opacity",
                              muted ? "opacity-30" : "opacity-100"
                            )}
                            style={{ backgroundColor: meta.accent }}
                          />
                          <span>{meta.shortName}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {dirty && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-3.5">
                <span className="text-[11.5px] text-[var(--text-subtle)]">
                  Unsaved draft — live preview &amp; test sends reflect your changes.
                </span>
                <motion.button
                  type="button"
                  whileTap={enableAnimations ? { scale: 0.97 } : undefined}
                  disabled={saving}
                  onClick={handleSave}
                  className="btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
                >
                  {saving && <PixelLoader variant="configuring" size={12} />}
                  <span>{saving ? "Saving..." : "Save changes"}</span>
                </motion.button>
              </div>
            )}
          </div>

          {/* Right column: Sticky 1:1 Live Preview */}
          <div className="bg-[var(--bg-canvas)]/28 p-4 min-w-0">
            <div className="lg:sticky lg:top-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                  Live preview
                </span>
                <button
                  type="button"
                  disabled={testingKind !== null || !cfg.url.trim()}
                  onClick={() => handleTest(previewKind)}
                  title={`Send a test ${activePreviewLabel.toLowerCase()} embed to Discord`}
                  className="btn-press inline-flex h-7 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  {testingKind === previewKind ? (
                    <PixelLoader variant="configuring" size={11} />
                  ) : (
                    <Send className="h-3 w-3" />
                  )}
                  <span>
                    {testingKind === previewKind
                      ? "Sending..."
                      : `Send test`}
                  </span>
                </button>
              </div>

              {previewTabsBar}

              <DiscordEmbedPreview kind={previewKind} cfg={cfg} />

              <p className="m-0 text-[11px] leading-relaxed text-[var(--text-subtle)]">
                Updates live as you tune Rich/Compact, @silent, and Quiet hours. Circular avatar syncs on save or test.
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

/* ===========================
   DISCORD RICH PRESENCE LIVE PREVIEW
=========================== */

type RpcPreviewMode = "automating" | "playing" | "idle";

const RPC_PREVIEW_MODES: Array<{ id: RpcPreviewMode; label: string }> = [
  { id: "automating", label: "Automating" },
  { id: "playing", label: "Playing" },
  { id: "idle", label: "Idle" },
];

export function DiscordRpcPreview({
  enabled,
  showGame,
  showAccountDetails,
  showIdle,
}: {
  enabled: boolean;
  showGame: boolean;
  showAccountDetails: boolean;
  showIdle: boolean;
}) {
  const [mode, setMode] = useState<RpcPreviewMode>("automating");
  const [selectedGame, setSelectedGame] = useState<GameId>("GenshinImpact");
  const [imgFailedFor, setImgFailedFor] = useState<string | null>(null);

  const selectableGames =
    mode === "automating"
      ? GAME_LIST.filter((g) => !g.launcherOnly)
      : GAME_LIST;

  const activeGameId: GameId =
    mode === "automating" && GAMES[selectedGame].launcherOnly
      ? "GenshinImpact"
      : selectedGame;
  const meta = GAMES[activeGameId];
  const usesSharedHalcyonApp =
    (DISCORD_RPC_APPS[activeGameId] as string) === DISCORD_RPC_APPS.Halcyon;
  const discordAppName: Record<GameId, string> = {
    GenshinImpact: "Genshin Impact",
    StarRail: "Honkai Star Rail",
    ZenlessZoneZero: "Zenless Zone Zero",
    Endfield: "Arknights Endfield",
    Arknights: "Arknights",
    Nikke: "Goddess of Victory NIKKE",
    Morimens: "Morimens",
    WutheringWaves: "Wuthering Waves",
    SilverPalace: "Silver Palace",
    FateGrandOrder: "Fate/Grand Order",
  };
  const sampleAccountOverlay: Record<
    GameId,
    { identity: string; hasProfileButton: boolean }
  > = {
    GenshinImpact: {
      identity: "Traveler · AR 60",
      hasProfileButton: true,
    },
    StarRail: {
      identity: "Trailblazer · TL 70",
      hasProfileButton: true,
    },
    ZenlessZoneZero: {
      identity: "Proxy · IK 60",
      hasProfileButton: true,
    },
    Endfield: {
      identity: "Endministrator · Lv. 45",
      hasProfileButton: false,
    },
    Arknights: {
      identity: "Dr. Kal'tsit · Lv. 120",
      hasProfileButton: false,
    },
    Nikke: {
      identity: "Commander · Lv. 320",
      hasProfileButton: false,
    },
    Morimens: {
      identity: "Keeper · Lv. 65",
      hasProfileButton: true,
    },
    WutheringWaves: {
      identity: "Rover · UL 80 · 180/240 WP",
      hasProfileButton: false,
    },
    SilverPalace: {
      identity: "",
      hasProfileButton: false,
    },
    FateGrandOrder: {
      identity: "Master Lv.170 · NA · 4 support decks",
      hasProfileButton: true,
    },
  };

  // Determine whether this state would actually be visible on Discord with current toggles
  const isHidden =
    !enabled ||
    (mode === "idle" && !showIdle) ||
    (mode === "playing" && !showGame && !showIdle);

  // Mirror exact fields from App.tsx syncRpc()
  let appTitle = "Halcyon";
  let details = "Idle in Halcyon";
  let stateLine = "Ready for daily routines";
  let largeImageUrl: string = discordAvatarImg;
  let largeText = "Halcyon";
  let showSmallBadge = false;
  let showProfileButton = false;
  let elapsed = "04:12";

  if (mode === "automating") {
    if (showGame) {
      const sample = sampleAccountOverlay[activeGameId];
      appTitle = usesSharedHalcyonApp ? "Halcyon" : discordAppName[activeGameId];
      details = usesSharedHalcyonApp
        ? `${meta.name} · Automating dailies`
        : "Automating dailies";
      stateLine =
        showAccountDetails && sample.identity ? sample.identity : meta.botName;
      largeImageUrl = DISCORD_RPC_GAME_ASSETS[activeGameId];
      largeText =
        showAccountDetails && sample.identity ? sample.identity : meta.name;
      showSmallBadge = true;
      showProfileButton = showAccountDetails && sample.hasProfileButton;
      elapsed = "03:24";
    } else {
      appTitle = "Halcyon";
      details = "Automating dailies";
      stateLine = "";
      largeImageUrl = discordAvatarImg;
      largeText = "Halcyon";
      showSmallBadge = false;
      elapsed = "03:24";
    }
  } else if (mode === "playing") {
    if (showGame) {
      const sample = sampleAccountOverlay[activeGameId];
      appTitle = usesSharedHalcyonApp ? "Halcyon" : discordAppName[activeGameId];
      details = usesSharedHalcyonApp
        ? `${meta.name} · In Game`
        : "In Game";
      stateLine =
        showAccountDetails && sample.identity ? sample.identity : "";
      largeImageUrl = DISCORD_RPC_GAME_ASSETS[activeGameId];
      largeText =
        showAccountDetails && sample.identity ? sample.identity : meta.name;
      showSmallBadge = true;
      showProfileButton = showAccountDetails && sample.hasProfileButton;
      elapsed = "28:15";
    } else {
      // Falls back to idle when showGame is off
      appTitle = "Halcyon";
      details = "Idle in Halcyon";
      stateLine = "Ready for daily routines";
      largeImageUrl = discordAvatarImg;
      largeText = "Halcyon";
      showSmallBadge = false;
      elapsed = "12:04";
    }
  }

  const effectiveLargeSrc =
    imgFailedFor === largeImageUrl ? discordAvatarImg : largeImageUrl;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
            Live Discord preview
          </span>
          <SegmentedControl
            size="sm"
            variant="subtle"
            value={mode}
            onChange={(v) => setMode(v as RpcPreviewMode)}
            options={RPC_PREVIEW_MODES}
          />
        </div>

        {isHidden && (
          <span className="text-[11px] text-[var(--text-subtle)]">
            {!enabled
              ? "Hidden · RPC off"
              : mode === "idle"
                ? "Hidden · Idle RPC off"
                : "Hidden · Game & Idle off"}
          </span>
        )}
      </div>

      {/* Compact game picker when previewing Automating or Playing */}
      {mode !== "idle" && showGame && (
        <div className="flex flex-wrap items-center gap-1.5">
          {selectableGames.map((g) => {
            const active = g.id === activeGameId;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => setSelectedGame(g.id)}
                style={
                  active
                    ? {
                        borderColor: `${g.accent}66`,
                        backgroundColor: `${g.accent}18`,
                        color: "var(--text-primary)",
                      }
                    : undefined
                }
                className={cn(
                  "btn-press inline-flex h-6 items-center gap-1.5 rounded-md border px-2 text-[11px] transition-colors duration-150",
                  active
                    ? "font-medium"
                    : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-secondary)]"
                )}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: g.accent }}
                />
                <span>{g.shortName}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* 1:1 Discord Profile Activity Card mockup */}
      <div
        className={cn(
          "rounded-xl border border-white/[0.06] bg-[#1e1f22] p-3.5 text-left shadow-inner transition-opacity duration-150",
          isHidden ? "opacity-50" : "opacity-100"
        )}
      >
        <div className="rounded-lg bg-[#232428] p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[#b5bac1]">
              Playing
            </span>
            <span className="text-[10px] text-[#80848e]">
              Discord profile activity
            </span>
          </div>

          <div className="flex items-center gap-3.5">
            {/* Large artwork + optional circular Halcyon corner badge */}
            <div className="relative h-16 w-16 shrink-0">
              <img
                src={effectiveLargeSrc}
                alt={largeText}
                title={largeText}
                onError={() => setImgFailedFor(largeImageUrl)}
                className="h-16 w-16 rounded-lg object-cover bg-[#111214]"
              />
              {showSmallBadge && (
                <img
                  src={discordAvatarImg}
                  alt="Halcyon Automation Hub"
                  title="Halcyon Automation Hub"
                  className="absolute -bottom-1 -right-1 h-6 w-6 rounded-full object-cover ring-[3px] ring-[#232428] bg-[var(--bg-canvas)]"
                />
              )}
            </div>

            {/* Activity text stack */}
            <div className="min-w-0 flex-1 space-y-0.5 leading-snug">
              <div className="truncate text-[13.5px] font-semibold text-[#f2f3f5]">
                {appTitle}
              </div>
              {details && (
                <div className="truncate text-[12px] text-[#dbdee1]">
                  {details}
                </div>
              )}
              {stateLine && (
                <div className="truncate text-[12px] text-[#b5bac1]">
                  {stateLine}
                </div>
              )}
              <div className="tabular-nums-ui flex items-center gap-1 pt-0.5 text-[11.5px] font-medium text-[#23a55a]">
                <Gamepad2 className="h-3.5 w-3.5 shrink-0" />
                <span>{elapsed}</span>
              </div>
            </div>
          </div>

          {showProfileButton && (
            <div className="mt-2.5">
              <div className="flex h-8 w-full items-center justify-center rounded-md bg-[#4e5058] text-[12px] font-medium text-[#f2f3f5] select-none">
                View Profile
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ===========================
   REMOTE ACCESS (TAILSCALE) CARD
=========================== */

function QrCodeIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <rect x="2" y="2" width="4.5" height="4.5" rx="0.75" />
      <rect x="9.5" y="2" width="4.5" height="4.5" rx="0.75" />
      <rect x="2" y="9.5" width="4.5" height="4.5" rx="0.75" />
      <path d="M9.5 9.5h1.5v1.5H9.5zM12.5 9.5H14M12.5 12.5H14V14h-1.5M9.5 12.5V14" />
    </svg>
  );
}

interface PairingQrModalData {
  baseUrl: string;
  label: string;
  pathData: string;
  viewBoxSize: number;
}

function buildQrSvgMatrix(pairingUrl: string): { pathData: string; viewBoxSize: number } {
  const qr = createQrCode(pairingUrl, { errorCorrectionLevel: "M" });
  const size = qr.modules.size;
  const quietZone = 4;
  const segments: string[] = [];
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (qr.modules.get(row, col)) {
        segments.push(`M${col + quietZone},${row + quietZone}h1v1h-1z`);
      }
    }
  }
  return {
    pathData: segments.join(""),
    viewBoxSize: size + quietZone * 2,
  };
}

export function RemoteAccessCard() {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const isDesktop = isTauriEnv();
  const qrTitleId = useId();
  const [status, setStatus] = useState<RemoteAccessStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [togglingBridge, setTogglingBridge] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copyingPairingKey, setCopyingPairingKey] = useState<string | null>(null);
  const [loadingQrKey, setLoadingQrKey] = useState<string | null>(null);
  const [qrModal, setQrModal] = useState<PairingQrModalData | null>(null);
  const mountedRef = useRef(true);
  const reqIdRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!qrModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setQrModal(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [qrModal]);

  const refresh = async (force = false) => {
    const reqId = ++reqIdRef.current;
    setLoading(true);
    try {
      const res = await cachedFetch(
        "ops:remote-access",
        30_000,
        getRemoteAccessStatus,
        force
      );
      if (!mountedRef.current || reqId !== reqIdRef.current) return;
      setStatus(res);
    } catch {
      // ignore
    } finally {
      if (mountedRef.current && reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    void refresh(false);
  }, []);

  const bridgeEnabled = status ? (status.bridge_enabled ?? true) : true;
  const bridgeAvailable = Boolean(status && (status.bridge_running || bridgeEnabled));

  const handleToggleBridge = async () => {
    if (!isDesktop || !status || togglingBridge) return;
    const nextEnabled = !bridgeEnabled;
    setTogglingBridge(true);
    if (!nextEnabled) {
      setQrModal(null);
    }
    try {
      const next = await setBridgeEnabled(nextEnabled);
      primeCache("ops:remote-access", next, 30_000);
      if (!mountedRef.current) return;
      setStatus(next);
      const disabledServeToo = !nextEnabled && status.tailscale_serve_active && !next.tailscale_serve_active;
      halcyonToast.success(
        nextEnabled ? "Local HTTP bridge enabled" : "Local HTTP bridge disabled",
        {
          category: "Integrations",
          description: nextEnabled
            ? "Halcyon is listening on 127.0.0.1:1422 (loopback only) for remote access."
            : disabledServeToo
              ? "Closed 127.0.0.1:1422 and turned off Tailscale Serve."
              : "Closed 127.0.0.1:1422 — no local HTTP port is open.",
        }
      );
    } catch (err) {
      halcyonToast.error("Could not update local HTTP bridge", {
        category: "Integrations",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (mountedRef.current) setTogglingBridge(false);
    }
  };

  const handleToggleServe = async () => {
    if (!status) return;
    setToggling(true);
    try {
      const next = await setTailscaleServe(!status.tailscale_serve_active);
      primeCache("ops:remote-access", next, 30_000);
      if (!mountedRef.current) return;
      setStatus(next);
      halcyonToast.success(
        next.tailscale_serve_active
          ? "Tailscale remote access enabled"
          : "Tailscale remote access disabled",
        {
          category: "Integrations",
          description: next.tailscale_serve_active
            ? "Halcyon is now reachable privately over your tailnet HTTPS URL."
            : "Stopped serving Halcyon over Tailscale HTTPS.",
        }
      );
    } catch (err) {
      halcyonToast.error("Could not update Tailscale Serve", {
        category: "Integrations",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (mountedRef.current) setToggling(false);
    }
  };

  const markCopied = (key: string) => {
    setCopiedKey(key);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null;
      if (mountedRef.current) setCopiedKey(null);
    }, 1800);
  };

  const handleCopy = async (url: string, key: string) => {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard access is unavailable.");
      }
      await navigator.clipboard.writeText(url);
      if (!mountedRef.current) return;
      markCopied(key);
      halcyonToast.success("Remote URL copied", {
        category: "Integrations",
        description: `Copied ${url} to your clipboard.`,
      });
    } catch (err) {
      halcyonToast.error("Could not copy remote URL", {
        category: "Integrations",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleCopyPairingLink = async (baseUrl: string, key: string) => {
    if (!isDesktop || copyingPairingKey !== null) return;
    setCopyingPairingKey(key);
    try {
      const pairingUrl = await getBridgePairingUrl(baseUrl);
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard access is unavailable.");
      }
      await navigator.clipboard.writeText(pairingUrl);
      if (!mountedRef.current) return;
      markCopied(key);
      halcyonToast.success("Pairing link copied", {
        category: "Integrations",
        description:
          "Open this link once on your phone or browser to pair it with Halcyon. Keep it private — it contains your local access token.",
      });
    } catch (err) {
      halcyonToast.error("Could not copy pairing link", {
        category: "Integrations",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (mountedRef.current) setCopyingPairingKey(null);
    }
  };

  const handleShowQrCode = async (baseUrl: string, label: string, key: string) => {
    if (!isDesktop || loadingQrKey !== null) return;
    setLoadingQrKey(key);
    try {
      const pairingUrl = await getBridgePairingUrl(baseUrl);
      const { pathData, viewBoxSize } = buildQrSvgMatrix(pairingUrl);
      if (!mountedRef.current) return;
      setQrModal({ baseUrl, label, pathData, viewBoxSize });
    } catch (err) {
      halcyonToast.error("Could not generate pairing QR code", {
        category: "Integrations",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (mountedRef.current) setLoadingQrKey(null);
    }
  };

  const closeQrModal = () => setQrModal(null);

  const showTailscalePanel =
    Boolean(status?.https_url) ||
    Boolean(status?.tailscale_serve_active && status?.http_ip_url);

  const tailscaleUrlPanel = showTailscalePanel ? (
    <div className="border-t border-white/[0.07] px-5 py-3.5 space-y-2 bg-[var(--bg-canvas)]/25">
      {status?.https_url && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[var(--bg-elevated)]/80 px-3 py-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-subtle)]">
              <ShieldCheck className="h-3 w-3 text-[#82be90]" />
              <span>Private Tailscale HTTPS URL</span>
            </div>
            <div className="font-mono-tech mt-0.5 text-[12.5px] text-[var(--text-primary)] truncate">
              {status.https_url}
            </div>
          </div>
          <div className="flex flex-wrap shrink-0 items-center gap-1.5">
            {isDesktop && (
              <motion.button
                type="button"
                whileTap={enableAnimations ? { scale: 0.96 } : undefined}
                disabled={copyingPairingKey !== null || !bridgeAvailable}
                title={
                  bridgeAvailable
                    ? "Copy one-time pairing link to clipboard"
                    : "Enable the local HTTP bridge first"
                }
                onClick={() =>
                  void handleCopyPairingLink(status.https_url!, "pairing-https")
                }
                className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-[#7E97B8]/30 bg-[#7E97B8]/12 px-2.5 text-[11.5px] font-medium text-[var(--text-primary)] transition-colors hover:border-[#7E97B8]/45 hover:bg-[#7E97B8]/20 disabled:opacity-45"
              >
                {copyingPairingKey === "pairing-https" ? (
                  <PixelLoader variant="verifying" size={12} />
                ) : copiedKey === "pairing-https" ? (
                  <Check className="h-3 w-3 text-[#82be90]" />
                ) : (
                  <Link2 className="h-3 w-3 text-[#7E97B8]" />
                )}
                <span>
                  {copiedKey === "pairing-https"
                    ? "Copied link"
                    : "Copy pairing link"}
                </span>
              </motion.button>
            )}
            {isDesktop && bridgeAvailable && (
              <motion.button
                type="button"
                whileTap={enableAnimations ? { scale: 0.96 } : undefined}
                disabled={loadingQrKey !== null}
                onClick={() =>
                  void handleShowQrCode(
                    status.https_url!,
                    "Private Tailscale HTTPS",
                    "qr-https"
                  )
                }
                className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-white/[0.09] bg-[var(--bg-surface)] px-2.5 text-[11.5px] font-medium text-[var(--text-primary)] transition-colors hover:border-white/[0.16] hover:bg-[var(--bg-hover)] disabled:opacity-45"
              >
                {loadingQrKey === "qr-https" ? (
                  <PixelLoader variant="verifying" size={12} />
                ) : (
                  <QrCodeIcon className="h-3.5 w-3.5 text-[#7E97B8]" />
                )}
                <span>Show QR code</span>
              </motion.button>
            )}
            <motion.button
              type="button"
              whileTap={enableAnimations ? { scale: 0.96 } : undefined}
              onClick={() => void handleCopy(status.https_url!, "plain-https")}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2.5 text-[11.5px] text-[var(--text-secondary)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
            >
              {copiedKey === "plain-https" ? (
                <Check className="h-3 w-3 text-[#82be90]" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              <span>{copiedKey === "plain-https" ? "Copied" : "Copy"}</span>
            </motion.button>
          </div>
        </div>
      )}

      {status?.http_ip_url && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--text-muted)] px-1">
          <span className="min-w-0 truncate">
            Direct IP fallback:{" "}
            <span className="font-mono-tech text-[var(--text-secondary)]">
              {status.http_ip_url}
            </span>
          </span>
          <div className="flex shrink-0 items-center gap-2.5">
            {isDesktop && (
              <button
                type="button"
                disabled={copyingPairingKey !== null || !bridgeAvailable}
                title={
                  bridgeAvailable
                    ? "Copy one-time IP pairing link"
                    : "Enable the local HTTP bridge first"
                }
                onClick={() =>
                  void handleCopyPairingLink(status.http_ip_url!, "pairing-ip")
                }
                className="btn-press inline-flex items-center gap-1 text-[11px] font-medium text-[#7E97B8] transition-colors hover:text-[var(--text-primary)] disabled:opacity-45"
              >
                {copyingPairingKey === "pairing-ip" ? (
                  <PixelLoader variant="verifying" size={11} />
                ) : copiedKey === "pairing-ip" ? (
                  <Check className="h-3 w-3 text-[#82be90]" />
                ) : (
                  <Link2 className="h-3 w-3" />
                )}
                <span>
                  {copiedKey === "pairing-ip"
                    ? "Copied link"
                    : "Copy IP pairing link"}
                </span>
              </button>
            )}
            {isDesktop && bridgeAvailable && (
              <button
                type="button"
                disabled={loadingQrKey !== null}
                onClick={() =>
                  void handleShowQrCode(
                    status.http_ip_url!,
                    "Direct Tailscale IP fallback",
                    "qr-ip"
                  )
                }
                className="btn-press inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] disabled:opacity-45"
              >
                {loadingQrKey === "qr-ip" ? (
                  <PixelLoader variant="verifying" size={11} />
                ) : (
                  <QrCodeIcon className="h-3 w-3 text-[#7E97B8]" />
                )}
                <span>QR</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleCopy(status.http_ip_url!, "plain-ip")}
              className="btn-press text-[11px] text-[var(--text-subtle)] hover:text-[var(--text-primary)]"
            >
              {copiedKey === "plain-ip" ? "Copied" : "Copy IP"}
            </button>
          </div>
        </div>
      )}

      {isDesktop && (
        <p className="px-1 pt-0.5 text-[11px] text-[var(--text-subtle)]">
          New devices need the pairing link or QR code once to authenticate with Halcyon's local bridge; already-paired browsers can use the plain URL.
        </p>
      )}
    </div>
  ) : null;

  const qrModalOverlay =
    qrModal && typeof document !== "undefined"
      ? createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-canvas)]/75 backdrop-blur-sm p-4"
            onClick={closeQrModal}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby={qrTitleId}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[348px] rounded-2xl border border-white/[0.1] bg-[var(--bg-surface)] p-5 shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] text-[#7E97B8]">
                    <QrCodeIcon className="h-4 w-4" />
                  </div>
                  <div>
                    <h3
                      id={qrTitleId}
                      className="text-[13.5px] font-medium text-[var(--text-primary)]"
                    >
                      Scan to pair device
                    </h3>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {qrModal.label}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeQrModal}
                  aria-label="Close QR pairing dialog"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="mt-4 flex flex-col items-center">
                <div className="rounded-xl border border-white/[0.12] bg-[var(--text-primary)] p-2.5 shadow-inner">
                  <svg
                    viewBox={`0 0 ${qrModal.viewBoxSize} ${qrModal.viewBoxSize}`}
                    role="img"
                    aria-label="Halcyon remote access pairing QR code"
                    shapeRendering="crispEdges"
                    className="block h-[216px] w-[216px]"
                  >
                    <rect
                      x="0"
                      y="0"
                      width={qrModal.viewBoxSize}
                      height={qrModal.viewBoxSize}
                      fill="var(--text-primary)"
                    />
                    <path d={qrModal.pathData} fill="var(--bg-canvas)" />
                  </svg>
                </div>

                <div className="mt-3 w-full rounded-lg border border-white/[0.06] bg-[var(--bg-elevated)]/80 px-3 py-2 text-center">
                  <div className="font-mono-tech text-[11.5px] text-[var(--text-primary)] truncate">
                    {qrModal.baseUrl}
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--text-subtle)]">
                    Point your phone camera here to open and pair Halcyon automatically. Keep this code private — it embeds your local access token.
                  </p>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={copyingPairingKey !== null}
                  onClick={() =>
                    void handleCopyPairingLink(qrModal.baseUrl, "pairing-modal")
                  }
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)] disabled:opacity-45"
                >
                  {copyingPairingKey === "pairing-modal" ? (
                    <PixelLoader variant="verifying" size={12} />
                  ) : copiedKey === "pairing-modal" ? (
                    <Check className="h-3.5 w-3.5 text-[#82be90]" />
                  ) : (
                    <Link2 className="h-3.5 w-3.5 text-[#7E97B8]" />
                  )}
                  <span>
                    {copiedKey === "pairing-modal" ? "Copied link" : "Copy link"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={closeQrModal}
                  className="inline-flex h-8 items-center rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)]"
                >
                  Done
                </button>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <section className="surface-card rounded-xl border border-white/[0.07] overflow-hidden">
      <div
        className={cn(
          "relative flex items-center justify-between gap-4 border-b border-white/[0.07] px-5 py-3.5",
          showDitherTextures && "surface-dot-grid"
        )}
      >
        <div className="relative z-10">
          <h2 className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)]">
            <Globe className="h-3.5 w-3.5 text-[#7E97B8]" />
            <span>Remote access (Tailscale)</span>
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            Control Halcyon privately from your phone or tablet over Tailscale — never exposed to the public internet.
          </p>
        </div>
        <motion.button
          type="button"
          whileTap={enableAnimations ? { scale: 0.97 } : undefined}
          disabled={loading}
          onClick={() => void refresh(true)}
          className="relative z-10 inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] text-[var(--text-muted)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)] disabled:opacity-40"
        >
          {loading ? (
            <PixelLoader variant="verifying" size={12} />
          ) : (
            <RefreshCw className="h-3 w-3" />
          )}
          <span>Refresh</span>
        </motion.button>
      </div>

      <div>
        {isDesktop && (
          <div className="flex items-center justify-between gap-4 border-b border-white/[0.07] px-5 py-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13px] font-medium text-[var(--text-primary)]">
                  Local HTTP bridge
                </span>
                <span className="font-mono-tech rounded border border-white/[0.07] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-subtle)]">
                  127.0.0.1:1422
                </span>
                {status && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-subtle)]">
                    <span
                      className={cn(
                        "h-1.5 w-1.5 rounded-full",
                        status.bridge_running
                          ? "bg-[#82be90]"
                          : "bg-[var(--text-subtle)]/45"
                      )}
                    />
                    <span>{status.bridge_running ? "Listening" : "Stopped"}</span>
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                {bridgeEnabled
                  ? "Serves Halcyon locally on loopback for Tailscale remote access and browser pairing."
                  : "Stopped — no local HTTP port is open. Turning Tailscale Serve on will re-enable it automatically."}
              </div>
            </div>
            <InlineSwitch
              checked={bridgeEnabled}
              disabled={togglingBridge || toggling || !status}
              onToggle={handleToggleBridge}
            />
          </div>
        )}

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
            disabled={toggling || togglingBridge || !status?.tailscale_installed || !status?.tailscale_online}
            onToggle={handleToggleServe}
          />
        </div>

        {enableAnimations ? (
          <AnimatePresence initial={false}>
            {tailscaleUrlPanel && (
              <motion.div
                key="tailscale-url-panel"
                variants={collapseRevealVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="overflow-hidden !mt-0"
              >
                {tailscaleUrlPanel}
              </motion.div>
            )}
          </AnimatePresence>
        ) : (
          tailscaleUrlPanel
        )}
      </div>
      {qrModalOverlay}
    </section>
  );
}
