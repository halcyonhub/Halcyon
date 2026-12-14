import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ChevronDown,
  Download,
  FolderOpen,
  FolderSearch,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Wrench,
  X,
} from "./icons";
import { halcyonToast } from "../lib/halcyonToast";
import { InlineActivityBar, runTrackedActivity } from "../lib/activityToast";
import { PixelLoader } from "./PixelLoader";
import { collapseRevealVariants, gentleEase } from "../lib/motion";
import { useVisualPrefs } from "../lib/preferences";
import {
  autoDetectPaths,
  checkSystemDependencies,
  getPathsConfig,
  installDependency,
  pickFolder,
  savePathsConfig,
  scanEnvironment,
  setWorkspaceRoot,
  type EnvironmentScan,
  type GameProbe,
  type PathsConfig,
  type SystemSetupReport,
} from "../lib/tauri";
import { GAME_LIST, cn, type GameId } from "../lib/utils";
import { silverPalaceReadiness } from "../lib/silverPalaceReadiness";

type StatusFilter = "all" | "ready" | "missing";

const DEFAULT_EXE_NAMES: Partial<
  Record<GameId, { game_exe?: string; bot_exe?: string }>
> = {
  GenshinImpact: { game_exe: "GenshinImpact.exe", bot_exe: "BetterGI.exe" },
  StarRail: { game_exe: "StarRail.exe", bot_exe: "March7th Assistant.exe" },
  ZenlessZoneZero: {
    game_exe: "ZenlessZoneZero.exe",
    bot_exe: "OneDragon-Launcher.exe",
  },
  Endfield: { game_exe: "Endfield.exe", bot_exe: "MaaEnd.exe" },
  Arknights: { game_exe: "Arknights.exe", bot_exe: "MAA.exe" },
  Nikke: { game_exe: "nikke.exe", bot_exe: "nkas.exe" },
  Morimens: { game_exe: "Morimens.exe" },
  WutheringWaves: { game_exe: "Wuthering Waves.exe" },
  SilverPalace: { game_exe: "SilverPalaceClient.exe" },
  FateGrandOrder: { bot_exe: "MaaFgo.exe" },
};

function getParentDir(pathStr: string): string | undefined {
  const trimmed = pathStr.trim().replace(/[\\/]+$/, "");
  if (!trimmed) return undefined;
  const lastSep = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"));
  if (lastSep <= 0) return trimmed;
  const tail = trimmed.slice(lastSep + 1);
  if (tail.includes(".")) {
    return trimmed.slice(0, lastSep);
  }
  return trimmed;
}

function extractFileName(pathStr: string): string | null {
  const trimmed = pathStr.trim().replace(/[\\/]+$/, "");
  if (!trimmed) return null;
  const lastSep = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"));
  const tail = lastSep >= 0 ? trimmed.slice(lastSep + 1) : trimmed;
  return /\.(exe|cmd|bat|ps1|lnk)$/i.test(tail) ? tail : null;
}

function compactPathSummary(pathStr: string): string {
  const trimmed = pathStr.trim();
  if (!trimmed) return "";
  const parts = trimmed.split(/[\\/]+/).filter(Boolean);
  if (parts.length <= 2) return trimmed;
  return `${parts[parts.length - 2]}\\${parts[parts.length - 1]}`;
}

function gameExecutableLabel(gameId: GameId): string {
  if (gameId === "Morimens") {
    return "Game executable (falls back to Steam App 3052450 if blank)";
  }
  if (gameId === "WutheringWaves") {
    return "Wuthering Waves executable (Client-Win64-Shipping.exe or launcher)";
  }
  if (gameId === "FateGrandOrder") {
    return "Emulator or shortcut executable (e.g. MuMuPlayer / BlueStacks, optional)";
  }
  if (gameId === "SilverPalace") {
    return "Silver Palace executable (SilverPalaceClient.exe or Launcher.exe — launches via official launcher)";
  }
  return "Game executable";
}

export function PathsAndSetupCard({
  onPathsChanged,
}: {
  onPathsChanged?: () => void;
}) {
  const { lowPerformanceMode, showDitherTextures, enableAnimations } =
    useVisualPrefs();
  const showDitherSurface = !lowPerformanceMode && showDitherTextures;
  const animationsEnabled = !lowPerformanceMode && enableAnimations;

  const [paths, setPaths] = useState<PathsConfig | null>(null);
  const [savedPaths, setSavedPaths] = useState<PathsConfig | null>(null);
  const [scan, setScan] = useState<EnvironmentScan | null>(null);
  const [saving, setSaving] = useState(false);
  const [detecting, setDetecting] = useState(false);

  const [deps, setDeps] = useState<SystemSetupReport | null>(null);
  const [checkingDeps, setCheckingDeps] = useState(false);
  const [installingId, setInstallingId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const mountedRef = useRef(true);
  const loadReqIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshDiagnostics = () => {
    Promise.all([checkSystemDependencies(), scanEnvironment()])
      .then(([d, s]) => {
        if (!mountedRef.current) return;
        setDeps(d);
        setScan(s);
      })
      .catch(() => {});
  };

  const loadAll = async () => {
    const reqId = ++loadReqIdRef.current;
    setCheckingDeps(true);
    try {
      const [p, d, s] = await Promise.all([
        getPathsConfig(),
        checkSystemDependencies(),
        scanEnvironment().catch(() => null),
      ]);
      if (!mountedRef.current || reqId !== loadReqIdRef.current) return;
      setPaths(p);
      setSavedPaths(p);
      setDeps(d);
      if (s) setScan(s);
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

  const probeByGame = useMemo(() => {
    const map = new Map<string, GameProbe>();
    if (scan?.games) {
      for (const probe of scan.games) {
        map.set(probe.id, probe);
      }
    }
    return map;
  }, [scan]);

  const isGameDirty = (gameId: string): boolean => {
    if (!paths || !savedPaths) return false;
    const cur = paths.games[gameId];
    const base = savedPaths.games[gameId];
    return (
      (cur?.game_exe ?? "") !== (base?.game_exe ?? "") ||
      (cur?.bot_exe ?? "") !== (base?.bot_exe ?? "")
    );
  };

  const dirty = useMemo(() => {
    if (!paths || !savedPaths) return false;
    if (
      paths.automation_root !== savedPaths.automation_root ||
      paths.runner_script !== savedPaths.runner_script
    ) {
      return true;
    }
    return GAME_LIST.some((game) => {
      const cur = paths.games[game.id];
      const base = savedPaths.games[game.id];
      return (
        (cur?.game_exe ?? "") !== (base?.game_exe ?? "") ||
        (cur?.bot_exe ?? "") !== (base?.bot_exe ?? "")
      );
    });
  }, [paths, savedPaths]);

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
  };

  const resetGamePaths = (gameId: string) => {
    if (!savedPaths) return;
    const base = savedPaths.games[gameId] ?? { game_exe: "", bot_exe: "" };
    setPaths((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        games: {
          ...prev.games,
          [gameId]: {
            game_exe: base.game_exe,
            bot_exe: base.bot_exe,
          },
        },
      };
    });
  };

  const clearGamePaths = (gameId: string) => {
    setPaths((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        games: {
          ...prev.games,
          [gameId]: {
            game_exe: "",
            bot_exe: "",
          },
        },
      };
    });
  };

  const handleBrowseGameFolder = async (
    gameId: GameId,
    field: "game_exe" | "bot_exe",
    currentValue: string,
    gameName: string
  ) => {
    try {
      const picked = await pickFolder(
        field === "game_exe"
          ? `Choose ${gameName} game folder`
          : `Choose ${gameName} bot folder`,
        getParentDir(currentValue) ?? paths?.automation_root
      );
      if (!picked || !mountedRef.current) return;
      const cleanFolder = picked.replace(/[\\/]+$/, "");
      const fileName =
        extractFileName(currentValue) ?? DEFAULT_EXE_NAMES[gameId]?.[field];
      const nextValue = fileName ? `${cleanFolder}\\${fileName}` : cleanFolder;
      updateGamePath(gameId, field, nextValue);
    } catch (err) {
      halcyonToast.error("Could not open folder picker", {
        category: "Paths",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleSavePaths = async () => {
    if (!paths) return;
    setSaving(true);
    try {
      const saved = await savePathsConfig(paths);
      if (!mountedRef.current) return;
      setPaths(saved);
      setSavedPaths(saved);
      halcyonToast.success("Executable paths saved", {
        category: "Paths",
        description:
          "Updated game, bot, and runner paths and rechecked prerequisites.",
      });
      onPathsChanged?.();
      refreshDiagnostics();
    } catch (err) {
      halcyonToast.error("Could not save paths", {
        category: "Paths",
        description: err instanceof Error ? err.message : String(err),
      });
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
      setSavedPaths(detected);
      halcyonToast.success("Installations auto-detected", {
        category: "Paths",
        description:
          "Scanned local drives and updated detected game and bot paths.",
      });
      onPathsChanged?.();
      refreshDiagnostics();
    } catch (err) {
      halcyonToast.error("Auto-detect failed", {
        category: "Paths",
        description: err instanceof Error ? err.message : String(err),
      });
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
      setSavedPaths(updated);
      halcyonToast.success("Workspace folder updated", {
        category: "Paths",
        description: `Halcyon workspace is now set to ${updated.automation_root}.`,
      });
      onPathsChanged?.();
      refreshDiagnostics();
    } catch (err) {
      halcyonToast.error("Could not update workspace folder", {
        category: "Paths",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleDiscardChanges = () => {
    if (savedPaths) {
      setPaths(savedPaths);
      return;
    }
    getPathsConfig()
      .then((p) => {
        if (!mountedRef.current) return;
        setPaths(p);
        setSavedPaths(p);
      })
      .catch(() => {});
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
  const allDeps = [...systemDeps, ...botDeps];
  const readyDepsCount = allDeps.filter((i) => i.installed).length;

  const gameStatuses = useMemo(() => {
    return GAME_LIST.map((game) => {
      const probe = probeByGame.get(game.id);
      const entry = paths?.games[game.id] ?? { game_exe: "", bot_exe: "" };
      const palace = game.id === "SilverPalace" ? silverPalaceReadiness(probe) : null;
      const gameReady = palace?.launcher ?? Boolean(probe?.game_detected);
      const botReady = game.launcherOnly ? true : Boolean(probe?.bot_detected);
      const isFullyReady = gameReady && botReady;
      const hasAnyPath =
        entry.game_exe.trim().length > 0 || entry.bot_exe.trim().length > 0;
      return {
        game,
        probe,
        entry,
        palace,
        gameReady,
        botReady,
        isFullyReady,
        hasAnyPath,
      };
    });
  }, [paths, probeByGame]);

  const readyGamesCount = useMemo(
    () => gameStatuses.filter((g) => g.isFullyReady).length,
    [gameStatuses]
  );

  const filteredGames = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return gameStatuses.filter(({ game, entry, isFullyReady }) => {
      if (statusFilter === "ready" && !isFullyReady) return false;
      if (statusFilter === "missing" && isFullyReady) return false;
      if (!q) return true;
      return (
        game.name.toLowerCase().includes(q) ||
        game.shortName.toLowerCase().includes(q) ||
        game.botName.toLowerCase().includes(q) ||
        entry.game_exe.toLowerCase().includes(q) ||
        entry.bot_exe.toLowerCase().includes(q)
      );
    });
  }, [gameStatuses, searchQuery, statusFilter]);

  const allVisibleExpanded =
    filteredGames.length > 0 &&
    filteredGames.every(({ game }) => Boolean(expandedIds[game.id]));

  const toggleGameExpanded = (gameId: string) => {
    setExpandedIds((prev) => ({
      ...prev,
      [gameId]: !prev[gameId],
    }));
  };

  const handleToggleExpandAll = () => {
    if (allVisibleExpanded) {
      setExpandedIds((prev) => {
        const next = { ...prev };
        for (const { game } of filteredGames) {
          delete next[game.id];
        }
        return next;
      });
    } else {
      setExpandedIds((prev) => {
        const next = { ...prev };
        for (const { game } of filteredGames) {
          next[game.id] = true;
        }
        return next;
      });
    }
  };

  return (
    <div className="space-y-4">
      {/* System Prerequisites & 1-Click Installer */}
      <section
        className={cn(
          "surface-card rounded-xl border-white/[0.06] overflow-hidden",
          showDitherSurface && "surface-dot-grid"
        )}
      >
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-3.5">
          <div>
            <h2 className="flex items-center gap-2 text-[14px] font-medium tracking-[-0.01em] text-[var(--text-primary)]">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-md border border-white/[0.06] bg-[var(--bg-glyph-well)] text-[#82be90]">
                <Wrench className="h-3 w-3" />
              </span>
              <span>System prerequisites &amp; bots</span>
              {allDeps.length > 0 && (
                <span className="tabular-nums-ui text-[11.5px] font-normal text-[var(--text-subtle)]">
                  · {readyDepsCount}/{allDeps.length} ready
                </span>
              )}
            </h2>
            <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              Verify or install required Windows tools and automation bots on a fresh PC.
            </p>
          </div>
          <motion.button
            type="button"
            disabled={checkingDeps}
            whileTap={animationsEnabled && !checkingDeps ? { scale: 0.97 } : undefined}
            onClick={loadAll}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/[0.06] bg-[var(--bg-elevated)]/70 px-2.5 text-[11.5px] text-[var(--text-muted)] transition-colors duration-150 hover:border-white/[0.12] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-45"
          >
            {checkingDeps ? (
              <PixelLoader variant="verifying" size={12} />
            ) : (
              <RefreshCw className="h-3 w-3" />
            )}
            <span>{checkingDeps ? "Checking..." : "Recheck"}</span>
          </motion.button>
        </div>

        <div className="relative z-10 divide-y divide-[var(--border-hairline)]">
          {allDeps.map((item) => {
            const busy = installingId === item.id;
            return (
              <div
                key={item.id}
                className="row-interactive flex flex-col px-5 py-2.5"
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
                      <span className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                        {item.name}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate pl-3.5 text-[11px] text-[var(--text-muted)]">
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
                    <span className="shrink-0 text-[11.5px] font-medium text-[#82be90]">
                      Ready
                    </span>
                  ) : (
                    <motion.button
                      type="button"
                      disabled={busy || installingId !== null || !item.installable}
                      whileTap={
                        animationsEnabled &&
                        !busy &&
                        installingId === null &&
                        item.installable
                          ? { scale: 0.97 }
                          : undefined
                      }
                      onClick={() => handleInstall(item.id, item.name)}
                      className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-white/[0.07] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] transition-colors duration-150 hover:border-white/[0.13] hover:bg-[var(--bg-hover)] disabled:opacity-40"
                    >
                      {busy ? (
                        <PixelLoader variant="downloading" size={12} />
                      ) : (
                        <Download className="h-3 w-3" />
                      )}
                      <span>{busy ? "Installing..." : "Install"}</span>
                    </motion.button>
                  )}
                </div>

                <AnimatePresence initial={false}>
                  {busy && (
                    <motion.div
                      key="activity"
                      variants={animationsEnabled ? collapseRevealVariants : undefined}
                      initial={animationsEnabled ? "initial" : false}
                      animate="animate"
                      exit={animationsEnabled ? "exit" : undefined}
                      className="overflow-hidden"
                    >
                      <InlineActivityBar
                        activityKey={item.id}
                        className="space-y-1 pl-3.5"
                      />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </section>

      {/* Workspace Command Strip & Compact Expandable Game Deck */}
      {paths && (
        <section
          className={cn(
            "surface-card rounded-xl border-white/[0.06] overflow-hidden",
            showDitherSurface && "surface-dot-grid"
          )}
        >
          {/* Top Command Header */}
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-3.5">
            <div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h2 className="text-[14px] font-medium tracking-[-0.01em] text-[var(--text-primary)]">
                  Workspace &amp; executable paths
                </h2>
                {dirty && (
                  <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[#d6b46a]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#d6b46a]" />
                    <span>Unsaved changes</span>
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                Choose your Halcyon workspace root and configure individual game or bot paths on demand.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {dirty && (
                <motion.button
                  type="button"
                  whileTap={animationsEnabled ? { scale: 0.97 } : undefined}
                  onClick={handleDiscardChanges}
                  className="inline-flex h-7.5 items-center gap-1 rounded-lg px-2.5 text-[11.5px] text-[var(--text-muted)] transition-colors duration-150 hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Discard</span>
                </motion.button>
              )}
              <motion.button
                type="button"
                disabled={detecting}
                whileTap={animationsEnabled && !detecting ? { scale: 0.97 } : undefined}
                onClick={handleAutoDetect}
                className="inline-flex h-7.5 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] transition-colors duration-150 hover:border-white/[0.14] hover:text-[var(--text-primary)] disabled:opacity-40"
              >
                {detecting ? (
                  <PixelLoader variant="verifying" size={12} />
                ) : (
                  <FolderSearch className="h-3 w-3" />
                )}
                <span>{detecting ? "Scanning..." : "Auto-detect all"}</span>
              </motion.button>
              <motion.button
                type="button"
                disabled={saving || !dirty}
                whileTap={
                  animationsEnabled && dirty && !saving ? { scale: 0.97 } : undefined
                }
                onClick={handleSavePaths}
                className="btn-tactile inline-flex h-7.5 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[11.5px] font-medium text-[var(--btn-primary-text)] transition-colors duration-150 hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
              >
                {saving ? (
                  <PixelLoader variant="configuring" size={12} />
                ) : (
                  <Save className="h-3 w-3" />
                )}
                <span>{saving ? "Saving..." : "Save changes"}</span>
              </motion.button>
            </div>
          </div>

          {/* Workspace Root & Runner Strip */}
          <div className="relative z-10 grid grid-cols-1 gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/28 px-5 py-3.5 sm:grid-cols-2">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-[var(--text-muted)]">
                  Halcyon workspace root
                </label>
                <span className="text-[10.5px] text-[var(--text-subtle)]">
                  Bots, logs &amp; captures
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={paths.automation_root}
                  onChange={(e) => {
                    setPaths((p) =>
                      p ? { ...p, automation_root: e.target.value } : p
                    );
                  }}
                  placeholder="C:\Halcyon"
                  className="font-mono-tech h-8 flex-1 min-w-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[11.5px] text-[var(--text-primary)] outline-none transition-colors duration-150 focus:border-[var(--border-strong)]"
                />
                <button
                  type="button"
                  onClick={handleBrowseWorkspace}
                  className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  title="Browse for Halcyon workspace folder"
                >
                  <FolderOpen className="h-3 w-3" />
                  <span>Browse</span>
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-[var(--text-muted)]">
                  Runner script
                </label>
                {scan && (
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 text-[10.5px]",
                      scan.runner_script_found
                        ? "text-[#82be90]"
                        : "text-[#d6b46a]"
                    )}
                  >
                    <span
                      className={cn(
                        "h-1.5 w-1.5 rounded-full",
                        scan.runner_script_found ? "bg-[#82be90]" : "bg-[#d6b46a]"
                      )}
                    />
                    <span>
                      {scan.runner_script_found ? "Detected" : "Not found"}
                    </span>
                  </span>
                )}
              </div>
              <input
                type="text"
                value={paths.runner_script}
                onChange={(e) => {
                  setPaths((p) =>
                    p ? { ...p, runner_script: e.target.value } : p
                  );
                }}
                placeholder="C:\Halcyon\run_gacha_dailies.ps1"
                className="font-mono-tech h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[11.5px] text-[var(--text-primary)] outline-none transition-colors duration-150 focus:border-[var(--border-strong)]"
              />
            </div>
          </div>

          {/* Deck Controls: Health Summary, Filter & Expand-All */}
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/35 px-5 py-2.5">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-secondary)]">
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    readyGamesCount === GAME_LIST.length
                      ? "bg-[#82be90]"
                      : readyGamesCount > 0
                        ? "bg-[#d6b46a]"
                        : "bg-[var(--text-subtle)]/60"
                  )}
                />
                <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                  {readyGamesCount}/{GAME_LIST.length}
                </span>
                <span className="text-[var(--text-muted)]">games ready</span>
              </span>

              <div
                role="tablist"
                aria-label="Filter games by detection status"
                className="flex items-center gap-1 border-l border-[var(--border-hairline)] pl-3 text-[11.5px]"
              >
                {(
                  [
                    { id: "all", label: "All" },
                    { id: "ready", label: "Ready" },
                    { id: "missing", label: "Needs setup" },
                  ] as const
                ).map((tab) => {
                  const active = statusFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setStatusFilter(tab.id)}
                      className={cn(
                        "rounded-md px-2 py-0.5 transition-colors duration-150",
                        active
                          ? "bg-white/[0.07] font-medium text-[var(--text-primary)]"
                          : "text-[var(--text-muted)] hover:bg-white/[0.035] hover:text-[var(--text-secondary)]"
                      )}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--text-subtle)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter games..."
                  aria-label="Filter games by name or path"
                  className="h-7 w-36 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/80 pl-7 pr-6 text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none transition-[border-color,width] duration-150 focus:w-44 focus:border-[var(--border-strong)]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Clear filter"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--text-subtle)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={handleToggleExpandAll}
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] text-[var(--text-muted)] transition-colors duration-150 hover:bg-white/[0.045] hover:text-[var(--text-primary)]"
              >
                <span>{allVisibleExpanded ? "Collapse all" : "Expand all"}</span>
              </button>
            </div>
          </div>

          {/* Collapsible Per-Game Path Rows */}
          <div className="relative z-10 divide-y divide-[var(--border-hairline)]">
            {filteredGames.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-1.5 px-5 py-8 text-center">
                <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                  No matching games
                </p>
                <p className="text-[11.5px] text-[var(--text-subtle)]">
                  Try clearing your search or switching back to all games.
                </p>
                {(searchQuery || statusFilter !== "all") && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      setStatusFilter("all");
                    }}
                    className="mt-1 text-[11.5px] font-medium text-[var(--text-secondary)] underline decoration-white/[0.18] underline-offset-2 hover:text-[var(--text-primary)]"
                  >
                    Reset filters
                  </button>
                )}
              </div>
            ) : (
              filteredGames.map(({ game, entry, gameReady, botReady, palace, hasAnyPath }) => {
                const isExpanded = Boolean(expandedIds[game.id]);
                const rowDirty = isGameDirty(game.id);
                const gameSummary = compactPathSummary(entry.game_exe);
                const botSummary = !game.launcherOnly
                  ? compactPathSummary(entry.bot_exe)
                  : "";

                return (
                  <div key={game.id} className="transition-colors duration-150">
                    {/* Compact Scannable Summary Row */}
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => toggleGameExpanded(game.id)}
                      className={cn(
                        "row-interactive flex w-full items-center justify-between gap-4 px-5 py-2.5 text-left",
                        isExpanded && "bg-[var(--bg-elevated)]/55"
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: game.accent }}
                          />
                          <span className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                            {game.name}
                          </span>
                          <span className="shrink-0 text-[11px] text-[var(--text-subtle)]">
                            · {game.botName}
                          </span>
                          {rowDirty && (
                            <span
                              title="Unsaved path edits"
                              className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#d6b46a]"
                            />
                          )}
                        </div>

                        <div
                          className="mt-0.5 truncate pl-4 text-[11px] text-[var(--text-subtle)]"
                          title={entry.game_exe || entry.bot_exe || undefined}
                        >
                          {gameSummary ? (
                            <span className="font-mono-tech">{gameSummary}</span>
                          ) : botSummary ? (
                            <span className="font-mono-tech">{botSummary}</span>
                          ) : game.id === "Morimens" ? (
                            <span>Uses Steam App 3052450 fallback when blank</span>
                          ) : (
                            <span>No executable path configured</span>
                          )}
                        </div>
                      </div>

                      {/* Borderless Detection Status + Expand Trigger */}
                      <div className="flex shrink-0 items-center gap-3">
                        <div className="flex items-center gap-2 text-[11px]">
                          {rowDirty ? (
                            <span className="inline-flex items-center gap-1.5 text-[#d6b46a]">
                              <span className="h-1.5 w-1.5 rounded-full bg-[#d6b46a]" />
                              <span>Unsaved</span>
                            </span>
                          ) : game.launcherOnly ? (
                            <span
                              className={cn(
                                "inline-flex items-center gap-1.5",
                                gameReady
                                  ? "text-[#82be90]"
                                  : game.id === "Morimens" && !entry.game_exe.trim()
                                    ? "text-[var(--text-muted)]"
                                    : "text-[var(--text-subtle)]"
                              )}
                            >
                              <span
                                className={cn(
                                  "h-1.5 w-1.5 rounded-full",
                                  gameReady
                                    ? "bg-[#82be90]"
                                    : entry.game_exe.trim()
                                      ? "bg-[#d6b46a]"
                                      : "bg-[var(--text-subtle)]/55"
                                )}
                              />
                              <span>
                                {palace ? palace.label : gameReady
                                  ? "Game ready"
                                  : game.id === "Morimens" && !entry.game_exe.trim()
                                    ? "Steam fallback"
                                    : "Missing"}
                              </span>
                            </span>
                          ) : gameReady && botReady ? (
                            <span className="inline-flex items-center gap-1.5 text-[#82be90]">
                              <span className="h-1.5 w-1.5 rounded-full bg-[#82be90]" />
                              <span>Game &amp; bot ready</span>
                            </span>
                          ) : (
                            <>
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1.5",
                                  gameReady
                                    ? "text-[#82be90]"
                                    : "text-[var(--text-subtle)]"
                                )}
                              >
                                <span
                                  className={cn(
                                    "h-1.5 w-1.5 rounded-full",
                                    gameReady
                                      ? "bg-[#82be90]"
                                      : entry.game_exe.trim()
                                        ? "bg-[#d6b46a]"
                                        : "bg-[var(--text-subtle)]/50"
                                  )}
                                />
                                <span>{gameReady ? "Game ready" : "Game missing"}</span>
                              </span>
                              <span
                                aria-hidden="true"
                                className="text-white/[0.14]"
                              >
                                ·
                              </span>
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1.5",
                                  botReady
                                    ? "text-[#82be90]"
                                    : "text-[var(--text-subtle)]"
                                )}
                              >
                                <span
                                  className={cn(
                                    "h-1.5 w-1.5 rounded-full",
                                    botReady
                                      ? "bg-[#82be90]"
                                      : entry.bot_exe.trim()
                                        ? "bg-[#d6b46a]"
                                        : "bg-[var(--text-subtle)]/50"
                                  )}
                                />
                                <span>{botReady ? "Bot ready" : "Bot missing"}</span>
                              </span>
                            </>
                          )}
                        </div>

                        <span className="inline-flex items-center gap-1 text-[11.5px] text-[var(--text-muted)]">
                          <span>{isExpanded ? "Done" : "Configure"}</span>
                          <ChevronDown
                            className={cn(
                              "h-3.5 w-3.5 transition-transform duration-200 ease-out",
                              isExpanded && "rotate-180 text-[var(--text-primary)]"
                            )}
                          />
                        </span>
                      </div>
                    </button>

                    {/* Smooth Inline Path Editor */}
                    <AnimatePresence initial={false}>
                      {isExpanded && (
                        <motion.div
                          key={`${game.id}-editor`}
                          variants={animationsEnabled ? collapseRevealVariants : undefined}
                          initial={animationsEnabled ? "initial" : false}
                          animate="animate"
                          exit={animationsEnabled ? "exit" : undefined}
                          className="overflow-hidden"
                        >
                          <div className="space-y-3 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/35 px-5 py-3.5">
                            <div
                              className={cn(
                                "grid grid-cols-1 gap-3",
                                !game.launcherOnly && "sm:grid-cols-2"
                              )}
                            >
                              {/* Game Executable Field */}
                              <div className="space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <label className="truncate text-[11px] text-[var(--text-muted)]">
                                    {gameExecutableLabel(game.id)}
                                  </label>
                                  <span
                                    className={cn(
                                      "inline-flex shrink-0 items-center gap-1 text-[10.5px]",
                                      rowDirty
                                        ? "text-[#d6b46a]"
                                        : gameReady
                                          ? "text-[#82be90]"
                                          : entry.game_exe.trim()
                                            ? "text-[#d6b46a]"
                                            : "text-[var(--text-subtle)]"
                                    )}
                                  >
                                    <span
                                      className={cn(
                                        "h-1.5 w-1.5 rounded-full",
                                        rowDirty
                                          ? "bg-[#d6b46a]"
                                          : gameReady
                                            ? "bg-[#82be90]"
                                            : entry.game_exe.trim()
                                              ? "bg-[#d6b46a]"
                                              : "bg-[var(--text-subtle)]/50"
                                      )}
                                    />
                                    <span>
                                      {rowDirty
                                        ? "Edited"
                                        : palace
                                          ? palace.label
                                        : gameReady
                                          ? "Detected"
                                          : entry.game_exe.trim()
                                            ? "Not found"
                                            : "Empty"}
                                    </span>
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={entry.game_exe}
                                    onChange={(e) =>
                                      updateGamePath(game.id, "game_exe", e.target.value)
                                    }
                                    placeholder={
                                      DEFAULT_EXE_NAMES[game.id]?.game_exe
                                        ? `Path to ${DEFAULT_EXE_NAMES[game.id]?.game_exe}`
                                        : "Path to executable"
                                    }
                                    className="font-mono-tech h-8 flex-1 min-w-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none transition-colors duration-150 focus:border-[var(--border-strong)]"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleBrowseGameFolder(
                                        game.id,
                                        "game_exe",
                                        entry.game_exe,
                                        game.shortName
                                      )
                                    }
                                    title="Pick folder containing the game executable"
                                    className="btn-press inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                                  >
                                    <FolderOpen className="h-3 w-3" />
                                    <span className="hidden md:inline">Browse</span>
                                  </button>
                                  {entry.game_exe && (
                                    <button
                                      type="button"
                                      onClick={() => updateGamePath(game.id, "game_exe", "")}
                                      title="Clear game executable path"
                                      aria-label={`Clear ${game.name} executable path`}
                                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-transparent text-[var(--text-subtle)] transition-colors duration-150 hover:border-[var(--border-hairline)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  )}
                                </div>
                              </div>

                              {/* Bot Executable Field */}
                              {!game.launcherOnly && (
                                <div className="space-y-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <label className="truncate text-[11px] text-[var(--text-muted)]">
                                      Bot executable / wrapper ({game.botName})
                                    </label>
                                    <span
                                      className={cn(
                                        "inline-flex shrink-0 items-center gap-1 text-[10.5px]",
                                        rowDirty
                                          ? "text-[#d6b46a]"
                                          : botReady
                                            ? "text-[#82be90]"
                                            : entry.bot_exe.trim()
                                              ? "text-[#d6b46a]"
                                              : "text-[var(--text-subtle)]"
                                      )}
                                    >
                                      <span
                                        className={cn(
                                          "h-1.5 w-1.5 rounded-full",
                                          rowDirty
                                            ? "bg-[#d6b46a]"
                                            : botReady
                                              ? "bg-[#82be90]"
                                              : entry.bot_exe.trim()
                                                ? "bg-[#d6b46a]"
                                                : "bg-[var(--text-subtle)]/50"
                                        )}
                                      />
                                      <span>
                                        {rowDirty
                                          ? "Edited"
                                          : botReady
                                            ? "Detected"
                                            : entry.bot_exe.trim()
                                              ? "Not found"
                                              : "Empty"}
                                      </span>
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="text"
                                      value={entry.bot_exe}
                                      onChange={(e) =>
                                        updateGamePath(game.id, "bot_exe", e.target.value)
                                      }
                                      placeholder={
                                        DEFAULT_EXE_NAMES[game.id]?.bot_exe
                                          ? `Path to ${DEFAULT_EXE_NAMES[game.id]?.bot_exe}`
                                          : "Path to bot executable"
                                      }
                                      className="font-mono-tech h-8 flex-1 min-w-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none transition-colors duration-150 focus:border-[var(--border-strong)]"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleBrowseGameFolder(
                                          game.id,
                                          "bot_exe",
                                          entry.bot_exe,
                                          game.botName
                                        )
                                      }
                                      title="Pick folder containing the bot executable"
                                      className="btn-press inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                                    >
                                      <FolderOpen className="h-3 w-3" />
                                      <span className="hidden md:inline">Browse</span>
                                    </button>
                                    {entry.bot_exe && (
                                      <button
                                        type="button"
                                        onClick={() => updateGamePath(game.id, "bot_exe", "")}
                                        title="Clear bot executable path"
                                        aria-label={`Clear ${game.botName} executable path`}
                                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-transparent text-[var(--text-subtle)] transition-colors duration-150 hover:border-[var(--border-hairline)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                                      >
                                        <X className="h-3 w-3" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Quiet Per-Game Row Actions */}
                            {(rowDirty || hasAnyPath) && (
                              <div className="flex items-center justify-end gap-3 pt-0.5 text-[11px]">
                                {rowDirty && (
                                  <button
                                    type="button"
                                    onClick={() => resetGamePaths(game.id)}
                                    className="inline-flex items-center gap-1 text-[var(--text-muted)] transition-colors duration-150 hover:text-[var(--text-primary)]"
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                    <span>Reset {game.shortName}</span>
                                  </button>
                                )}
                                {hasAnyPath && (
                                  <button
                                    type="button"
                                    onClick={() => clearGamePaths(game.id)}
                                    className="inline-flex items-center gap-1 text-[var(--text-subtle)] transition-colors duration-150 hover:text-[var(--text-secondary)]"
                                  >
                                    <X className="h-3 w-3" />
                                    <span>Clear paths</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })
            )}
          </div>

          {/* Subtle Unsaved Footer Strip */}
          <AnimatePresence initial={false}>
            {dirty && (
              <motion.div
                key="dirty-bar"
                initial={animationsEnabled ? { opacity: 0, height: 0 } : false}
                animate={{
                  opacity: 1,
                  height: "auto",
                  transition: animationsEnabled
                    ? {
                        height: { duration: 0.2, ease: gentleEase },
                        opacity: { duration: 0.16, ease: gentleEase },
                      }
                    : { duration: 0 },
                }}
                exit={
                  animationsEnabled
                    ? {
                        opacity: 0,
                        height: 0,
                        transition: {
                          opacity: { duration: 0.12, ease: "easeOut" },
                          height: { duration: 0.18, ease: gentleEase },
                        },
                      }
                    : undefined
                }
                className="overflow-hidden"
              >
                <div className="relative z-10 flex items-center justify-between gap-3 border-t border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/55 px-5 py-2.5 text-[11.5px] text-[var(--text-muted)]">
                  <span className="inline-flex items-center gap-2">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#d6b46a]" />
                    <span>You have unsaved path changes</span>
                  </span>
                  <div className="flex items-center gap-3">
                    <motion.button
                      type="button"
                      whileTap={animationsEnabled ? { scale: 0.97 } : undefined}
                      onClick={handleDiscardChanges}
                      className="inline-flex items-center gap-1 text-[var(--text-muted)] transition-colors duration-150 hover:text-[var(--text-primary)]"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Discard</span>
                    </motion.button>
                    <motion.button
                      type="button"
                      disabled={saving}
                      whileTap={animationsEnabled && !saving ? { scale: 0.97 } : undefined}
                      onClick={handleSavePaths}
                      className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)] transition-colors duration-150 hover:text-[#e6ddd0] disabled:opacity-45"
                    >
                      <Save className="h-3 w-3" />
                      <span>{saving ? "Saving..." : "Save now"}</span>
                    </motion.button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>
      )}
    </div>
  );
}
