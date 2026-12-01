import { useState } from "react";
import { toast } from "sonner";
import { HalcyonLogo } from "./HalcyonLogo";
import {
  SetupDeckCard,
  createInstallStages,
  createUninstallStages,
  useActivityDeck,
  type SetupDeckStage,
} from "./SetupDeckCard";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Download,
  FolderOpen,
  Trash2,
} from "./icons";
import {
  handoffToInstalledHalcyon,
  installHalcyon,
  pickFolder,
  quitApp,
  uninstallHalcyon,
  type InstallStatus,
} from "../lib/tauri";
import { cn } from "../lib/utils";

function CheckboxRow({
  title,
  desc,
  checked,
  onToggle,
  danger,
}: {
  title: string;
  desc: string;
  checked: boolean;
  onToggle: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--bg-hover)]/45"
    >
      <span
        className={cn(
          "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors",
          checked
            ? danger
              ? "border-[#c96a6a] bg-[#c96a6a]/20 text-[#e08b8b]"
              : "border-[#82be90] bg-[#82be90]/20 text-[#82be90]"
            : "border-[var(--border-strong)] bg-[var(--bg-canvas)] text-transparent"
        )}
      >
        <Check className="h-3 w-3" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium text-[var(--text-primary)]">
          {title}
        </span>
        <span className="mt-0.5 block text-[11.5px] leading-relaxed text-[var(--text-muted)]">
          {desc}
        </span>
      </span>
    </button>
  );
}

export function UninstallHalcyonView({
  status,
}: {
  status: InstallStatus;
}) {
  const [removeWorkspace, setRemoveWorkspace] = useState(false);
  const [removeAppData, setRemoveAppData] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deckStages, setDeckStages] = useState<SetupDeckStage[]>([]);
  const uninstallDeck = useActivityDeck(
    "halcyon:uninstall",
    busy,
    deckStages,
    setDeckStages
  );

  const installDir =
    status.installed_dir || status.current_workspace_root || "C:\\Halcyon";

  const handleUninstall = async () => {
    setDeckStages(createUninstallStages());
    setBusy(true);
    try {
      await uninstallHalcyon({
        remove_workspace_data: removeWorkspace,
        remove_app_data: removeAppData,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      uninstallDeck.markError(msg);
      toast.error(msg);
      setBusy(false);
    }
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <div
        data-tauri-drag-region
        className="chrome-dither flex h-10 shrink-0 items-center justify-between border-b border-[var(--border-hairline)] px-4 select-none"
      >
        <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
          <HalcyonLogo size={16} />
          <span>Uninstall Halcyon</span>
        </div>
        <button
          type="button"
          onClick={() => quitApp().catch(() => window.close())}
          className="rounded-md px-2 py-1 text-[11.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          Close
        </button>
      </div>

      <div className="flex flex-1 items-center justify-center overflow-y-auto px-6 py-8">
        <div className="w-full max-w-[540px] space-y-5">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#c96a6a]/25 bg-[#c96a6a]/10 text-[#e08b8b]">
              <Trash2 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
                Uninstall Halcyon
              </h1>
              <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                Removes the Halcyon app, shortcuts, scheduled tasks, and Installed Apps entry.
              </p>
            </div>
          </div>

          {busy && deckStages.length > 0 ? (
            <SetupDeckCard stages={deckStages} />
          ) : (
          <div className="surface-card overflow-hidden rounded-xl divide-y divide-[var(--border-hairline)]">
            <div className="px-4 py-3 bg-[var(--bg-sidebar)]/40">
              <div className="text-[11px] text-[var(--text-muted)]">
                Installed location
              </div>
              <div className="font-mono-tech mt-0.5 text-[12px] text-[var(--text-primary)] truncate">
                {installDir}
              </div>
            </div>

            <CheckboxRow
              title="Also remove downloaded bots, logs & screenshots"
              desc={`Deletes everything inside ${installDir} (bots, runner scripts, logs, and screenshots). Leave unchecked to keep your configured bots.`}
              checked={removeWorkspace}
              onToggle={() => setRemoveWorkspace((v) => !v)}
              danger
            />

            <CheckboxRow
              title="Also remove Halcyon settings, routines & saved logins"
              desc="Deletes %APPDATA%\\Halcyon (preferences, routines, playtime history, and account tokens) and local browser cache."
              checked={removeAppData}
              onToggle={() => setRemoveAppData((v) => !v)}
              danger
            />
          </div>
          )}

          {!busy && (removeWorkspace || removeAppData) && (
            <div className="flex items-start gap-2.5 rounded-lg border border-[#c96a6a]/25 bg-[#c96a6a]/8 px-3.5 py-2.5 text-[12px] text-[#e0a2a2]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Selected data will be permanently deleted and cannot be recovered.
              </span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => quitApp().catch(() => window.close())}
              className="btn-press inline-flex h-9 items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 text-[13px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleUninstall}
              className="btn-press inline-flex h-9 items-center gap-2 rounded-lg border border-[#c96a6a]/40 bg-[#c96a6a]/20 px-4 text-[13px] font-medium text-[#f0b4b4] hover:bg-[#c96a6a]/30 disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{busy ? "Uninstalling..." : "Uninstall Halcyon"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function UpdateInstallerView({
  status,
  onRunFullOnboarding,
}: {
  status: InstallStatus;
  onRunFullOnboarding: () => void;
}) {
  const [installDir, setInstallDir] = useState(status.default_install_dir);
  const [createStartMenu, setCreateStartMenu] = useState(true);
  const [createDesktop, setCreateDesktop] = useState(true);
  const [migrateLegacy, setMigrateLegacy] = useState(
    Boolean(status.legacy_workspace_dir)
  );
  const [busy, setBusy] = useState(false);
  const [deckStages, setDeckStages] = useState<SetupDeckStage[]>([]);
  const updateDeck = useActivityDeck(
    "halcyon:installer",
    busy,
    deckStages,
    setDeckStages
  );

  const isLegacyMigration =
    Boolean(status.legacy_workspace_dir) &&
    installDir.trim().toLowerCase() !==
      (status.legacy_workspace_dir ?? "").trim().toLowerCase();

  const handleBrowse = async () => {
    try {
      const picked = await pickFolder("Choose Halcyon install folder", installDir);
      if (picked) {
        setInstallDir(picked);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleUpdate = async () => {
    const doMigrate = isLegacyMigration && migrateLegacy;
    setDeckStages(createInstallStages(doMigrate));
    setBusy(true);
    try {
      const res = await installHalcyon({
        install_dir: installDir,
        create_start_menu: createStartMenu,
        create_desktop_shortcut: createDesktop,
        migrate_legacy_workspace: doMigrate,
        cleanup_legacy_app: true,
      });
      updateDeck.markAllDone(res.message);
      toast.success(res.message);
      await new Promise((r) => window.setTimeout(r, 420));
      if (res.needs_handoff) {
        await handoffToInstalledHalcyon(res.installed_exe);
      } else {
        onRunFullOnboarding();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      updateDeck.markError(msg);
      toast.error(msg);
      setBusy(false);
    }
  };

  const versionLabel =
    status.installed_version &&
    status.installed_version !== status.current_version
      ? `v${status.installed_version} → v${status.current_version}`
      : `v${status.current_version}`;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <div
        data-tauri-drag-region
        className="chrome-dither flex h-10 shrink-0 items-center justify-between border-b border-[var(--border-hairline)] px-4 select-none"
      >
        <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
          <HalcyonLogo size={16} />
          <span>Halcyon Setup</span>
        </div>
        <button
          type="button"
          onClick={() => quitApp().catch(() => window.close())}
          className="rounded-md px-2 py-1 text-[11.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          Close
        </button>
      </div>

      <div className="flex flex-1 items-center justify-center overflow-y-auto px-6 py-8">
        <div className="w-full max-w-[600px] space-y-5">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
              <HalcyonLogo size={26} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
                  Update Halcyon
                </h1>
                <span className="font-mono-tech rounded-full border border-[#82be90]/25 bg-[#82be90]/10 px-2 py-0.5 text-[11px] text-[#82be90]">
                  {versionLabel}
                </span>
              </div>
              <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                Existing Halcyon installation detected. Update in place or migrate into a single unified folder.
              </p>
            </div>
          </div>

          {busy && deckStages.length > 0 ? (
            <SetupDeckCard stages={deckStages} />
          ) : (
          <div className="surface-card overflow-hidden rounded-xl divide-y divide-[var(--border-hairline)]">
            <div className="px-4 py-3.5 space-y-2">
              <label className="block text-[12px] font-medium text-[var(--text-secondary)]">
                Halcyon folder
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={installDir}
                  onChange={(e) => setInstallDir(e.target.value)}
                  className="font-mono-tech h-9 flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
                />
                <button
                  type="button"
                  onClick={handleBrowse}
                  className="btn-press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>Browse…</span>
                </button>
              </div>
              <p className="text-[11.5px] text-[var(--text-subtle)]">
                Holds <span className="font-mono-tech">Halcyon.exe</span>, runner scripts, bots, logs, and screenshots. Settings and logins stay untouched in <span className="font-mono-tech">%APPDATA%\Halcyon</span>.
              </p>
            </div>

            {isLegacyMigration && (
              <CheckboxRow
                title={`Migrate legacy ${status.legacy_workspace_dir} workspace into this folder`}
                desc={`Moves your bots, logs, screenshots, and scheduled tasks from ${status.legacy_workspace_dir} into ${installDir} and cleans up the old installer copy.`}
                checked={migrateLegacy}
                onToggle={() => setMigrateLegacy((v) => !v)}
              />
            )}

            <CheckboxRow
              title="Add to Start Menu"
              desc="Creates or updates the Halcyon shortcut in your Windows Start Menu."
              checked={createStartMenu}
              onToggle={() => setCreateStartMenu((v) => !v)}
            />

            <CheckboxRow
              title="Create Desktop shortcut"
              desc="Places a Halcyon shortcut on your Desktop."
              checked={createDesktop}
              onToggle={() => setCreateDesktop((v) => !v)}
            />
          </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={onRunFullOnboarding}
              className="text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] underline-offset-4 hover:underline disabled:opacity-40"
            >
              Run full setup wizard instead
            </button>
            <button
              type="button"
              disabled={busy || !installDir.trim()}
              onClick={handleUpdate}
              className="btn-press btn-tactile inline-flex h-9.5 items-center gap-2 rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[13px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{busy ? "Updating..." : "Update & launch Halcyon"}</span>
              {!busy && <ArrowRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
