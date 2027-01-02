import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Clock,
  RotateCcw,
  Trash2,
  RefreshCw,
  SlidersHorizontal,
  FolderOpen,
  Search,
  X,
  Zap,
  ChevronDown,
  Info,
  Keyboard,
  Bell,
  Monitor,
  Radio,
  Palette,
  Sliders,
  Link2,
  Wifi,
  Wrench,
  Download,
  Upload,
  ShieldCheck,
  Lock,
} from "./icons";
import {
  useVisualPrefs,
  type AppPreferences,
  type WindowSizePreset,
} from "../lib/preferences";
import { AboutHalcyonSection } from "./AboutHalcyonSection";
import { BroomIcon } from "./BroomIcon";
import { SecretField } from "./SecretField";
import { SegmentedControl } from "./SegmentedControl";
import {
  SetupDeckCard,
  createInstallStages,
  useActivityDeck,
  type SetupDeckStage,
} from "./SetupDeckCard";
import {
  BlablalinkConnectCard,
  HoyolabConnectCard,
  SkportConnectCard,
} from "./HoyolabWidgets";
import { PixelLoader } from "./PixelLoader";
import { LazySectionFallback } from "./LazySectionFallback";
import {
  collapseRevealVariants,
  gentleEase,
  pillSpring,
  snappySpring,
} from "../lib/motion";
import {
  exportHalcyonBackup,
  exportHalcyonBackupToFile,
  getAdminModeStatus,
  importHalcyonBackup,
  isTauriEnv,
  listRoutines,
  migrateLegacyInstall,
  pickFolder,
  relaunchAsAdmin,
  setAdminMode,
  setSchedule,
  type AdminModeStatus,
  type ArknightsStatus,
  type AutostartStatus,
  type EndfieldStatus,
  type EnvironmentScan,
  type FgoStatus,
  type HoyolabStatus,
  type InstallStatus,
  type MorimensStatus,
  type NikkeStatus,
  type RoutineDocument,
  type ScheduleInfo,
  type WuwaProfile,
  type WuwaStatus,
} from "../lib/tauri";
import { GAME_LIST, cn, type GameId } from "../lib/utils";
import { silverPalaceReadiness } from "../lib/silverPalaceReadiness";
import type {
  ShortcutBinding,
  ShortcutId,
  ShortcutMap,
} from "../lib/shortcuts";
import { halcyonToast } from "../lib/halcyonToast";

const MorimensConnectCard = lazy(() =>
  import("./MorimensProfileView").then((m) => ({
    default: m.MorimensConnectCard,
  }))
);
const WuwaConnectCard = lazy(() =>
  import("./WuwaProfileView").then((m) => ({
    default: m.WuwaConnectCard,
  }))
);
const PathsAndSetupCard = lazy(() =>
  import("./PathsSetupCard").then((m) => ({ default: m.PathsAndSetupCard }))
);
const ArknightsConnectCard = lazy(() =>
  import("./IntegrationsCards").then((m) => ({
    default: m.ArknightsConnectCard,
  }))
);
const FgoConnectCard = lazy(() =>
  import("./IntegrationsCards").then((m) => ({
    default: m.FgoConnectCard,
  }))
);
const DiscordRpcPreview = lazy(() =>
  import("./IntegrationsCards").then((m) => ({ default: m.DiscordRpcPreview }))
);
const DiscordWebhookCard = lazy(() =>
  import("./IntegrationsCards").then((m) => ({ default: m.DiscordWebhookCard }))
);
const RemoteAccessCard = lazy(() =>
  import("./IntegrationsCards").then((m) => ({ default: m.RemoteAccessCard }))
);
const ShortcutsEditor = lazy(() =>
  import("./ShortcutsModal").then((m) => ({ default: m.ShortcutsEditor }))
);

const WINDOW_SIZE_OPTIONS = [
  { id: "default", label: "Default · 1180×760" },
  { id: "small", label: "Small · 940×620", badge: "Alpha" },
] as const;

const NOTIF_DELIVERY_OPTIONS = [
  { id: "tray", label: "Quiet Tray" },
  { id: "toast", label: "Pop-up Toasts" },
] as const;

const BOT_UPDATE_METHOD_OPTIONS = [
  { id: "silent", label: "Git / GitHub (Silent)" },
  { id: "launcher", label: "Bot updater" },
] as const;

const BOT_UPDATE_MIRROR_OPTIONS = [
  { id: "github", label: "GitHub" },
  { id: "ghproxy", label: "Cloudflare Proxy" },
  { id: "custom", label: "Custom" },
] as const;

const STAMINA_THRESHOLD_OPTIONS = [
  { id: "80", label: "80%" },
  { id: "85", label: "85%" },
  { id: "90", label: "90%" },
  { id: "95", label: "95%" },
  { id: "100", label: "Full" },
] as const;

const ENDGAME_ALERT_HOURS_OPTIONS = [
  { id: "12", label: "12 hours" },
  { id: "24", label: "24 hours" },
  { id: "48", label: "48 hours" },
] as const;

const SCHEDULE_MODE_OPTIONS = [
  { id: "daily", label: "Every day" },
  { id: "logon", label: "At sign-in" },
  { id: "manual", label: "Manual only" },
] as const;

const SCHEDULE_TARGET_OPTIONS = [
  { id: "sequence", label: "Games in sequence" },
  { id: "routine", label: "Specific routine" },
] as const;
/* ===========================
   SETTINGS VIEW
=========================== */

interface PerfImpactMeta {
  direction: "up" | "down";
  level: "boost" | "low" | "med" | "high";
  label: string;
}

function PerfImpactTag({ impact }: { impact: PerfImpactMeta }) {
  const tone =
    impact.level === "boost"
      ? "text-[#82be90]"
      : impact.level === "high"
      ? "text-[#d6b46a]"
      : impact.level === "med"
      ? "text-[#d6b46a]/80"
      : "text-[var(--text-subtle)]";

  return (
    <span
      title={
        impact.direction === "up"
          ? "Increases performance when enabled"
          : `Lowers performance when enabled (${impact.label})`
      }
      className={cn(
        "inline-flex items-center gap-0.5 text-[11.5px] font-medium leading-none translate-y-[0.5px]",
        tone
      )}
    >
      <span aria-hidden="true" className="-translate-y-[0.5px]">
        {impact.direction === "up" ? "↑" : "↓"}
      </span>
      <span>{impact.label}</span>
    </span>
  );
}

function SettingSwitchRow({
  title,
  desc,
  checked,
  impact,
  importantNote,
  disabled = false,
  overriddenLabel,
  onToggle,
}: {
  title: string;
  desc: string;
  checked: boolean;
  impact?: PerfImpactMeta;
  importantNote?: string;
  disabled?: boolean;
  overriddenLabel?: string;
  onToggle: () => void;
}) {
  const [noteOpen, setNoteOpen] = useState(true);

  return (
    <div
      className={cn(
        "flex items-center justify-between gap-4 px-5 py-3 transition-[background-color,opacity] duration-150",
        disabled ? "opacity-45" : "hover:bg-[var(--bg-elevated)]/35"
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13.5px] font-medium leading-snug text-[var(--text-primary)]">
            {title}
          </span>
          {importantNote && (
            <button
              type="button"
              onClick={() => setNoteOpen((o) => !o)}
              title="Why this is important (click to toggle)"
              aria-label={`Why ${title} is important`}
              aria-expanded={noteOpen}
              className={cn(
                "btn-press inline-flex items-center gap-1 text-[11.5px] font-medium leading-none translate-y-[0.5px] transition-colors duration-150",
                noteOpen
                  ? "text-[#d6b46a]"
                  : "text-[#d6b46a]/75 hover:text-[#e6c989]"
              )}
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 -translate-y-[0.5px]" />
              <span>Important</span>
            </button>
          )}
          {impact && <PerfImpactTag impact={impact} />}
          {disabled && overriddenLabel && (
            <span className="inline-flex items-center text-[11.5px] font-medium leading-none translate-y-[0.5px] text-[var(--text-subtle)]">
              · {overriddenLabel}
            </span>
          )}
        </div>
        <div className="mt-0.5 text-[12px] text-[var(--text-muted)] leading-relaxed">
          {desc}
        </div>
        {importantNote && (
          <div className="collapsible-grid" data-open={noteOpen}>
            <div>
              <div className="mt-2 rounded-lg border border-[#d6b46a]/22 bg-[#d6b46a]/8 px-3 py-2 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                {importantNote}
              </div>
            </div>
          </div>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={onToggle}
        className={cn(
          "btn-press group/sw relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150",
          disabled ? "cursor-not-allowed" : "cursor-pointer",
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
    </div>
  );
}

interface SettingsViewProps {
  prefs: AppPreferences;
  onChangePrefs: (patch: Partial<AppPreferences>) => void;
  onChangeWindowSize: (preset: WindowSizePreset) => void;
  shortcuts: ShortcutMap;
  onChangeShortcut: (id: ShortcutId, binding: ShortcutBinding) => void;
  onResetShortcuts: () => void;
  onOpenUpdates: () => void;
  halcyonUpdateAvailable?: string | null;
  enabledGames: GameId[];
  onToggleGame: (id: GameId) => void;
  scan: EnvironmentScan | null;
  schedule: ScheduleInfo | null;
  autostart: AutostartStatus | null;
  onToggleAutostart: (enabled: boolean) => Promise<void>;
  hoyolabStatus: HoyolabStatus | null;
  hoyolabSyncing: boolean;
  onConnectHoyolab: (cookie: string) => Promise<void>;
  onSelectHoyolabAccount: (game: GameId, uid: string) => Promise<void>;
  onDisconnectHoyolab: () => Promise<void>;
  onRefreshHoyolab: () => void;
  endfieldStatus: EndfieldStatus | null;
  endfieldSyncing: boolean;
  onConnectEndfield: (token: string) => Promise<void>;
  onSelectEndfieldAccount: (roleId: string) => Promise<void>;
  onDisconnectEndfield: () => Promise<void>;
  onRefreshEndfield: () => void;
  onClaimEndfieldAttendance: () => Promise<void>;
  nikkeStatus: NikkeStatus | null;
  nikkeSyncing: boolean;
  onConnectNikke: (cookie: string) => Promise<void>;
  onDisconnectNikke: () => Promise<void>;
  onRefreshNikke: () => void;
  morimensStatus: MorimensStatus | null;
  morimensSyncing: boolean;
  onConnectMorimens: (uid: string) => Promise<void>;
  onDisconnectMorimens: () => Promise<void>;
  onRefreshMorimens: () => void;
  wuwaStatus: WuwaStatus | null;
  wuwaSyncing: boolean;
  onWuwaStatusChange: (status: WuwaStatus, profile?: WuwaProfile | null) => void;
  onDisconnectWuwa: () => Promise<void>;
  onSyncWuwa: (force?: boolean) => Promise<void> | void;
  fgoStatus: FgoStatus | null;
  fgoSyncing: boolean;
  onConnectFgo: (input: {
    region: string;
    friendCode: string;
    masterName?: string;
    masterLevel?: number;
  }) => Promise<void>;
  onDisconnectFgo: () => Promise<void>;
  onRefreshFgo: (force?: boolean) => void;
  arknightsStatus: ArknightsStatus | null;
  arknightsSyncing: boolean;
  onSendArknightsCode: (email: string, server: string) => Promise<void>;
  onVerifyArknightsCode: (email: string, code: string, server: string) => Promise<void>;
  onSaveArknightsToken: (channelUid: string, token: string, server: string) => Promise<void>;
  onDisconnectArknights: () => Promise<void>;
  onRefreshArknights: () => void;
  onScheduleUpdated: (next: ScheduleInfo) => void;
  onRefreshScan: () => void;
  installStatus?: InstallStatus | null;
  onRefreshInstallStatus?: () => void;
  onOpenFolder: () => void;
  onCleanup: () => void;
  onReplayOnboarding: () => void;
  onUninstallHalcyon?: () => void;
  initialCategory?: "appearance" | "accounts" | "games_paths";
}

export function SettingsView({
  prefs,
  onChangePrefs,
  onChangeWindowSize,
  shortcuts,
  onChangeShortcut,
  onResetShortcuts,
  onOpenUpdates,
  halcyonUpdateAvailable,
  enabledGames,
  onToggleGame,
  scan,
  schedule,
  autostart,
  onToggleAutostart,
  hoyolabStatus,
  hoyolabSyncing,
  onConnectHoyolab,
  onSelectHoyolabAccount,
  onDisconnectHoyolab,
  onRefreshHoyolab,
  endfieldStatus,
  endfieldSyncing,
  onConnectEndfield,
  onSelectEndfieldAccount,
  onDisconnectEndfield,
  onRefreshEndfield,
  onClaimEndfieldAttendance,
  nikkeStatus,
  nikkeSyncing,
  onConnectNikke,
  onDisconnectNikke,
  onRefreshNikke,
  morimensStatus,
  morimensSyncing,
  onConnectMorimens,
  onDisconnectMorimens,
  onRefreshMorimens,
  wuwaStatus,
  wuwaSyncing,
  onWuwaStatusChange,
  onDisconnectWuwa,
  onSyncWuwa,
  fgoStatus,
  fgoSyncing,
  onConnectFgo,
  onDisconnectFgo,
  onRefreshFgo,
  arknightsStatus,
  arknightsSyncing,
  onSendArknightsCode,
  onVerifyArknightsCode,
  onSaveArknightsToken,
  onDisconnectArknights,
  onRefreshArknights,
  onScheduleUpdated,
  onRefreshScan,
  installStatus,
  onRefreshInstallStatus,
  onOpenFolder,
  onCleanup,
  onReplayOnboarding,
  onUninstallHalcyon,
  initialCategory = "appearance",
}: SettingsViewProps) {
  const { enableAnimations } = useVisualPrefs();
  const [migrateTarget, setMigrateTarget] = useState("C:\\Halcyon");
  const [migratingLegacy, setMigratingLegacy] = useState(false);
  const [migrateDeckStages, setMigrateDeckStages] = useState<SetupDeckStage[]>([]);
  const migrateDeck = useActivityDeck(
    "halcyon:migrate",
    migratingLegacy,
    migrateDeckStages,
    setMigrateDeckStages
  );
  const [mode, setMode] = useState<"daily" | "logon" | "manual">(
    schedule?.mode ?? "daily"
  );
  const [time, setTime] = useState(schedule?.time ?? "04:00");
  const [targetKind, setTargetKind] = useState<"sequence" | "routine">(
    schedule?.target_kind ?? "sequence"
  );
  const [routineId, setRoutineId] = useState<string>(schedule?.routine_id ?? "");
  const [routines, setRoutines] = useState<RoutineDocument[]>([]);
  const [saving, setSaving] = useState(false);
  const [savingAutostart, setSavingAutostart] = useState(false);
  const [adminModeStatus, setAdminModeStatus] = useState<AdminModeStatus | null>(null);
  const [savingAdminMode, setSavingAdminMode] = useState(false);
  const [relaunchingAdmin, setRelaunchingAdmin] = useState(false);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [encryptBackup, setEncryptBackup] = useState(false);
  const [exportPassphrase, setExportPassphrase] = useState("");
  const [exportConfirmPassphrase, setExportConfirmPassphrase] = useState("");
  const [exportPassphraseError, setExportPassphraseError] = useState<string | null>(null);
  const [pendingEncryptedImport, setPendingEncryptedImport] = useState<{
    json: string;
    fileName: string;
  } | null>(null);
  const [importPassphrase, setImportPassphrase] = useState("");
  const [importPassphraseError, setImportPassphraseError] = useState<string | null>(null);
  const [importingBackup, setImportingBackup] = useState(false);

  const clearExportPassphrases = () => {
    setExportPassphrase("");
    setExportConfirmPassphrase("");
    setExportPassphraseError(null);
  };

  const clearPendingEncryptedImport = () => {
    setPendingEncryptedImport(null);
    setImportPassphrase("");
    setImportPassphraseError(null);
  };

  const isEncryptedBackupJson = (text: string): boolean => {
    try {
      const parsed = JSON.parse(text) as { format?: unknown };
      return parsed?.format === "halcyon-encrypted-backup";
    } catch {
      return false;
    }
  };

  const extractBackupError = (err: unknown, fallback: string): string => {
    if (typeof err === "string" && err.trim().length > 0) return err;
    if (err instanceof Error && err.message.trim().length > 0) return err.message;
    return fallback;
  };

  const formatEncryptedAccountsCount = (count: number): string => {
    if (count === 0) return "0 account credential sets encrypted";
    return `${count} account credential ${count === 1 ? "set" : "sets"} encrypted`;
  };

  const exportPassphraseTooShort =
    encryptBackup && exportPassphrase.length > 0 && exportPassphrase.length < 6;
  const exportPassphraseMismatch =
    encryptBackup &&
    exportConfirmPassphrase.length > 0 &&
    exportPassphrase !== exportConfirmPassphrase;
  const exportPassphraseReady =
    !encryptBackup ||
    (exportPassphrase.length >= 6 &&
      exportPassphrase === exportConfirmPassphrase);

  const handleExportBackup = async () => {
    if (encryptBackup) {
      if (exportPassphrase.length < 6) {
        setExportPassphraseError("Passphrase must be at least 6 characters.");
        return;
      }
      if (exportPassphrase !== exportConfirmPassphrase) {
        setExportPassphraseError("Passphrases do not match.");
        return;
      }
    }
    setExportPassphraseError(null);

    const passphraseToUse = encryptBackup ? exportPassphrase : undefined;
    const now = new Date();
    const dateStr = `${now.getFullYear()}-${String(
      now.getMonth() + 1
    ).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const suggestedName = encryptBackup
      ? `halcyon-backup-encrypted-${dateStr}.json`
      : `halcyon-backup-${dateStr}.json`;

    setExportingBackup(true);
    try {
      if (isTauriEnv()) {
        const result = await exportHalcyonBackupToFile(
          suggestedName,
          passphraseToUse
        );
        if (result.path) {
          if (result.encrypted) {
            clearExportPassphrases();
            halcyonToast.success("Exported encrypted Halcyon backup", {
              category: "Workspace",
              description: `AES-256-GCM · ${formatEncryptedAccountsCount(
                result.accounts_included
              )} · ${result.path}`,
            });
          } else {
            halcyonToast.success("Exported Halcyon backup", {
              category: "Workspace",
              description: result.path,
            });
          }
        }
        return;
      }

      const text = await exportHalcyonBackup(passphraseToUse);
      const picker = (
        window as unknown as {
          showSaveFilePicker?: (opts?: {
            suggestedName?: string;
            types?: Array<{
              description?: string;
              accept: Record<string, string[]>;
            }>;
          }) => Promise<{
            createWritable: () => Promise<{
              write: (data: string) => Promise<void>;
              close: () => Promise<void>;
            }>;
            name?: string;
          }>;
        }
      ).showSaveFilePicker;

      if (typeof picker === "function") {
        try {
          const handle = await picker({
            suggestedName,
            types: [
              {
                description: "Halcyon backup JSON",
                accept: { "application/json": [".json"] },
              },
            ],
          });
          const writable = await handle.createWritable();
          await writable.write(text);
          await writable.close();
          if (encryptBackup) {
            clearExportPassphrases();
            halcyonToast.success("Exported encrypted Halcyon backup", {
              category: "Workspace",
              description: `AES-256-GCM encrypted with saved accounts · ${
                handle.name || suggestedName
              }`,
            });
          } else {
            halcyonToast.success("Exported Halcyon backup", {
              category: "Workspace",
              description: handle.name || suggestedName,
            });
          }
          return;
        } catch (pickerErr) {
          if (
            pickerErr instanceof DOMException &&
            pickerErr.name === "AbortError"
          ) {
            return;
          }
        }
      }

      const blob = new Blob([text], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = suggestedName;
      a.click();
      URL.revokeObjectURL(url);
      if (encryptBackup) {
        clearExportPassphrases();
        halcyonToast.success("Exported encrypted Halcyon backup", {
          category: "Workspace",
          description: `AES-256-GCM encrypted with saved accounts · Downloaded ${suggestedName}.`,
        });
      } else {
        halcyonToast.success("Exported Halcyon backup", {
          category: "Workspace",
          description: `Downloaded ${suggestedName}.`,
        });
      }
    } catch (err) {
      halcyonToast.error("Could not export backup", {
        category: "Workspace",
        description: extractBackupError(err, "Failed to save backup JSON."),
      });
    } finally {
      setExportingBackup(false);
    }
  };

  const handleSelectImportFile = async (file: File) => {
    setImportPassphraseError(null);
    let text = "";
    try {
      text = await file.text();
      if (isEncryptedBackupJson(text)) {
        setPendingEncryptedImport({ json: text, fileName: file.name });
        setImportPassphrase("");
        setImportPassphraseError(null);
        return;
      }
      setImportingBackup(true);
      const result = await importHalcyonBackup(text);
      clearPendingEncryptedImport();
      halcyonToast.success("Backup restored", {
        category: "Workspace",
        description: `${result.summary} Reloading Halcyon…`,
      });
      window.setTimeout(() => window.location.reload(), 650);
    } catch (err) {
      const msg = extractBackupError(
        err,
        "The selected file is not a valid Halcyon backup JSON."
      );
      if (msg.startsWith("PASSPHRASE_REQUIRED:") && text) {
        setPendingEncryptedImport({ json: text, fileName: file.name });
        setImportPassphrase("");
        setImportPassphraseError(null);
        return;
      }
      halcyonToast.error("Could not import backup", {
        category: "Workspace",
        description: msg,
      });
    } finally {
      setImportingBackup(false);
    }
  };

  const handleDecryptAndImport = async () => {
    if (!pendingEncryptedImport) return;
    if (!importPassphrase) {
      setImportPassphraseError("Enter the backup passphrase to continue.");
      return;
    }
    setImportingBackup(true);
    setImportPassphraseError(null);
    try {
      const result = await importHalcyonBackup(
        pendingEncryptedImport.json,
        importPassphrase
      );
      clearPendingEncryptedImport();
      halcyonToast.success("Encrypted backup restored", {
        category: "Workspace",
        description: `${result.summary} Reloading Halcyon…`,
      });
      window.setTimeout(() => window.location.reload(), 650);
    } catch (err) {
      const rawMsg = extractBackupError(
        err,
        "Wrong passphrase or corrupted encrypted backup."
      );
      setImportPassphraseError(rawMsg.replace(/^PASSPHRASE_REQUIRED:\s*/, ""));
    } finally {
      setImportingBackup(false);
    }
  };

  useEffect(() => {
    let active = true;
    getAdminModeStatus()
      .then((st) => {
        if (active) setAdminModeStatus(st);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Migrate legacy MB/s-entered speed-limit presets (25/50/100) to true Mbps (200/400/800)
  // so Rust's RateLimiter::set_limit_mbps (mbps * 1_000_000 / 8) matches the UI labels.
  useEffect(() => {
    const legacy = prefs.gameUpdaterSpeedLimitMbps;
    if (legacy === 25 || legacy === 50 || legacy === 100) {
      onChangePrefs({ gameUpdaterSpeedLimitMbps: legacy * 8 });
    }
  }, [prefs.gameUpdaterSpeedLimitMbps, onChangePrefs]);
  const [searchQuery, setSearchQuery] = useState("");
  const [effectsSubmenuOpen, setEffectsSubmenuOpen] = useState(true);
  type SettingsCategoryId =
    | "appearance"
    | "behavior"
    | "shortcuts"
    | "accounts"
    | "discord"
    | "remote"
    | "games_paths"
    | "maintenance"
    | "about";
  const categoryOrder: readonly SettingsCategoryId[] = [
    "appearance",
    "behavior",
    "shortcuts",
    "accounts",
    "discord",
    "remote",
    "games_paths",
    "maintenance",
    "about",
  ];
  const [activeCategory, setActiveCategory] =
    useState<SettingsCategoryId>(initialCategory);
  const prevCategoryRef = useRef<SettingsCategoryId>(initialCategory);
  useEffect(() => {
    setActiveCategory(initialCategory);
    prevCategoryRef.current = initialCategory;
  }, [initialCategory]);
  const paneDirectionRef = useRef<"down" | "up" | "fade">("fade");
  const paneScrollRef = useRef<HTMLDivElement | null>(null);
  const navListRef = useRef<HTMLDivElement | null>(null);
  const navItemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const hasMeasuredRailPillRef = useRef(false);
  const [railPill, setRailPill] = useState<{
    top: number;
    height: number;
    visible: boolean;
    animate: boolean;
  }>({ top: 0, height: 0, visible: false, animate: false });

  const selectCategory = (next: SettingsCategoryId) => {
    if (searchQuery) {
      paneDirectionRef.current = "fade";
      setSearchQuery("");
    } else if (next !== activeCategory) {
      const prevIdx = categoryOrder.indexOf(prevCategoryRef.current);
      const nextIdx = categoryOrder.indexOf(next);
      paneDirectionRef.current =
        prevIdx >= 0 && nextIdx >= 0 && prevIdx !== nextIdx
          ? nextIdx > prevIdx
            ? "down"
            : "up"
          : "fade";
    }
    prevCategoryRef.current = next;
    setActiveCategory(next);
  };

  useEffect(() => {
    if (paneScrollRef.current) {
      paneScrollRef.current.scrollTop = 0;
    }
  }, [activeCategory]);

  useEffect(() => {
    let active = true;
    listRoutines()
      .then((list) => {
        if (!active) return;
        setRoutines(list);
        setRoutineId((prev) => prev || list[0]?.id || "");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (schedule) {
      setMode(schedule.mode);
      if (schedule.time) setTime(schedule.time);
      setTargetKind(schedule.target_kind ?? "sequence");
      if (schedule.routine_id) setRoutineId(schedule.routine_id);
    }
  }, [schedule]);

  const selectedRoutine = routines.find((r) => r.id === routineId) ?? null;
  const routineMissing = mode !== "manual" && targetKind === "routine" && !routineId;

  const handleSaveSchedule = async () => {
    setSaving(true);
    try {
      const updated = await setSchedule(
        mode,
        time,
        targetKind,
        targetKind === "routine" ? routineId || null : null
      );
      onScheduleUpdated(updated);
      const targetDesc =
        targetKind === "routine"
          ? `routine "${selectedRoutine?.name ?? routineId}"`
          : "configured games in sequence";
      halcyonToast.success("Schedule updated", {
        category: "Schedule",
        description:
          mode === "manual"
            ? "Switched to manual runs — automatic daily trigger cleared."
            : mode === "logon"
            ? `Will run ${targetDesc} automatically when you sign in to Windows.`
            : `Scheduled to run ${targetDesc} every day at ${time}.`,
      });
    } catch (err) {
      halcyonToast.error("Could not update schedule", {
        category: "Schedule",
        description:
          typeof err === "string"
            ? err
            : "Try running Halcyon as Administrator to update automatic schedules.",
      });
    } finally {
      setSaving(false);
    }
  };

  const q = searchQuery.trim().toLowerCase();
  const matches = (...fields: string[]) => {
    if (!q) return true;
    return fields.join(" ").toLowerCase().includes(q);
  };

  const visualEffectItems: Array<{
    key:
      | "shimmerAsciiArt"
      | "showBrailleArt"
      | "showDitherTextures"
      | "showMatrixProgressBars"
      | "enableBackdropBlur"
      | "enableAnimations"
      | "highDpiCanvas";
    title: string;
    desc: string;
    keywords: string;
    impact: PerfImpactMeta;
    value: boolean;
  }> = [
    {
      key: "shimmerAsciiArt",
      title: "Shimmering ASCII art",
      desc: "Animates twinkling Braille dots and cursor glow on game cards and hero banners. Off by default to keep idle CPU usage at zero.",
      keywords: "shimmer sparkle ascii braille art animation fps cpu",
      impact: { direction: "down", level: "high", label: "High CPU" },
      value: prefs.shimmerAsciiArt,
    },
    {
      key: "showBrailleArt",
      title: "Braille ASCII artwork",
      desc: "Renders stippled Unicode Braille art on game cards, banners, and onboarding tiles. Turning off shows clean lightweight surfaces.",
      keywords: "braille ascii art artwork banner card canvas ram cpu",
      impact: { direction: "down", level: "med", label: "Med CPU/RAM" },
      value: prefs.showBrailleArt,
    },
    {
      key: "showDitherTextures",
      title: "Dithered chrome textures",
      desc: "Draws generative halftone pixel clouds in the titlebar, sidebar footer, and active game pills.",
      keywords: "dither texture halftone titlebar sidebar chrome canvas",
      impact: { direction: "down", level: "low", label: "Low CPU" },
      value: prefs.showDitherTextures,
    },
    {
      key: "showMatrixProgressBars",
      title: "Dithered liquid & matrix bars",
      desc: "Animates stamina gauges with dithered liquid waves and setup cards with aurora pixel matrices. Turn off for simple solid bars.",
      keywords: "dot matrix led grid liquid dither progress bar stamina resin power sanity simple bar performance",
      impact: { direction: "down", level: "low", label: "Low GPU" },
      value: prefs.showMatrixProgressBars,
    },
    {
      key: "enableBackdropBlur",
      title: "Glassmorphism & backdrop blur",
      desc: "Applies frosted-glass backdrop blur to modals, lightbox controls, and floating card buttons.",
      keywords: "blur glassmorphism backdrop filter gpu transparency",
      impact: { direction: "down", level: "med", label: "Med GPU" },
      value: prefs.enableBackdropBlur,
    },
    {
      key: "enableAnimations",
      title: "UI animations & transitions",
      desc: "Enables page entrance transitions, hover lifts, loading shimmers, orbiting glows, and spinner animations.",
      keywords: "animation motion transition hover lift reduce motion gpu",
      impact: { direction: "down", level: "low", label: "Low GPU" },
      value: prefs.enableAnimations,
    },
    {
      key: "highDpiCanvas",
      title: "HiDPI (2×) canvas rendering",
      desc: "Renders artwork canvases at up to 2× pixel density on sharp displays. Turning off uses 1× scaling for faster redraws.",
      keywords: "hidpi retina dpr resolution 2x canvas gpu memory",
      impact: { direction: "down", level: "med", label: "Med GPU/RAM" },
      value: prefs.highDpiCanvas,
    },
  ];

  const behaviorItems: Array<{
    key:
      | "minimizeToTrayOnClose"
      | "minimizeToTrayDuringRun"
      | "hideBotWindows"
      | "lowerResourceUsageDuringRun"
      | "autoClaimDailyCheckins"
      | "checkUpdatesOnLaunch"
      | "autoTranslateNotes"
      | "notifyOnFinish";
    title: string;
    desc: string;
    keywords: string;
    value: boolean;
  }> = [
    {
      key: "minimizeToTrayOnClose",
      title: "Minimize to system tray when closed",
      desc: "Hides Halcyon to the system tray instead of exiting when you click Close.",
      keywords: "minimize close tray exit quit window background",
      value: prefs.minimizeToTrayOnClose,
    },
    {
      key: "minimizeToTrayDuringRun",
      title: "Minimize Halcyon to tray during automation",
      desc: "Automatically hides Halcyon to the system tray while a daily run or routine is active, and brings it back when finished.",
      keywords: "minimize tray automation run routine hide restore background focus",
      value: prefs.minimizeToTrayDuringRun,
    },
    {
      key: "hideBotWindows",
      title: "Hide bot windows during automation",
      desc: "Completely hides community bot GUIs and console windows while dailies or routines run so only the game stays visible.",
      keywords: "hide bot windows gui console headless silent bettergi march7th onedragon maa maafgo nkas",
      value: prefs.hideBotWindows,
    },
    {
      key: "lowerResourceUsageDuringRun",
      title: "Lower Halcyon resource usage while a game is running",
      desc: "Automatically lowers process priority and pauses UI animations/blur whenever a bot or routine is active so games run smoothly.",
      keywords: "lower resource usage cpu ram priority background game launched",
      value: prefs.lowerResourceUsageDuringRun,
    },
    {
      key: "autoClaimDailyCheckins",
      title: "Auto-claim daily web check-ins",
      desc: "Quietly claims unclaimed HoYoLAB (Genshin, Star Rail, ZZZ) and SKPort (Endfield) daily web attendance rewards once per day.",
      keywords: "auto claim daily web check-in attendance hoyolab skport rewards",
      value: prefs.autoClaimDailyCheckins,
    },
    {
      key: "checkUpdatesOnLaunch",
      title: "Check for updates on launch",
      desc: "Quietly checks GitHub Releases in the background on startup and highlights the Updates icon when a new Halcyon or bot release is ready.",
      keywords: "updates launch startup github check network background halcyon bot",
      value: prefs.checkUpdatesOnLaunch,
    },
    {
      key: "autoTranslateNotes",
      title: "Auto-translate Chinese patch notes",
      desc: "Show English translations by default on the Updates page (you can still toggle original notes per bot).",
      keywords: "translate chinese english patch notes release updates",
      value: prefs.autoTranslateNotes,
    },
    {
      key: "notifyOnFinish",
      title: "Record run completion notifications",
      desc: "Logs run completion and warning notices into the Notification Tray (and optional toasts).",
      keywords: "toast notifications alerts finish complete bell tray",
      value: prefs.notifyOnFinish,
    },
  ];

  const showWindowSizeRow = matches(
    "appearance window size preset default small 1180 760 940 620 lock collapse"
  );

  const interfacePrivacyItems: Array<{
    key:
      | "maskUidsByDefault"
      | "enableRollingNumbers"
      | "showSidebarHoverCards"
      | "showSidebarMotifArt";
    title: string;
    desc: string;
    keywords: string;
    checked: boolean;
    rawValue: boolean;
    disabled?: boolean;
    overriddenLabel?: string;
  }> = [
    {
      key: "maskUidsByDefault",
      title: "Mask UIDs by default (Stream-safe)",
      desc: "Hide in-game UIDs as •••• 1234 until hovered or clicked to reveal.",
      keywords:
        "appearance interface privacy mask uid stream safe hide friend code account",
      checked: prefs.maskUidsByDefault,
      rawValue: prefs.maskUidsByDefault,
    },
    {
      key: "enableRollingNumbers",
      title: "Rolling number animations",
      desc: "Smoothly roll stamina counts, countdowns, and dashboard numbers as values change.",
      keywords:
        "appearance interface rolling number animations counter ticker stamina countdown",
      checked:
        prefs.lowPerformanceMode || !prefs.enableAnimations
          ? false
          : prefs.enableRollingNumbers,
      rawValue: prefs.enableRollingNumbers,
      disabled: prefs.lowPerformanceMode || !prefs.enableAnimations,
      overriddenLabel: prefs.lowPerformanceMode
        ? "Auto off · Low perf"
        : "Animations off",
    },
    {
      key: "showSidebarHoverCards",
      title: "Sidebar game hover cards",
      desc: "Show live stamina and status previews when hovering games in the sidebar.",
      keywords:
        "appearance interface sidebar game hover card preview popup tooltip",
      checked: prefs.showSidebarHoverCards,
      rawValue: prefs.showSidebarHoverCards,
    },
    {
      key: "showSidebarMotifArt",
      title: "Active sidebar texture",
      desc: "Display subtle per-game geometric dither artwork behind the selected game in the sidebar.",
      keywords:
        "appearance interface active sidebar texture motif art geometric dither pill",
      checked:
        prefs.lowPerformanceMode || !prefs.showDitherTextures
          ? false
          : prefs.showSidebarMotifArt,
      rawValue: prefs.showSidebarMotifArt,
      disabled: prefs.lowPerformanceMode || !prefs.showDitherTextures,
      overriddenLabel: prefs.lowPerformanceMode
        ? "Auto off · Low perf"
        : "Dither off",
    },
  ];
  const matchedInterfacePrivacyItems = interfacePrivacyItems.filter((item) =>
    matches("appearance interface privacy", item.title, item.desc, item.keywords)
  );
  const showInterfacePrivacySection = matchedInterfacePrivacyItems.length > 0;

  const showShortcutsSection = matches(
    "keyboard shortcuts hotkeys keybindings edit reset ctrl"
  );
  const showStaminaAlerts = matches(
    "discord alerts automated stamina sanity overcap resin trailblaze battery waveplates ap fgo threshold notify"
  );
  const showEndgameAlerts = matches(
    "discord alerts automated endgame reset reminders abyss moc pure fiction apocalyptic shadow shiyu deadly assault annihilation alert window"
  );
  const showAutomatedAlertsSection = showStaminaAlerts || showEndgameAlerts;
  const showDiscordRpcSection = matches(
    "discord rich presence rpc status game idle activity profile"
  );

  const showLowPerfMaster = matches(
    "appearance performance low performance mode fast boost potato optimize fps lag cpu gpu increases performance"
  );
  const matchedVisualEffects = visualEffectItems.filter((item) =>
    matches(
      "appearance performance visual effects optimizations lowers performance",
      item.title,
      item.desc,
      item.keywords
    )
  );
  const showVisualEffectsSection =
    showLowPerfMaster || matchedVisualEffects.length > 0;
  const showAppearanceSection =
    showWindowSizeRow ||
    showInterfacePrivacySection ||
    showVisualEffectsSection;
  const effectiveSubmenuOpen = q
    ? matchedVisualEffects.length > 0
    : effectsSubmenuOpen;

  const matchedBehaviorItems = behaviorItems.filter((item) =>
    matches("behavior preferences", item.title, item.desc, item.keywords)
  );
  const showAutostartRow = matches(
    "behavior autostart startup windows sign-in logon webhook alerts scheduled tasks dailies routines launch halcyon"
  );
  const showAdminModeRow = matches(
    "behavior system administrator admin elevated elevation uac runasadmin permissions anti-cheat bots relaunch"
  );
  const showNotifDeliveryRow = matches(
    "behavior notification delivery quiet tray bell toast popup disturb"
  );
  const showUpdateSourceRow = matches(
    "behavior bot update source download method git github silent launcher updater cdn mirror cloudflare ghproxy"
  );
  const showGameUpdaterRow = matches(
    "behavior game updater auto-update pre-daily patch download threads concurrency speed limit mbps sophon kuro gryphline verify repair"
  );
  const showHoyolabSection = matches(
    "hoyolab real-time notes resin trailblaze power battery commissions cookie account sync"
  );
  const showSkportSection = matches(
    "skport gryphline endfield arknights real-time notes sanity check-in attendance token account sync"
  );
  const showBlablalinkSection = matches(
    "blablalink shiftypad nikke level infinite outpost synchro campaign cookie account sync"
  );
  const showMorimensSection = matches(
    "morimens eremora uid keeper awakener d-zone phantasmal dive profile account sync"
  );
  const showWuwaSection = matches(
    "wuthering waves wuwa kuro pass rover waveplates crystal solvent pioneer podcast convene solaris profile account sync"
  );
  const showFgoSection = matches(
    "fgo fate grand order chaldea rayshift atlas academy servant support friend code master ap profile account sync"
  );
  const showArknightsSection = matches(
    "arknights yostar passport sanity doctor recruitment orundum lmd drones email code token sync"
  );
  const showWebhookSection = matches(
    "discord webhook notifications alerts embed screenshot failure routine ping channel quiet hours silent cooldown digest compact preview mute"
  );
  const showRemoteAccessSection = matches(
    "remote access tailscale phone mobile safari web bridge https url"
  );
  const showScheduleSection = matches(
    "behavior daily schedule windows task scheduler halcyon time logon manual automation routine sequence"
  );
  const showBehaviorSection =
    matchedBehaviorItems.length > 0 ||
    showAutostartRow ||
    showAdminModeRow ||
    showScheduleSection ||
    showNotifDeliveryRow ||
    showUpdateSourceRow ||
    showGameUpdaterRow;

  const matchedGames = GAME_LIST.filter((g) =>
    matches("games sidebar overview", g.name, g.shortName, g.botName)
  );
  const showGamesSection = matchedGames.length > 0;

  const showAccountsPrivacyBanner = matches(
    "privacy local token cookie password security data server"
  );
  const showFolderRow = matches(
    "maintenance automation folder c:\\automation open explorer"
  );
  const showCleanupRow = matches(
    "maintenance process cleanup terminate kill leftover bot"
  );
  const showOnboardingRow = matches(
    "maintenance setup wizard replay onboarding welcome"
  );
  const showBackupRow = matches(
    "maintenance backup export import restore json routines settings migrate encrypt passphrase accounts aes"
  );
  const showMigrateRow = matches(
    "maintenance migrate legacy automation c:\\automation c:\\halcyon folder move upgrade"
  );
  const showUninstallRow = matches(
    "maintenance uninstall remove delete halcyon app clean wipe"
  );
  const showMaintenanceSection =
    showFolderRow ||
    showCleanupRow ||
    showOnboardingRow ||
    showBackupRow ||
    showMigrateRow ||
    showUninstallRow;

  const showPathsSection = matches(
    "paths setup prerequisites winget powershell 7-zip git python install bot executable auto-detect folder"
  );
  const showAboutSection = matches(
    "about halcyon version v0.7.12 connected bots bettergi march7th onedragon maaend maa nikkeautoscript updates"
  );

  const isSearching = q.length > 0;
  const visible = (cat: SettingsCategoryId, matched: boolean) =>
    isSearching ? matched : activeCategory === cat;

  const hasAnyMatch =
    !isSearching ||
    showAppearanceSection ||
    showBehaviorSection ||
    showShortcutsSection ||
    showHoyolabSection ||
    showSkportSection ||
    showBlablalinkSection ||
    showMorimensSection ||
    showWuwaSection ||
    showFgoSection ||
    showArknightsSection ||
    showAccountsPrivacyBanner ||
    showAutomatedAlertsSection ||
    showWebhookSection ||
    showDiscordRpcSection ||
    showRemoteAccessSection ||
    showGamesSection ||
    showPathsSection ||
    showScheduleSection ||
    showMaintenanceSection ||
    showAboutSection;

  const enabledEffectsCount = visualEffectItems.filter((i) => i.value).length;

  const categoryMeta: Record<
    SettingsCategoryId,
    { title: string; subtitle: string }
  > = {
    appearance: {
      title: "Appearance",
      subtitle:
        "Window sizing, interface privacy, visual effects, and animations.",
    },
    behavior: {
      title: "Behavior",
      subtitle:
        "Autostart, elevation, daily schedule, tray behavior, notifications, and updates.",
    },
    shortcuts: {
      title: "Keyboard shortcuts",
      subtitle: "Global hotkeys for quick navigation, routines, and actions.",
    },
    accounts: {
      title: "Game accounts",
      subtitle:
        "Connect HoYoLAB, SKPort, BlaBlaLink, Yostar Passport, Eremora, Kuro Pass, and FGO for live stamina and profiles.",
    },
    discord: {
      title: "Discord & alerts",
      subtitle:
        "Proactive alerts, Discord webhooks, and local Rich Presence status.",
    },
    remote: {
      title: "Remote access",
      subtitle: "Access Halcyon from your phone or tablet over Tailscale HTTPS.",
    },
    games_paths: {
      title: "Games & paths",
      subtitle:
        "Toggle active games, install prerequisites or bots, and configure executable paths.",
    },
    maintenance: {
      title: "Maintenance",
      subtitle: "Open the automation workspace, clean up stalled processes, or replay setup.",
    },
    about: {
      title: "About Halcyon",
      subtitle: "Version details, connected bot engines, and quick tools.",
    },
  };

  const navGroups: Array<{
    group: string;
    items: Array<{
      id: SettingsCategoryId;
      label: string;
      icon: typeof Palette;
      badge?: string;
    }>;
  }> = [
    {
      group: "General",
      items: [
        { id: "appearance", label: "Appearance", icon: Palette },
        { id: "behavior", label: "Behavior", icon: Sliders },
        { id: "shortcuts", label: "Shortcuts", icon: Keyboard },
      ],
    },
    {
      group: "Integrations",
      items: [
        { id: "accounts", label: "Game accounts", icon: Link2 },
        { id: "discord", label: "Discord & alerts", icon: Radio },
        { id: "remote", label: "Remote access", icon: Wifi },
      ],
    },
    {
      group: "Automation",
      items: [
        { id: "games_paths", label: "Games & paths", icon: FolderOpen },
        { id: "maintenance", label: "Maintenance", icon: Wrench },
      ],
    },
    {
      group: "System",
      items: [{ id: "about", label: "About", icon: Info }],
    },
  ];

  const activeMeta = categoryMeta[activeCategory];

  useLayoutEffect(() => {
    const updateRailPill = () => {
      const listEl = navListRef.current;
      const btn = navItemRefs.current[activeCategory];
      if (!listEl || !btn || isSearching) {
        setRailPill((prev) =>
          prev.visible ? { ...prev, visible: false, animate: true } : prev
        );
        return;
      }
      const listRect = listEl.getBoundingClientRect();
      const btnRect = btn.getBoundingClientRect();
      const nextTop = btnRect.top - listRect.top;
      const nextHeight = btnRect.height;
      const shouldAnimate = hasMeasuredRailPillRef.current;
      hasMeasuredRailPillRef.current = true;
      setRailPill((prev) =>
        prev.top === nextTop &&
        prev.height === nextHeight &&
        prev.visible &&
        prev.animate === shouldAnimate
          ? prev
          : {
              top: nextTop,
              height: nextHeight,
              visible: true,
              animate: shouldAnimate,
            }
      );
    };

    updateRailPill();
    const listEl = navListRef.current;
    if (!listEl || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(updateRailPill);
    ro.observe(listEl);
    return () => ro.disconnect();
  }, [activeCategory, isSearching]);

  return (
    <div className="flex flex-1 min-h-0 overflow-hidden">
      {/* Left Settings Category Rail (Discord / T3 Code style) */}
      <aside className="flex w-[228px] shrink-0 flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/55">
        <div className="px-3.5 pt-4 pb-3 space-y-2.5 border-b border-[var(--border-subtle)]">
          <div className="px-1 text-[13px] font-medium text-[var(--text-primary)]">
            Settings
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-subtle)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search settings..."
              className="h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] pl-8 pr-7 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none transition-colors duration-150 focus:border-[var(--border-strong)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear settings search"
                className="btn-press animate-tab-enter-fade absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-5 w-5 items-center justify-center rounded text-[var(--text-subtle)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-3">
          <div ref={navListRef} className="relative space-y-4">
            {/* Gliding active category highlight pill */}
            {railPill.height > 0 && (
              <motion.span
                aria-hidden="true"
                initial={false}
                animate={{
                  y: railPill.top,
                  height: railPill.height,
                  opacity: railPill.visible ? 1 : 0,
                }}
                transition={
                  railPill.animate && enableAnimations ? pillSpring : { duration: 0 }
                }
                className="pointer-events-none absolute inset-x-0 top-0 z-0 rounded-lg bg-[var(--bg-hover)] shadow-[inset_0_1px_0_var(--surface-highlight)]"
              />
            )}

            {navGroups.map((g) => (
              <div key={g.group} className="relative z-10">
                <div className="px-2.5 pb-1 text-[11px] font-medium text-[var(--text-subtle)]">
                  {g.group}
                </div>
                <div className="space-y-0.5">
                  {g.items.map((item) => {
                    const Icon = item.icon;
                    const selected = !isSearching && activeCategory === item.id;
                    return (
                      <button
                        key={item.id}
                        ref={(el) => {
                          navItemRefs.current[item.id] = el;
                        }}
                        type="button"
                        onClick={() => selectCategory(item.id)}
                        className={cn(
                          "btn-press relative flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors duration-150",
                          selected
                            ? "font-medium text-[var(--text-primary)]"
                            : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/70 hover:text-[var(--text-primary)]"
                        )}
                      >
                        <Icon
                          className={cn(
                            "h-3.5 w-3.5 shrink-0 transition-colors duration-150",
                            selected
                              ? "text-[var(--text-primary)]"
                              : "text-[var(--text-muted)]"
                          )}
                        />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </nav>

        <div className="border-t border-[var(--border-subtle)] px-3.5 py-2.5 flex items-center justify-between gap-2">
          <span className="font-mono-tech text-[10.5px] text-[var(--text-subtle)]">
            Halcyon v0.7.12
          </span>
        </div>
      </aside>

      {/* Right Focused Category Pane */}
      <div
        ref={paneScrollRef}
        className="flex-1 min-w-0 overflow-y-auto px-7 py-6"
      >
        <motion.div
          key={isSearching ? "search" : activeCategory}
          initial={
            enableAnimations
              ? {
                  opacity: 0,
                  y:
                    isSearching || paneDirectionRef.current === "fade"
                      ? 0
                      : paneDirectionRef.current === "down"
                      ? 6
                      : -6,
                }
              : false
          }
          animate={{ opacity: 1, y: 0 }}
          transition={
            enableAnimations
              ? { duration: 0.13, ease: gentleEase }
              : { duration: 0 }
          }
          className={cn(
            "mx-auto pb-10 space-y-5",
            !isSearching && activeCategory === "discord"
              ? "max-w-[920px]"
              : "max-w-[860px]"
          )}
        >
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--border-hairline)] pb-4">
            <div>
              <h1 className="text-[20px] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
                {isSearching ? "Search results" : activeMeta.title}
              </h1>
              <p className="mt-1 text-[12.5px] text-[var(--text-muted)]">
                {isSearching
                  ? `Showing matching settings for "${searchQuery.trim()}"`
                  : activeMeta.subtitle}
              </p>
            </div>
            {isSearching && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="btn-press inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3 w-3" />
                <span>Clear search</span>
              </button>
            )}
          </div>

          {!hasAnyMatch && (
            <div className="surface-card animate-tab-enter-fade rounded-xl px-5 py-10 text-center">
              <p className="text-[13px] text-[var(--text-muted)]">
                No settings match{" "}
                <span className="text-[var(--text-primary)]">
                  &ldquo;{searchQuery}&rdquo;
                </span>
                .
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="btn-press mt-3 inline-flex h-8 items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                Clear search
              </button>
            </div>
          )}

          {/* Appearance */}
          {visible("appearance", showAppearanceSection) && (
            <div className="space-y-4">
              {(!isSearching || showWindowSizeRow) && (
                <section className="surface-card rounded-xl overflow-hidden divide-y divide-[var(--border-subtle)]">
                  <div className="px-5 py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-[13.5px] font-medium leading-snug text-[var(--text-primary)]">
                          <Monitor className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                          <span>Window size</span>
                        </div>
                        <div className="mt-0.5 text-[12px] leading-relaxed text-[var(--text-muted)]">
                          Fixed launcher frame without accidental resize or maximize.
                        </div>
                      </div>
                      <SegmentedControl
                        size="sm"
                        variant="primary"
                        value={prefs.windowSize}
                        onChange={onChangeWindowSize}
                        options={WINDOW_SIZE_OPTIONS}
                      />
                    </div>
                    <p className="mt-2 text-[11.5px] text-[var(--text-subtle)]">
                      Small screen mode is in alpha and may feel tighter on dense views like Routines.
                    </p>
                  </div>
                </section>
              )}

              {(!isSearching || showInterfacePrivacySection) && (
                <section className="surface-card rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-[var(--border-hairline)]">
                    <h2 className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)]">
                      <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                      <span>Interface &amp; privacy</span>
                    </h2>
                    <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                      Stream-safe privacy defaults, rolling counters, and sidebar details.
                    </p>
                  </div>
                  <div className="divide-y divide-[var(--border-subtle)]">
                    {(isSearching
                      ? matchedInterfacePrivacyItems
                      : interfacePrivacyItems
                    ).map((item) => (
                      <SettingSwitchRow
                        key={item.key}
                        title={item.title}
                        desc={item.desc}
                        checked={item.checked}
                        disabled={item.disabled}
                        overriddenLabel={item.overriddenLabel}
                        onToggle={() =>
                          onChangePrefs({ [item.key]: !item.rawValue })
                        }
                      />
                    ))}
                  </div>
                </section>
              )}

              {(!isSearching || showVisualEffectsSection) && (
                <section className="surface-card rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
                    <div>
                      <h2 className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)]">
                        <Zap className="h-3.5 w-3.5 shrink-0 text-[#82be90]" />
                        <span>Visual effects &amp; performance</span>
                      </h2>
                      <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                        Tune animations, artwork canvases, dithered bars, and GPU effects.
                      </p>
                    </div>
                  </div>

                  {(!isSearching || showLowPerfMaster) && (
                    <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/45">
                      <SettingSwitchRow
                        title="Low performance mode"
                        desc="Automatically disables all heavy visual effects, ASCII artwork, blur, animations, and HiDPI rendering for the fastest possible performance."
                        checked={prefs.lowPerformanceMode}
                        impact={{
                          direction: "up",
                          level: "boost",
                          label: "Boosts performance",
                        }}
                        onToggle={() =>
                          onChangePrefs({
                            lowPerformanceMode: !prefs.lowPerformanceMode,
                          })
                        }
                      />
                    </div>
                  )}

                  {(isSearching ? matchedVisualEffects : visualEffectItems).length > 0 && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setEffectsSubmenuOpen((o) => !o)}
                        className="row-interactive flex w-full items-center justify-between gap-3 px-5 py-3 text-left"
                      >
                        <div className="flex items-center gap-2">
                          <ChevronDown
                            className={cn(
                              "h-3.5 w-3.5 text-[var(--text-subtle)] transition-transform duration-150",
                              effectiveSubmenuOpen ? "" : "-rotate-90"
                            )}
                          />
                          <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                            Visual effects &amp; optimizations
                          </span>
                        </div>
                        <span
                          className={cn(
                            "tabular-nums-ui text-[11.5px] font-medium",
                            prefs.lowPerformanceMode
                              ? "text-[#82be90]"
                              : "text-[var(--text-subtle)]"
                          )}
                        >
                          {prefs.lowPerformanceMode
                            ? "All off · Low perf"
                            : `${enabledEffectsCount}/${visualEffectItems.length} enabled`}
                        </span>
                      </button>

                      <div className="collapsible-grid" data-open={effectiveSubmenuOpen}>
                        <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/25">
                          <div
                            className="collapsible-grid"
                            data-open={prefs.lowPerformanceMode}
                          >
                            <div>
                              <div className="border-b border-[var(--border-subtle)] px-5 py-2.5 text-[11.5px] text-[var(--text-muted)] bg-[var(--bg-elevated)]/45">
                                These options are automatically switched off while{" "}
                                <span className="font-medium text-[var(--text-primary)]">
                                  Low performance mode
                                </span>{" "}
                                is enabled. Turn it off above to customize them individually.
                              </div>
                            </div>
                          </div>
                          <div className="divide-y divide-[var(--border-subtle)]">
                            {(isSearching ? matchedVisualEffects : visualEffectItems).map(
                              (item) => (
                                <SettingSwitchRow
                                  key={item.key}
                                  title={item.title}
                                  desc={item.desc}
                                  checked={prefs.lowPerformanceMode ? false : item.value}
                                  impact={item.impact}
                                  disabled={prefs.lowPerformanceMode}
                                  overriddenLabel="Auto off"
                                  onToggle={() =>
                                    onChangePrefs({ [item.key]: !item.value })
                                  }
                                />
                              )
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </section>
              )}
            </div>
          )}

          {/* Behavior */}
          {visible("behavior", showBehaviorSection) && (
            <div className="space-y-4">
              {(!isSearching || showAutostartRow || showAdminModeRow) && (
                <section className="surface-card rounded-xl overflow-hidden divide-y divide-[var(--border-subtle)]">
                  {(!isSearching || showAutostartRow) && (
                    <SettingSwitchRow
                      title="Start Halcyon with Windows"
                      desc="Launches Halcyon automatically when you sign in to Windows."
                      importantNote="Keep this enabled so Halcyon stays ready in the background to send Discord webhook updates (stamina alerts, endgame resets, daily digests), claim daily web check-ins, and run your scheduled tasks and routines automatically."
                      checked={autostart?.enabled ?? false}
                      disabled={savingAutostart}
                      onToggle={async () => {
                        setSavingAutostart(true);
                        try {
                          await onToggleAutostart(!(autostart?.enabled ?? false));
                        } finally {
                          setSavingAutostart(false);
                        }
                      }}
                    />
                  )}
                  {(!isSearching || showAdminModeRow) && (
                    <div className="px-5 py-3.5 transition-colors duration-150 hover:bg-[var(--bg-elevated)]/35">
                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[13.5px] font-medium leading-snug text-[var(--text-primary)]">
                              Run Halcyon as Administrator
                            </span>
                            {adminModeStatus && (
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1 text-[11.5px] font-medium leading-none translate-y-[0.5px]",
                                  adminModeStatus.is_elevated
                                    ? "text-[#82be90]"
                                    : "text-[var(--text-subtle)]"
                                )}
                              >
                                <span
                                  aria-hidden="true"
                                  className="text-[var(--text-subtle)]/70 -translate-y-[0.5px]"
                                >
                                  ·
                                </span>
                                <ShieldCheck className="h-3.5 w-3.5 shrink-0 -translate-y-[0.5px]" />
                                <span>
                                  {adminModeStatus.is_elevated ? "Elevated" : "Standard"}
                                </span>
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[12px] text-[var(--text-muted)] leading-relaxed">
                            Requests Administrator elevation on future launches so bots can send inputs to elevated anti-cheat games (Genshin, Star Rail, ZZZ, Endfield, NIKKE) and update Windows Task Scheduler without UAC interruptions.
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={adminModeStatus?.run_as_admin_enabled ?? false}
                          aria-label="Run Halcyon as Administrator"
                          disabled={savingAdminMode || !adminModeStatus}
                          onClick={async () => {
                            if (!adminModeStatus) return;
                            const next = !adminModeStatus.run_as_admin_enabled;
                            setSavingAdminMode(true);
                            try {
                              const updated = await setAdminMode(next);
                              setAdminModeStatus(updated);
                              halcyonToast.success(
                                next
                                  ? "Administrator mode enabled"
                                  : "Standard mode enabled",
                                {
                                  category: "Settings",
                                  description: next
                                    ? "Halcyon will request elevation on future launches so bots can control elevated games."
                                    : "Halcyon will launch without Administrator privileges.",
                                }
                              );
                            } catch (err) {
                              halcyonToast.error("Could not update elevation setting", {
                                category: "Settings",
                                description:
                                  err instanceof Error ? err.message : String(err),
                              });
                            } finally {
                              setSavingAdminMode(false);
                            }
                          }}
                          className={cn(
                            "btn-press group/sw relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45",
                            adminModeStatus?.run_as_admin_enabled
                              ? "border-[var(--switch-on-bg)] bg-[var(--switch-on-bg)] hover:brightness-105"
                              : "border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:border-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                          )}
                        >
                          <span
                            className={cn(
                              "switch-thumb inline-block h-3.5 w-3.5 rounded-full group-hover/sw:scale-105",
                              adminModeStatus?.run_as_admin_enabled
                                ? "translate-x-[18px] bg-[var(--switch-thumb-on)]"
                                : "translate-x-[2px] bg-[var(--text-subtle)] group-hover/sw:bg-[var(--text-secondary)]"
                            )}
                          />
                        </button>
                      </div>
                      <AnimatePresence initial={false}>
                        {adminModeStatus?.run_as_admin_enabled && !adminModeStatus.is_elevated && (
                          <motion.div
                            key="admin-relaunch-banner"
                            variants={collapseRevealVariants}
                            initial="initial"
                            animate="animate"
                            exit="exit"
                            className="overflow-hidden"
                          >
                            <div className="mt-1 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#d6b46a]/28 bg-[#d6b46a]/10 px-3.5 py-2.5">
                              <span className="text-[11.5px] leading-relaxed text-[#e6c989]">
                                Admin mode is enabled, but this session is currently running in standard mode. Relaunch now to apply elevation immediately.
                              </span>
                              <motion.button
                                type="button"
                                disabled={relaunchingAdmin}
                                whileTap={relaunchingAdmin ? undefined : { scale: 0.97 }}
                                transition={snappySpring}
                                onClick={async () => {
                                  setRelaunchingAdmin(true);
                                  try {
                                    await relaunchAsAdmin();
                                  } catch (err) {
                                    halcyonToast.error("Could not relaunch as Administrator", {
                                      category: "Settings",
                                      description:
                                        err instanceof Error ? err.message : String(err),
                                    });
                                    setRelaunchingAdmin(false);
                                  }
                                }}
                                className="btn-tactile inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:opacity-45"
                              >
                                {relaunchingAdmin ? (
                                  <PixelLoader variant="configuring" size={12} color="currentColor" />
                                ) : (
                                  <ShieldCheck className="h-3.5 w-3.5" />
                                )}
                                <span>
                                  {relaunchingAdmin ? "Relaunching…" : "Relaunch as Administrator"}
                                </span>
                              </motion.button>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  )}
                </section>
              )}

              {/* Daily schedule — folded cleanly into Behavior alongside Startup & Elevation */}
              {(!isSearching || showScheduleSection) && (
                <section className="surface-card rounded-xl p-5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)]">
                        <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                        <span>Daily schedule</span>
                      </h2>
                      <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                        Automated daily or sign-in runs managed via Windows Task Scheduler.
                      </p>
                    </div>
                    {schedule?.state && (
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-muted)]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[var(--text-subtle)]" />
                        <span>{schedule.state}</span>
                      </span>
                    )}
                  </div>

                  <SegmentedControl
                    className="mt-3.5"
                    fullWidth
                    size="md"
                    variant="primary"
                    value={mode}
                    onChange={setMode}
                    options={SCHEDULE_MODE_OPTIONS}
                  />

                  <div className="collapsible-grid" data-open={mode === "daily"}>
                    <div>
                      <div className="mt-3 flex items-center justify-between rounded-lg bg-[var(--bg-sidebar)] px-3.5 py-2">
                        <span className="text-[12.5px] text-[var(--text-secondary)]">
                          Run time
                        </span>
                        <input
                          type="time"
                          value={time}
                          onChange={(e) => setTime(e.target.value)}
                          className="tabular-nums-ui rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[12.5px] text-[var(--text-primary)] outline-none transition-colors duration-150 focus:border-[var(--border-strong)]"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="collapsible-grid" data-open={mode !== "manual"}>
                    <div>
                      <div className="mt-3 rounded-lg bg-[var(--bg-sidebar)] p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[12.5px] text-[var(--text-secondary)]">
                            What to run
                          </span>
                          <SegmentedControl
                            size="sm"
                            variant="subtle"
                            value={targetKind}
                            onChange={setTargetKind}
                            options={SCHEDULE_TARGET_OPTIONS}
                          />
                        </div>
                        {targetKind === "sequence" ? (
                          <p className="mt-2 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                            Runs each enabled game bot one by one in sequence using its saved default config.
                          </p>
                        ) : routines.length > 0 ? (
                          <div className="mt-2.5 flex items-center justify-between gap-3">
                            <span className="text-[12px] text-[var(--text-muted)]">
                              Routine
                            </span>
                            <select
                              value={routineId}
                              onChange={(e) => setRoutineId(e.target.value)}
                              className="max-w-[260px] flex-1 truncate rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] outline-none transition-colors duration-150 focus:border-[var(--border-strong)]"
                            >
                              {routines.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        ) : (
                          <p className="mt-2 text-[11.5px] text-[var(--text-muted)]">
                            No saved routines yet. Create one in the Routines tab first.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex justify-end">
                    <button
                      type="button"
                      disabled={saving || routineMissing}
                      onClick={handleSaveSchedule}
                      className="btn-press btn-tactile inline-flex h-8 items-center rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
                    >
                      {saving ? "Saving..." : "Save schedule"}
                    </button>
                  </div>
                </section>
              )}

              {(!isSearching ||
                matchedBehaviorItems.length > 0 ||
                showNotifDeliveryRow ||
                showUpdateSourceRow ||
                showGameUpdaterRow) && (
                <section className="surface-card rounded-xl overflow-hidden divide-y divide-[var(--border-subtle)]">
                  {(isSearching ? matchedBehaviorItems : behaviorItems).map((item) => (
                    <SettingSwitchRow
                      key={item.key}
                      title={item.title}
                      desc={item.desc}
                      checked={item.value}
                      onToggle={() => onChangePrefs({ [item.key]: !item.value })}
                    />
                  ))}
                  {(!isSearching || showNotifDeliveryRow) && (
                    <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-[13.5px] font-medium leading-snug text-[var(--text-primary)]">
                          <Bell className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                          <span>Notification delivery</span>
                        </div>
                        <div className="mt-0.5 text-[12px] leading-relaxed text-[var(--text-muted)]">
                          {prefs.notificationDelivery === "tray"
                            ? "Quiet mode: notifications collect silently in the top-right Notification Tray so they never interrupt you."
                            : "Shows bottom-right pop-up toasts in addition to logging into the Notification Tray."}
                        </div>
                      </div>
                      <SegmentedControl
                        size="sm"
                        variant="primary"
                        value={prefs.notificationDelivery}
                        onChange={(v) => onChangePrefs({ notificationDelivery: v })}
                        options={NOTIF_DELIVERY_OPTIONS}
                      />
                    </div>
                  )}
              {(!isSearching || showUpdateSourceRow) && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5">
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium text-[var(--text-primary)]">
                        Bot update source
                      </div>
                      <div className="mt-0.5 text-[12px] leading-relaxed text-[var(--text-muted)]">
                        {prefs.botUpdateMethod === "silent"
                          ? "Updates OneDragon via git and BetterGI / March7thAssistant directly from GitHub Releases in the background without opening their apps."
                          : "Launches each bot's built-in updater or launcher window instead."}
                      </div>
                    </div>
                    <SegmentedControl
                      size="sm"
                      variant="primary"
                      value={prefs.botUpdateMethod}
                      onChange={(v) => onChangePrefs({ botUpdateMethod: v })}
                      options={BOT_UPDATE_METHOD_OPTIONS}
                    />
                  </div>
                  <div
                    className="collapsible-grid"
                    data-open={prefs.botUpdateMethod === "silent"}
                  >
                    <div>
                      <div className="border-t border-[var(--border-subtle)] px-5 py-3.5 bg-[var(--bg-canvas)]/35">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                              Repository download CDN / mirror
                            </div>
                            <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                              Route bot archive downloads &amp; git fetches through a mirror if GitHub is slow or blocked.
                            </div>
                          </div>
                          <SegmentedControl
                            size="sm"
                            variant="primary"
                            value={prefs.botUpdateMirror}
                            onChange={(v) => onChangePrefs({ botUpdateMirror: v })}
                            options={BOT_UPDATE_MIRROR_OPTIONS}
                          />
                        </div>
                        <div
                          className="collapsible-grid"
                          data-open={prefs.botUpdateMirror === "custom"}
                        >
                          <div>
                            <div className="pt-2.5">
                              <input
                                type="text"
                                value={prefs.customMirrorUrl}
                                onChange={(e) =>
                                  onChangePrefs({ customMirrorUrl: e.target.value })
                                }
                                placeholder="https://mirror.example.com"
                                className="font-mono-tech h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none transition-colors duration-150 focus:border-[var(--border-strong)]"
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
              {(!isSearching || showGameUpdaterRow) && (() => {
                const autoUpdateBeforeDailies = Boolean(
                  prefs.autoUpdateGamesBeforeDailies
                );
                const maxThreadsNum = prefs.gameUpdaterMaxThreads || 16;
                const maxThreads = String(maxThreadsNum);
                const threadOptions = [
                  { id: "8", label: "8" },
                  { id: "16", label: "16" },
                  { id: "24", label: "24" },
                  { id: "32", label: "32" },
                ];
                if (!threadOptions.some((o) => o.id === maxThreads)) {
                  threadOptions.push({ id: maxThreads, label: maxThreads });
                }

                const rawSpeedMbps = prefs.gameUpdaterSpeedLimitMbps ?? 0;
                const normalizedSpeedMbps =
                  rawSpeedMbps === 25
                    ? 200
                    : rawSpeedMbps === 50
                    ? 400
                    : rawSpeedMbps === 100
                    ? 800
                    : rawSpeedMbps;
                const speedLimit = String(normalizedSpeedMbps);
                const speedOptions = [
                  { id: "0", label: "Unlimited" },
                  { id: "200", label: "25 MB/s" },
                  { id: "400", label: "50 MB/s" },
                  { id: "800", label: "100 MB/s" },
                ];
                if (!speedOptions.some((o) => o.id === speedLimit)) {
                  const approxMBs = Math.max(1, Math.round(normalizedSpeedMbps / 8));
                  speedOptions.push({
                    id: speedLimit,
                    label: `${approxMBs} MB/s`,
                  });
                }

                return (
                  <div className="divide-y divide-[var(--border-subtle)]">
                    <SettingSwitchRow
                      title="Auto-update games before running dailies"
                      desc="Automatically checks for and applies native game client patches (Sophon, Kuro CDN, Gryphline) before launching daily automation runs."
                      checked={autoUpdateBeforeDailies}
                      onToggle={() =>
                        onChangePrefs({
                          autoUpdateGamesBeforeDailies: !autoUpdateBeforeDailies,
                        })
                      }
                    />
                    <div className="px-5 py-3.5 bg-[var(--bg-canvas)]/30 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                            Game updater download concurrency
                          </div>
                          <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                            Parallel chunk download threads for built-in game updates and file repairs.
                          </div>
                        </div>
                        <SegmentedControl
                          size="sm"
                          variant="primary"
                          value={maxThreads}
                          onChange={(v) =>
                            onChangePrefs({
                              gameUpdaterMaxThreads: Number(v) || 16,
                            })
                          }
                          options={threadOptions}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3">
                        <div className="min-w-0 flex-1">
                          <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                            Game updater speed limit
                          </div>
                          <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                            Cap game patch download bandwidth to keep other apps responsive.
                          </div>
                        </div>
                        <SegmentedControl
                          size="sm"
                          variant="primary"
                          value={speedLimit}
                          onChange={(v) =>
                            onChangePrefs({
                              gameUpdaterSpeedLimitMbps: Number(v) || 0,
                            })
                          }
                          options={speedOptions}
                        />
                      </div>
                    </div>
                  </div>
                );
              })()}
                </section>
              )}
            </div>
          )}

          {/* Shortcuts */}
          {visible("shortcuts", showShortcutsSection) && (
            <div className="space-y-4">
              <section className="surface-card rounded-xl overflow-hidden">
                <SettingSwitchRow
                  title="Keyboard shortcuts"
                  desc="Enable editable global keyboard shortcuts for quick navigation, notifications, and running routines."
                  checked={prefs.shortcutsEnabled}
                  onToggle={() =>
                    onChangePrefs({ shortcutsEnabled: !prefs.shortcutsEnabled })
                  }
                />
              </section>
              <Suspense fallback={<LazySectionFallback variant="config" />}>
                <ShortcutsEditor
                  shortcuts={shortcuts}
                  onChangeShortcut={onChangeShortcut}
                  onResetDefaults={onResetShortcuts}
                  disabled={!prefs.shortcutsEnabled}
                />
              </Suspense>
            </div>
          )}

          {/* Game Accounts */}
          {visible(
            "accounts",
            !q ||
              showHoyolabSection ||
              showSkportSection ||
              showArknightsSection ||
              showBlablalinkSection ||
              showMorimensSection ||
              showWuwaSection ||
              showFgoSection ||
              showAccountsPrivacyBanner
          ) && (
            <div className="surface-strip flex items-start gap-3 rounded-xl px-4 py-3.5">
              <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#82be90]/12 text-[#82be90]">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                  100% local — nothing ever gets sent to us
                </div>
                <p className="m-0 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                  Halcyon has no backend server, no telemetry, and never collects or stores any of your account info. Sign-in windows connect directly to each game&apos;s official site — Halcyon never sees your password, keeps your session strictly on this PC, and never shares anything with us or any third party.
                </p>
              </div>
            </div>
          )}
          {visible("accounts", showHoyolabSection) && (
            <HoyolabConnectCard
              status={hoyolabStatus}
              syncing={hoyolabSyncing}
              onConnect={onConnectHoyolab}
              onSelectAccount={onSelectHoyolabAccount}
              onDisconnect={onDisconnectHoyolab}
              onRefreshNotes={onRefreshHoyolab}
            />
          )}
          {visible("accounts", showSkportSection) && (
            <SkportConnectCard
              status={endfieldStatus}
              syncing={endfieldSyncing}
              onConnect={onConnectEndfield}
              onSelectAccount={onSelectEndfieldAccount}
              onDisconnect={onDisconnectEndfield}
              onRefreshNotes={onRefreshEndfield}
              onClaimAttendance={onClaimEndfieldAttendance}
            />
          )}
          {visible("accounts", showArknightsSection) && (
            <Suspense fallback={<LazySectionFallback heightClass="h-36" />}>
              <ArknightsConnectCard
                status={arknightsStatus}
                syncing={arknightsSyncing}
                onSendCode={onSendArknightsCode}
                onVerifyCode={onVerifyArknightsCode}
                onSaveToken={onSaveArknightsToken}
                onDisconnect={onDisconnectArknights}
                onRefreshNotes={onRefreshArknights}
              />
            </Suspense>
          )}
          {visible("accounts", showBlablalinkSection) && (
            <BlablalinkConnectCard
              status={nikkeStatus}
              syncing={nikkeSyncing}
              onConnect={onConnectNikke}
              onDisconnect={onDisconnectNikke}
              onRefreshNotes={onRefreshNikke}
            />
          )}
          {visible("accounts", showMorimensSection) && (
            <Suspense fallback={<LazySectionFallback heightClass="h-32" />}>
              <MorimensConnectCard
                status={morimensStatus}
                syncing={morimensSyncing}
                onConnect={onConnectMorimens}
                onDisconnect={onDisconnectMorimens}
                onRefresh={onRefreshMorimens}
              />
            </Suspense>
          )}
          {visible("accounts", showWuwaSection) && (
            <Suspense fallback={<LazySectionFallback heightClass="h-36" />}>
              <WuwaConnectCard
                status={wuwaStatus}
                syncing={wuwaSyncing}
                onStatusChange={onWuwaStatusChange}
                onDisconnect={onDisconnectWuwa}
                onRefresh={() => void onSyncWuwa(true)}
              />
            </Suspense>
          )}
          {visible("accounts", showFgoSection) && (
            <Suspense fallback={<LazySectionFallback heightClass="h-36" />}>
              <FgoConnectCard
                status={fgoStatus}
                syncing={fgoSyncing}
                onConnect={onConnectFgo}
                onDisconnect={onDisconnectFgo}
                onRefresh={() => onRefreshFgo(true)}
              />
            </Suspense>
          )}

          {/* Discord & Alerts */}
          {visible("discord", showAutomatedAlertsSection) && (() => {
            const activeAlertsCount =
              (prefs.staminaAlertsEnabled ? 1 : 0) +
              (prefs.endgameAlertsEnabled ? 1 : 0);
            const showStaminaCol = !isSearching || showStaminaAlerts;
            const showEndgameCol = !isSearching || showEndgameAlerts;
            const showTwoCols = showStaminaCol && showEndgameCol;

            return (
              <section className="surface-card rounded-xl overflow-hidden">
                <div className="flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] px-5 py-3.5">
                  <div className="min-w-0">
                    <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                      Automated alerts
                    </h2>
                    <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                      Proactive notices for approaching stamina caps and expiring endgame cycles.
                    </p>
                  </div>
                  <span
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1.5 text-[11.5px] font-medium",
                      activeAlertsCount > 0
                        ? "text-[#d6b46a]"
                        : "text-[var(--text-subtle)]"
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "h-1.5 w-1.5 rounded-full",
                        activeAlertsCount > 0
                          ? "bg-[#d6b46a]"
                          : "bg-[var(--text-subtle)]/45"
                      )}
                    />
                    <span>
                      {activeAlertsCount > 0
                        ? `${activeAlertsCount} active`
                        : "All off"}
                    </span>
                  </span>
                </div>

                <div
                  className={cn(
                    "grid grid-cols-1",
                    showTwoCols &&
                      "lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]"
                  )}
                >
                  {/* Left column — Stamina & Sanity overcap */}
                  {showStaminaCol && (
                    <div className="p-5 flex flex-col justify-between gap-4 min-w-0">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--text-primary)]">
                            <Bell className="h-3.5 w-3.5 shrink-0 text-[#d6b46a]" />
                            <span>Stamina &amp; Sanity overcap</span>
                          </div>
                          <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                            Notify once per cap cycle when Resin, Trailblaze Power, Battery, Sanity, Waveplates, or AP nears full.
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={prefs.staminaAlertsEnabled}
                          aria-label="Enable Stamina and Sanity overcap alerts"
                          onClick={() =>
                            onChangePrefs({
                              staminaAlertsEnabled: !prefs.staminaAlertsEnabled,
                            })
                          }
                          className={cn(
                            "btn-press group/sw relative mt-0.5 inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150",
                            prefs.staminaAlertsEnabled
                              ? "border-[var(--switch-on-bg)] bg-[var(--switch-on-bg)] hover:brightness-105"
                              : "border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:border-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                          )}
                        >
                          <span
                            className={cn(
                              "switch-thumb inline-block h-3.5 w-3.5 rounded-full group-hover/sw:scale-105",
                              prefs.staminaAlertsEnabled
                                ? "translate-x-[18px] bg-[var(--switch-thumb-on)]"
                                : "translate-x-[2px] bg-[var(--text-subtle)] group-hover/sw:bg-[var(--text-secondary)]"
                            )}
                          />
                        </button>
                      </div>

                      <div
                        className={cn(
                          "space-y-3 border-t border-[var(--border-subtle)] pt-3.5 transition-opacity duration-150",
                          !prefs.staminaAlertsEnabled &&
                            "opacity-45 pointer-events-none"
                        )}
                      >
                        <div className="space-y-1.5">
                          <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                            Alert threshold
                          </div>
                          <SegmentedControl
                            size="sm"
                            variant="primary"
                            fullWidth
                            value={String(prefs.staminaAlertThresholdPct ?? 90)}
                            onChange={(v) =>
                              onChangePrefs({
                                staminaAlertThresholdPct: Number(v),
                              })
                            }
                            options={STAMINA_THRESHOLD_OPTIONS}
                          />
                        </div>

                        <div className="flex items-center justify-between gap-3 pt-1">
                          <div className="min-w-0">
                            <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                              Forward to Discord
                            </div>
                            <div className="text-[11.5px] text-[var(--text-muted)]">
                              Send stamina embeds to your webhook channel.
                            </div>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={prefs.staminaAlertDiscord}
                            aria-label="Forward stamina alerts to Discord"
                            disabled={!prefs.staminaAlertsEnabled}
                            onClick={() =>
                              onChangePrefs({
                                staminaAlertDiscord: !prefs.staminaAlertDiscord,
                              })
                            }
                            className={cn(
                              "btn-press group/sw relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150",
                              !prefs.staminaAlertsEnabled
                                ? "cursor-not-allowed"
                                : "cursor-pointer",
                              prefs.staminaAlertDiscord
                                ? "border-[var(--switch-on-bg)] bg-[var(--switch-on-bg)] hover:brightness-105"
                                : "border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:border-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                            )}
                          >
                            <span
                              className={cn(
                                "switch-thumb inline-block h-3.5 w-3.5 rounded-full group-hover/sw:scale-105",
                                prefs.staminaAlertDiscord
                                  ? "translate-x-[18px] bg-[var(--switch-thumb-on)]"
                                  : "translate-x-[2px] bg-[var(--text-subtle)] group-hover/sw:bg-[var(--text-secondary)]"
                              )}
                            />
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Right column — Endgame reset reminders */}
                  {showEndgameCol && (
                    <div className="p-5 flex flex-col justify-between gap-4 min-w-0">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--text-primary)]">
                            <Clock className="h-3.5 w-3.5 shrink-0 text-[#d6b46a]" />
                            <span>Endgame reset reminders</span>
                          </div>
                          <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                            Warn once per cycle before uncleared Abyss, MoC, Pure Fiction, Shiyu, Deadly Assault, or Annihilation resets.
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={prefs.endgameAlertsEnabled}
                          aria-label="Enable endgame reset reminders"
                          onClick={() =>
                            onChangePrefs({
                              endgameAlertsEnabled: !prefs.endgameAlertsEnabled,
                            })
                          }
                          className={cn(
                            "btn-press group/sw relative mt-0.5 inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150",
                            prefs.endgameAlertsEnabled
                              ? "border-[var(--switch-on-bg)] bg-[var(--switch-on-bg)] hover:brightness-105"
                              : "border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:border-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                          )}
                        >
                          <span
                            className={cn(
                              "switch-thumb inline-block h-3.5 w-3.5 rounded-full group-hover/sw:scale-105",
                              prefs.endgameAlertsEnabled
                                ? "translate-x-[18px] bg-[var(--switch-thumb-on)]"
                                : "translate-x-[2px] bg-[var(--text-subtle)] group-hover/sw:bg-[var(--text-secondary)]"
                            )}
                          />
                        </button>
                      </div>

                      <div
                        className={cn(
                          "space-y-3 border-t border-[var(--border-subtle)] pt-3.5 transition-opacity duration-150",
                          !prefs.endgameAlertsEnabled &&
                            "opacity-45 pointer-events-none"
                        )}
                      >
                        <div className="space-y-1.5">
                          <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                            Reminder window
                          </div>
                          <SegmentedControl
                            size="sm"
                            variant="primary"
                            fullWidth
                            value={String(prefs.endgameAlertHours ?? 24)}
                            onChange={(v) =>
                              onChangePrefs({ endgameAlertHours: Number(v) })
                            }
                            options={ENDGAME_ALERT_HOURS_OPTIONS}
                          />
                        </div>

                        <div className="flex items-center justify-between gap-3 pt-1">
                          <div className="min-w-0">
                            <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                              Forward to Discord
                            </div>
                            <div className="text-[11.5px] text-[var(--text-muted)]">
                              Send reset warnings to your webhook channel.
                            </div>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={prefs.endgameAlertDiscord}
                            aria-label="Forward endgame reminders to Discord"
                            disabled={!prefs.endgameAlertsEnabled}
                            onClick={() =>
                              onChangePrefs({
                                endgameAlertDiscord: !prefs.endgameAlertDiscord,
                              })
                            }
                            className={cn(
                              "btn-press group/sw relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150",
                              !prefs.endgameAlertsEnabled
                                ? "cursor-not-allowed"
                                : "cursor-pointer",
                              prefs.endgameAlertDiscord
                                ? "border-[var(--switch-on-bg)] bg-[var(--switch-on-bg)] hover:brightness-105"
                                : "border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:border-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                            )}
                          >
                            <span
                              className={cn(
                                "switch-thumb inline-block h-3.5 w-3.5 rounded-full group-hover/sw:scale-105",
                                prefs.endgameAlertDiscord
                                  ? "translate-x-[18px] bg-[var(--switch-thumb-on)]"
                                  : "translate-x-[2px] bg-[var(--text-subtle)] group-hover/sw:bg-[var(--text-secondary)]"
                              )}
                            />
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </section>
            );
          })()}

          {visible("discord", showWebhookSection) && (
            <Suspense fallback={<LazySectionFallback heightClass="h-44" />}>
              <DiscordWebhookCard />
            </Suspense>
          )}

          {visible("discord", showDiscordRpcSection) && (
            <section className="surface-card rounded-xl overflow-hidden">
              <div className="flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] px-5 py-3.5">
                <div className="min-w-0">
                  <h2 className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)]">
                    <Radio className="h-3.5 w-3.5 shrink-0 text-[#a696d6]" />
                    <span>Discord Rich Presence</span>
                  </h2>
                  <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                    Shows what you&apos;re playing or running on your Discord profile whenever Discord is open.
                  </p>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="hidden sm:inline text-[11.5px] text-[var(--text-muted)]">
                    {prefs.discordRpcEnabled ? "On" : "Off"}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={prefs.discordRpcEnabled}
                    aria-label="Show Discord Presence"
                    onClick={() =>
                      onChangePrefs({
                        discordRpcEnabled: !prefs.discordRpcEnabled,
                      })
                    }
                    className={cn(
                      "btn-press group/sw relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150",
                      prefs.discordRpcEnabled
                        ? "border-[var(--switch-on-bg)] bg-[var(--switch-on-bg)] hover:brightness-105"
                        : "border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:border-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                    )}
                  >
                    <span
                      className={cn(
                        "switch-thumb inline-block h-3.5 w-3.5 rounded-full group-hover/sw:scale-105",
                        prefs.discordRpcEnabled
                          ? "translate-x-[18px] bg-[var(--switch-thumb-on)]"
                          : "translate-x-[2px] bg-[var(--text-subtle)] group-hover/sw:bg-[var(--text-secondary)]"
                      )}
                    />
                  </button>
                </div>
              </div>

              <div
                className="collapsible-grid"
                data-open={prefs.discordRpcEnabled}
              >
                <div>
                  <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
                    {/* Left column: 3 sub-toggles + footnote */}
                    <div className="flex flex-col justify-between min-w-0">
                      <div className="divide-y divide-[var(--border-subtle)]">
                        <SettingSwitchRow
                          title="Show current game / routine"
                          desc="Displays the active game or routine while you play or run automation."
                          checked={prefs.discordRpcShowGame}
                          onToggle={() =>
                            onChangePrefs({
                              discordRpcShowGame: !prefs.discordRpcShowGame,
                            })
                          }
                        />
                        <SettingSwitchRow
                          title="Show linked account details"
                          desc="Displays your in-game name & level and adds a View Profile button when that game's account is connected."
                          checked={prefs.discordRpcShowAccountDetails}
                          disabled={!prefs.discordRpcShowGame}
                          onToggle={() =>
                            onChangePrefs({
                              discordRpcShowAccountDetails:
                                !prefs.discordRpcShowAccountDetails,
                            })
                          }
                        />
                        <SettingSwitchRow
                          title="Show status when idling"
                          desc='Keep a Halcyon idle status visible on Discord while Halcyon stays in the system tray ("Playing Halcyon").'
                          checked={prefs.discordRpcShowIdle}
                          onToggle={() =>
                            onChangePrefs({
                              discordRpcShowIdle: !prefs.discordRpcShowIdle,
                            })
                          }
                        />
                      </div>

                      <div className="border-t border-[var(--border-subtle)] px-5 py-3 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                        Supports all {GAME_LIST.length} games automatically whenever Discord is open on this PC.
                      </div>
                    </div>

                    {/* Right column: Live RPC Preview */}
                    <div className="bg-[var(--bg-canvas)]/25 p-4 min-w-0 flex flex-col justify-center">
                      {prefs.discordRpcEnabled && (
                        <Suspense
                          fallback={<LazySectionFallback heightClass="h-28" />}
                        >
                          <DiscordRpcPreview
                            enabled={prefs.discordRpcEnabled}
                            showGame={prefs.discordRpcShowGame}
                            showAccountDetails={prefs.discordRpcShowAccountDetails}
                            showIdle={prefs.discordRpcShowIdle}
                          />
                        </Suspense>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Remote Access */}
          {visible("remote", showRemoteAccessSection) && (
            <Suspense fallback={<LazySectionFallback heightClass="h-36" />}>
              <RemoteAccessCard />
            </Suspense>
          )}

          {/* Games & Paths */}
          {visible("games_paths", showGamesSection) && (
            <section className="surface-card rounded-xl overflow-hidden">
              <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-hairline)]">
                <div>
                  <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                    Active games
                  </h2>
                  <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                    Choose which games appear in your sidebar and overview.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onRefreshScan}
                  className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-2.5 text-[12px] text-[var(--text-secondary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Rescan</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 p-4">
                {(isSearching ? matchedGames : GAME_LIST).map((game) => {
                  const probe = scan?.games.find((g) => g.id === game.id);
                  const enabled = enabledGames.includes(game.id);
                  const tileTitle = game.id === "Nikke" ? "NIKKE" : game.name;
                  const statusLabel = game.id === "SilverPalace"
                    ? silverPalaceReadiness(probe).label
                    : game.launcherOnly
                    ? probe?.game_detected
                      ? "Launcher · Ready"
                      : "Launcher only"
                    : probe
                    ? probe.bot_detected
                      ? `${game.botName} · Ready`
                      : "Setup needed"
                    : game.botName;
                  const statusTooltip = game.launcherOnly
                    ? statusLabel
                    : probe
                    ? `${game.botName} · ${probe.bot_detected ? "Ready" : "Setup needed"}`
                    : game.botName;

                  return (
                    <div
                      key={game.id}
                      className={cn(
                        "flex items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 transition-colors duration-150",
                        enabled
                          ? "border-[var(--border-hairline)] bg-[var(--bg-elevated)]/45 hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]/70"
                          : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]/35 opacity-75 hover:opacity-100 hover:border-[var(--border-hairline)]"
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: game.accent }}
                          />
                          <span
                            title={game.name}
                            className="truncate text-[13px] font-medium leading-snug text-[var(--text-primary)]"
                          >
                            {tileTitle}
                          </span>
                        </div>
                        <div
                          title={statusTooltip}
                          className="mt-0.5 pl-4 truncate text-[11px] leading-tight text-[var(--text-subtle)]"
                        >
                          {statusLabel}
                        </div>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        aria-label={`Toggle ${game.name}`}
                        onClick={() => onToggleGame(game.id)}
                        className={cn(
                          "btn-press group/sw relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150",
                          enabled
                            ? "border-[var(--switch-on-bg)] bg-[var(--switch-on-bg)] hover:brightness-105"
                            : "border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:border-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                        )}
                      >
                        <span
                          className={cn(
                            "switch-thumb inline-block h-3.5 w-3.5 rounded-full group-hover/sw:scale-105",
                            enabled
                              ? "translate-x-[18px] bg-[var(--switch-thumb-on)]"
                              : "translate-x-[2px] bg-[var(--text-subtle)] group-hover/sw:bg-[var(--text-secondary)]"
                          )}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
          {visible("games_paths", showPathsSection) && (
            <Suspense fallback={<LazySectionFallback variant="config" />}>
              <PathsAndSetupCard onPathsChanged={onRefreshScan} />
            </Suspense>
          )}

          {/* Maintenance */}
          {visible("maintenance", showMaintenanceSection) && (
            <section className="surface-card rounded-xl overflow-hidden divide-y divide-[var(--border-subtle)]">
              {(!isSearching || showFolderRow) && (
                <div className="p-5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                      Halcyon folder
                    </h2>
                    <p className="font-mono-tech mt-0.5 text-[12px] text-[var(--text-muted)] truncate">
                      {scan?.automation_root ?? "C:\\Halcyon"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenFolder}
                    className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-3.5 text-[12.5px] text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)]"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>Open folder</span>
                  </button>
                </div>
              )}

              {installStatus?.legacy_detected && (!isSearching || showMigrateRow) && (
                <div className="p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-[14px] font-medium leading-snug text-[var(--text-primary)]">
                          Migrate legacy build
                        </h2>
                        <span className="inline-flex items-center text-[11.5px] font-medium leading-none translate-y-[0.5px] text-[#d6b46a]">
                          · Legacy detected
                        </span>
                      </div>
                      <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                        Moves{" "}
                        <span className="font-mono-tech text-[var(--text-secondary)]">
                          {installStatus.legacy_workspace_dir ?? "C:\\Automation"}
                        </span>{" "}
                        (bots, logs, screenshots, and runner scripts) into one unified folder, updates scheduled tasks, and cleans up the old installer copy.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={migrateTarget}
                      onChange={(e) => setMigrateTarget(e.target.value)}
                      placeholder="C:\Halcyon"
                      className="font-mono-tech h-8.5 min-w-[200px] flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
                    />
                    <button
                      type="button"
                      disabled={migratingLegacy}
                      onClick={async () => {
                        try {
                          const picked = await pickFolder(
                            "Choose new unified Halcyon folder",
                            migrateTarget
                          );
                          if (picked) setMigrateTarget(picked);
                        } catch (err) {
                          halcyonToast.error("Could not open folder picker", {
                            category: "Workspace",
                            description:
                              err instanceof Error ? err.message : String(err),
                          });
                        }
                      }}
                      className="btn-press inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      <span>Browse…</span>
                    </button>
                    <button
                      type="button"
                      disabled={migratingLegacy || !migrateTarget.trim()}
                      onClick={async () => {
                        setMigrateDeckStages(createInstallStages(true));
                        setMigratingLegacy(true);
                        try {
                          const res = await migrateLegacyInstall(migrateTarget, true);
                          migrateDeck.markAllDone(res.message);
                          halcyonToast.success("Workspace migration complete", {
                            category: "Workspace",
                            description: res.message,
                          });
                          onRefreshScan();
                          onRefreshInstallStatus?.();
                        } catch (err) {
                          const msg = err instanceof Error ? err.message : String(err);
                          migrateDeck.markError(msg);
                          halcyonToast.error("Workspace migration failed", {
                            category: "Workspace",
                            description: msg,
                          });
                        } finally {
                          setMigratingLegacy(false);
                        }
                      }}
                      className="btn-press btn-tactile inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
                    >
                      <span>{migratingLegacy ? "Migrating..." : "Migrate now"}</span>
                    </button>
                  </div>
                  {migrateDeckStages.length > 0 && (
                    <div className="pt-2">
                      <SetupDeckCard stages={migrateDeckStages} className="max-w-none" />
                    </div>
                  )}
                </div>
              )}

              {(!isSearching || showCleanupRow) && (
                <div className="p-5 flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                      Process cleanup
                    </h2>
                    <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                      Terminate leftover game or bot processes if a run stalled.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onCleanup}
                    className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-3.5 text-[12.5px] text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)]"
                  >
                    <BroomIcon className="h-3.5 w-3.5" />
                    <span>Clean up</span>
                  </button>
                </div>
              )}

              {(!isSearching || showOnboardingRow) && (
                <div className="p-5 flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                      Setup wizard
                    </h2>
                    <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                      Re-run the welcome screen, prerequisite installer, and bot verification.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onReplayOnboarding}
                    className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-3.5 text-[12.5px] text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Replay onboarding</span>
                  </button>
                </div>
              )}

              {(!isSearching || showBackupRow) && (
                <div className="p-5 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                        Backup &amp; restore
                      </h2>
                      <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                        {encryptBackup
                          ? "Encrypted export bundles routines, custom paths, widget layout, preferences, and saved account credentials with AES-256-GCM."
                          : "Export or restore routines, custom paths, widget layout, and preferences as JSON (excludes login tokens and webhooks by default)."}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={exportingBackup || (encryptBackup && !exportPassphraseReady)}
                        onClick={() => void handleExportBackup()}
                        className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
                      >
                        {exportingBackup ? (
                          <PixelLoader variant="downloading" size={13} color="currentColor" />
                        ) : encryptBackup ? (
                          <Lock className="h-3.5 w-3.5 text-[#d6b46a]" />
                        ) : (
                          <Download className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {exportingBackup
                            ? "Exporting…"
                            : encryptBackup
                            ? "Export encrypted"
                            : "Export"}
                        </span>
                      </button>
                      <label
                        className={cn(
                          "btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)]",
                          importingBackup ? "pointer-events-none opacity-50" : "cursor-pointer"
                        )}
                      >
                        {importingBackup ? (
                          <PixelLoader variant="downloading" size={13} color="currentColor" />
                        ) : (
                          <Upload className="h-3.5 w-3.5" />
                        )}
                        <span>{importingBackup ? "Importing…" : "Import"}</span>
                        <input
                          type="file"
                          accept=".json,application/json"
                          className="hidden"
                          disabled={importingBackup}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = "";
                            if (!file) return;
                            void handleSelectImportFile(file);
                          }}
                        />
                      </label>
                    </div>
                  </div>

                  {/* Optional encrypted backup toggle & passphrase inputs */}
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/45 px-3.5 py-3">
                    <div className="flex items-center justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-primary)]">
                          <Lock
                            className={cn(
                              "h-3.5 w-3.5 shrink-0 transition-colors duration-150",
                              encryptBackup ? "text-[#d6b46a]" : "text-[var(--text-subtle)]"
                            )}
                          />
                          <span>Encrypt &amp; include saved accounts (AES-256-GCM)</span>
                        </div>
                        <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                          Protects connected game credentials and Discord webhook URLs with your passphrase for safe migration to another PC.
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={encryptBackup}
                        aria-label="Encrypt and include saved accounts (AES-256-GCM)"
                        onClick={() => {
                          const next = !encryptBackup;
                          setEncryptBackup(next);
                          if (!next) {
                            clearExportPassphrases();
                          }
                        }}
                        className={cn(
                          "btn-press group/sw relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150",
                          encryptBackup
                            ? "border-[var(--switch-on-bg)] bg-[var(--switch-on-bg)] hover:brightness-105"
                            : "border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:border-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                        )}
                      >
                        <span
                          className={cn(
                            "switch-thumb inline-block h-3.5 w-3.5 rounded-full group-hover/sw:scale-105",
                            encryptBackup
                              ? "translate-x-[18px] bg-[var(--switch-thumb-on)]"
                              : "translate-x-[2px] bg-[var(--text-subtle)] group-hover/sw:bg-[var(--text-secondary)]"
                          )}
                        />
                      </button>
                    </div>

                    <div className="collapsible-grid" data-open={encryptBackup}>
                      <div>
                        <div className="mt-3 border-t border-[var(--border-subtle)] pt-3 space-y-2.5">
                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            <div className="space-y-1">
                              <label className="block text-[11.5px] text-[var(--text-secondary)]">
                                Backup passphrase
                              </label>
                              <SecretField
                                kind="token"
                                size="sm"
                                value={exportPassphrase}
                                onChange={(next) => {
                                  setExportPassphrase(next);
                                  if (exportPassphraseError) setExportPassphraseError(null);
                                }}
                                placeholder="Minimum 6 characters"
                                ariaLabel="Backup encryption passphrase"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="block text-[11.5px] text-[var(--text-secondary)]">
                                Confirm passphrase
                              </label>
                              <SecretField
                                kind="token"
                                size="sm"
                                value={exportConfirmPassphrase}
                                onChange={(next) => {
                                  setExportConfirmPassphrase(next);
                                  if (exportPassphraseError) setExportPassphraseError(null);
                                }}
                                placeholder="Re-enter passphrase"
                                ariaLabel="Confirm backup encryption passphrase"
                              />
                            </div>
                          </div>

                          {exportPassphraseTooShort ? (
                            <p className="text-[11.5px] text-[#ebb0b5]">
                              Passphrase must be at least 6 characters.
                            </p>
                          ) : exportPassphraseMismatch ? (
                            <p className="text-[11.5px] text-[#ebb0b5]">
                              Passphrases do not match.
                            </p>
                          ) : exportPassphraseError ? (
                            <p className="text-[11.5px] text-[#ebb0b5]">
                              {exportPassphraseError}
                            </p>
                          ) : (
                            <p className="text-[11.5px] text-[var(--text-subtle)]">
                              Enter and confirm a passphrase (6+ characters). Halcyon never stores this passphrase and cannot recover encrypted backups without it.
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Inline passphrase prompt when importing an encrypted backup */}
                  <AnimatePresence initial={false}>
                    {pendingEncryptedImport && (
                      <motion.form
                        key="encrypted-import-prompt"
                        initial={enableAnimations ? { opacity: 0, y: -4 } : false}
                        animate={{ opacity: 1, y: 0 }}
                        exit={enableAnimations ? { opacity: 0, y: -4 } : undefined}
                        transition={{ duration: 0.16, ease: gentleEase }}
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleDecryptAndImport();
                        }}
                        className="rounded-xl border border-[#d6b46a]/30 bg-[var(--bg-canvas)]/75 p-3.5 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Lock className="h-3.5 w-3.5 shrink-0 text-[#d6b46a]" />
                              <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
                                Encrypted backup detected
                              </span>
                              <span className="font-mono-tech truncate rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)]">
                                {pendingEncryptedImport.fileName}
                              </span>
                            </div>
                            <p className="mt-1 text-[11.5px] text-[var(--text-muted)]">
                              Enter the backup passphrase to decrypt and restore your settings, routines, and saved accounts onto this PC.
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={importingBackup}
                            onClick={clearPendingEncryptedImport}
                            aria-label="Cancel encrypted import"
                            className="btn-press inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--text-subtle)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                          <SecretField
                            kind="token"
                            size="sm"
                            value={importPassphrase}
                            onChange={(next) => {
                              setImportPassphrase(next);
                              if (importPassphraseError) setImportPassphraseError(null);
                            }}
                            placeholder="Enter backup passphrase"
                            ariaLabel="Backup decryption passphrase"
                            className="flex-1"
                          />
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="submit"
                              disabled={importingBackup || importPassphrase.length === 0}
                              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#d6b46a]/35 bg-[#d6b46a]/15 px-3 text-[12px] font-medium text-[#e9d39c] hover:bg-[#d6b46a]/22 disabled:opacity-50"
                            >
                              {importingBackup ? (
                                <PixelLoader variant="downloading" size={13} color="currentColor" />
                              ) : (
                                <Lock className="h-3.5 w-3.5" />
                              )}
                              <span>{importingBackup ? "Decrypting…" : "Decrypt & import"}</span>
                            </button>
                            <button
                              type="button"
                              disabled={importingBackup}
                              onClick={clearPendingEncryptedImport}
                              className="btn-press inline-flex h-8 items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>

                        {importPassphraseError && (
                          <p className="rounded-lg border border-[#c96a6a]/30 bg-[#c96a6a]/10 px-2.5 py-1.5 text-[11.5px] text-[#ebb0b5]">
                            {importPassphraseError}
                          </p>
                        )}
                      </motion.form>
                    )}
                  </AnimatePresence>
                </div>
              )}

              {onUninstallHalcyon && (!isSearching || showUninstallRow) && (
                <div className="p-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                      Uninstall Halcyon
                    </h2>
                    <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                      Remove the Halcyon app, shortcuts, and scheduled tasks with options to keep or delete your bots and settings.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onUninstallHalcyon}
                    className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[#c96a6a]/35 bg-[#c96a6a]/14 px-3.5 text-[12px] font-medium text-[#ebb0b5] hover:bg-[#c96a6a]/22"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Uninstall</span>
                  </button>
                </div>
              )}
            </section>
          )}

          {/* About */}
          {visible("about", showAboutSection) && (
            <AboutHalcyonSection
              scan={scan}
              halcyonUpdateAvailable={halcyonUpdateAvailable}
              onOpenUpdates={onOpenUpdates}
            />
          )}
        </motion.div>
      </div>
    </div>
  );
}
