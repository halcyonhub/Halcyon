import { useEffect, useRef, useState } from "react";
import {
  Check,
  Download,
  FolderOpen,
  FolderSearch,
  RefreshCw,
  RotateCcw,
  Save,
  Wrench,
} from "./icons";
import { toast } from "sonner";
import { InlineActivityBar, runTrackedActivity } from "../lib/activityToast";
import {
  autoDetectPaths,
  checkSystemDependencies,
  getPathsConfig,
  installDependency,
  pickFolder,
  savePathsConfig,
  setWorkspaceRoot,
  type PathsConfig,
  type SystemSetupReport,
} from "../lib/tauri";
import { GAME_LIST, cn } from "../lib/utils";

export function PathsAndSetupCard({
  onPathsChanged,
}: {
  onPathsChanged?: () => void;
}) {
  const [paths, setPaths] = useState<PathsConfig | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [detecting, setDetecting] = useState(false);

  const [deps, setDeps] = useState<SystemSetupReport | null>(null);
  const [checkingDeps, setCheckingDeps] = useState(false);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const loadReqIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadAll = async () => {
    const reqId = ++loadReqIdRef.current;
    setCheckingDeps(true);
    try {
      const [p, d] = await Promise.all([
        getPathsConfig(),
        checkSystemDependencies(),
      ]);
      if (!mountedRef.current || reqId !== loadReqIdRef.current) return;
      setPaths(p);
      setDeps(d);
    } catch {
      // ignore
    } finally {
      if (mountedRef.current && reqId === loadReqIdRef.current) {
        setCheckingDeps(false);
      }
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const updateGamePath = (
    gameId: string,
    field: "game_exe" | "bot_exe",
    value: string
  ) => {
    setPaths((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        games: {
          ...prev.games,
          [gameId]: {
            game_exe: prev.games[gameId]?.game_exe ?? "",
            bot_exe: prev.games[gameId]?.bot_exe ?? "",
            [field]: value,
          },
        },
      };
    });
    setDirty(true);
  };

  const handleSavePaths = async () => {
    if (!paths) return;
    setSaving(true);
    try {
      const saved = await savePathsConfig(paths);
      if (!mountedRef.current) return;
      setPaths(saved);
      setDirty(false);
      toast.success("Saved executable paths");
      onPathsChanged?.();
      checkSystemDependencies()
        .then((d) => {
          if (mountedRef.current) setDeps(d);
        })
        .catch(() => {});
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  const handleAutoDetect = async () => {
    setDetecting(true);
    try {
      const detected = await autoDetectPaths();
      if (!mountedRef.current) return;
      setPaths(detected);
      setDirty(false);
      toast.success("Auto-detected local game & bot installations");
      onPathsChanged?.();
      checkSystemDependencies()
        .then((d) => {
          if (mountedRef.current) setDeps(d);
        })
        .catch(() => {});
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      if (mountedRef.current) setDetecting(false);
    }
  };

  const handleBrowseWorkspace = async () => {
    if (!paths) return;
    try {
      const picked = await pickFolder(
        "Choose Halcyon workspace folder",
        paths.automation_root
      );
      if (!picked) return;
      const updated = await setWorkspaceRoot(picked, true);
      if (!mountedRef.current) return;
      setPaths(updated);
      setDirty(false);
      toast.success(`Workspace folder updated to ${updated.automation_root}`);
      onPathsChanged?.();
      checkSystemDependencies()
        .then((d) => {
          if (mountedRef.current) setDeps(d);
        })
        .catch(() => {});
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleInstall = async (id: string, name: string) => {
    setInstallingId(id);
    try {
      await runTrackedActivity({
        key: id,
        title: `Installing ${name}`,
        initialMessage: "Preparing installation…",
        run: () => installDependency(id),
      });
      if (mountedRef.current) {
        await loadAll();
      }
      onPathsChanged?.();
    } catch {
      // Error toast already shown by runTrackedActivity
    } finally {
      if (mountedRef.current) setInstallingId(null);
    }
  };

  const systemDeps = deps?.items.filter((i) => i.category !== "bot") ?? [];
  const botDeps = deps?.items.filter((i) => i.category === "bot") ?? [];

  return (
    <div className="space-y-4">
      {/* System Prerequisites & 1-Click Installer */}
      <section className="surface-card rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-3.5">
          <div>
            <h2 className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)]">
              <Wrench className="h-3.5 w-3.5 text-[#82be90]" />
              <span>System prerequisites &amp; bots</span>
            </h2>
            <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              Verify or install required Windows tools and automation bots on a fresh PC.
            </p>
          </div>
          <button
            type="button"
            disabled={checkingDeps}
            onClick={loadAll}
            className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
          >
            <RefreshCw className={cn("h-3 w-3", checkingDeps ? "animate-spin" : "")} />
            <span>Recheck</span>
          </button>
        </div>

        <div className="divide-y divide-[var(--border-hairline)]">
          {[...systemDeps, ...botDeps].map((item) => {
            const busy = installingId === item.id;
            return (
              <div
                key={item.id}
                className="flex flex-col gap-2 px-5 py-2.5"
              >
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "h-1.5 w-1.5 shrink-0 rounded-full",
                          item.installed ? "bg-[#82be90]" : "bg-[#d6b46a]"
                        )}
                      />
                      <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                        {item.name}
                      </span>
                    </div>
                    <div className="mt-0.5 pl-3.5 text-[11px] text-[var(--text-muted)] truncate">
                      {item.installed && item.version_or_path ? (
                        <span className="font-mono-tech text-[var(--text-subtle)]">
                          {item.version_or_path}
                        </span>
                      ) : (
                        item.description
                      )}
                    </div>
                  </div>

                  {item.installed ? (
                    <span className="inline-flex shrink-0 items-center gap-1 text-[11.5px] text-[#82be90]">
                      <Check className="h-3 w-3" />
                      <span>Ready</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busy || installingId !== null || !item.installable}
                      onClick={() => handleInstall(item.id, item.name)}
                      className="btn-press inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-[var(--bg-elevated)] px-2.5 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
                    >
                      <Download className="h-3 w-3" />
                      <span>{busy ? "Installing..." : "Install"}</span>
                    </button>
                  )}
                </div>

                {busy && (
                  <InlineActivityBar
                    activityKey={item.id}
                    className="space-y-1 pl-3.5"
                  />
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Configurable Game & Bot Executable Paths */}
      {paths && (
        <section className="surface-card rounded-xl overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-3.5">
            <div>
              <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                Game &amp; bot executable paths
              </h2>
              <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                Customize where Halcyon looks for your games, bots, and runner script.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={detecting}
                onClick={handleAutoDetect}
                className="btn-press inline-flex h-7.5 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
              >
                <FolderSearch className="h-3 w-3" />
                <span>{detecting ? "Scanning..." : "Auto-detect"}</span>
              </button>
              <button
                type="button"
                disabled={saving || !dirty}
                onClick={handleSavePaths}
                className="btn-press btn-tactile inline-flex h-7.5 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[11.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
              >
                <Save className="h-3 w-3" />
                <span>{saving ? "Saving..." : "Save paths"}</span>
              </button>
            </div>
          </div>

          <div className="divide-y divide-[var(--border-hairline)]">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 px-5 py-3.5 bg-[var(--bg-canvas)]/20">
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-[var(--text-muted)]">
                  Halcyon workspace folder
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={paths.automation_root}
                    onChange={(e) => {
                      setPaths((p) => (p ? { ...p, automation_root: e.target.value } : p));
                      setDirty(true);
                    }}
                    className="font-mono-tech h-8 flex-1 min-w-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[11.5px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
                  />
                  <button
                    type="button"
                    onClick={handleBrowseWorkspace}
                    className="btn-press inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                    title="Browse for Halcyon workspace folder"
                  >
                    <FolderOpen className="h-3 w-3" />
                    <span>Browse</span>
                  </button>
                </div>
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-[var(--text-muted)]">
                  Runner script
                </label>
                <input
                  type="text"
                  value={paths.runner_script}
                  onChange={(e) => {
                    setPaths((p) => (p ? { ...p, runner_script: e.target.value } : p));
                    setDirty(true);
                  }}
                  className="font-mono-tech h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[11.5px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
                />
              </div>
            </div>

            {GAME_LIST.map((game) => {
              const entry = paths.games[game.id] ?? { game_exe: "", bot_exe: "" };
              return (
                <div key={game.id} className="px-5 py-3 space-y-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: game.accent }}
                    />
                    <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
                      {game.name}
                    </span>
                    <span className="text-[11px] text-[var(--text-subtle)]">
                      · {game.botName}
                    </span>
                  </div>
                  <div
                    className={cn(
                      "grid grid-cols-1 gap-2.5",
                      !game.launcherOnly && "sm:grid-cols-2"
                    )}
                  >
                    <div className="space-y-1">
                      <label className="block text-[10.5px] text-[var(--text-subtle)]">
                        {game.id === "Morimens"
                          ? "Game executable (falls back to Steam App 3052450 if blank)"
                          : game.id === "WutheringWaves"
                          ? "Wuthering Waves executable (Client-Win64-Shipping.exe or launcher)"
                          : game.id === "FateGrandOrder"
                          ? "Emulator or shortcut executable (e.g. MuMuPlayer / BlueStacks, optional)"
                          : "Game executable"}
                      </label>
                      <input
                        type="text"
                        value={entry.game_exe}
                        onChange={(e) =>
                          updateGamePath(game.id, "game_exe", e.target.value)
                        }
                        className="font-mono-tech h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[11px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
                      />
                    </div>
                    {!game.launcherOnly && (
                      <div className="space-y-1">
                        <label className="block text-[10.5px] text-[var(--text-subtle)]">
                          Bot executable / wrapper
                        </label>
                        <input
                          type="text"
                          value={entry.bot_exe}
                          onChange={(e) =>
                            updateGamePath(game.id, "bot_exe", e.target.value)
                          }
                          className="font-mono-tech h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[11px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {dirty && (
            <div className="flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/50 px-5 py-2.5 text-[11.5px] text-[var(--text-muted)]">
              <span>Unsaved path changes</span>
              <button
                type="button"
                onClick={() => {
                  getPathsConfig()
                    .then((p) => {
                      if (!mountedRef.current) return;
                      setPaths(p);
                      setDirty(false);
                    })
                    .catch(() => {});
                }}
                className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Discard</span>
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
