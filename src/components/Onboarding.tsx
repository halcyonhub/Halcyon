import { useEffect, useRef, useState } from "react";
import { Check, Clock, Power, Hand, AlertCircle, Terminal, Download, Gamepad2, ShieldCheck, FolderOpen } from "./icons";
import inteyvatImg from "../assets/inteyvat.webp";
import astralExpressImg from "../assets/astral-express.webp";
import bangbooImg from "../assets/bangboo.webp";
import endfieldImg from "../assets/endfield.webp";
import arknightsImg from "../assets/arknights.webp";
import nikkeImg from "../assets/nikke.webp";
import morimensImg from "../assets/morimens.webp";
import wuwaImg from "../assets/wuwa.webp";
import fgoImg from "../assets/fgo.webp";
import { AsciiHorizon } from "./AsciiHorizon";
import { BrailleArtCanvas } from "./BrailleArtCanvas";
import { ThinkingOrb } from "./ThinkingOrb";
import { HalcyonLogo } from "./HalcyonLogo";
import {
  SetupDeckCard,
  createInstallStages,
  formatClockTimestamp,
  useActivityDeck,
  type SetupDeckStage,
} from "./SetupDeckCard";
import { useVisualPrefs, type AppPreferences } from "../lib/preferences";
import {
  checkSystemDependencies,
  getAutostartStatus,
  installDependency,
  installHalcyon,
  onActivityProgress,
  pickFolder,
  scanEnvironment,
  setAutostart,
  setSchedule,
  setWorkspaceRoot,
  getSchedule,
  type ActivityProgressEvent,
  type AutostartStatus,
  type EnvironmentScan,
  type InstallStatus,
  type ScheduleInfo,
  type SystemSetupReport,
} from "../lib/tauri";
import { GAMES, GAME_LIST, cn, type GameId } from "../lib/utils";
import { toast } from "sonner";
import { InlineActivityBar, runTrackedActivity } from "../lib/activityToast";

import type { NotificationKind } from "./NotificationTray";

interface OnboardingProps {
  prefs?: AppPreferences;
  autostart?: AutostartStatus | null;
  installStatus?: InstallStatus | null;
  onApplyPrefs?: (patch: Partial<AppPreferences>) => void;
  onAutostartUpdated?: (next: AutostartStatus) => void;
  onScheduleUpdated?: (next: ScheduleInfo) => void;
  onComplete: (selectedGames: GameId[], handoffExe?: string | null) => void;
  onLogNotification?: (title: string, kind: NotificationKind, detail?: string) => void;
}

type Step = "welcome" | "location" | "games" | "verify" | "essentials" | "schedule";

function artForGame(id: GameId) {
  if (id === "GenshinImpact") return { src: inteyvatImg, motif: "genshin" as const, anchor: "bottom-right" as const };
  if (id === "StarRail") return { src: astralExpressImg, motif: "hsr" as const, anchor: "center" as const };
  if (id === "Endfield") return { src: endfieldImg, motif: "endfield" as const, anchor: "center" as const };
  if (id === "Arknights") return { src: arknightsImg, motif: "arknights" as const, anchor: "center" as const };
  if (id === "Nikke") return { src: nikkeImg, motif: "nikke" as const, anchor: "center" as const };
  if (id === "Morimens") return { src: morimensImg, motif: "morimens" as const, anchor: "center" as const };
  if (id === "WutheringWaves") return { src: wuwaImg, motif: "wuwa" as const, anchor: "center" as const };
  if (id === "FateGrandOrder") return { src: fgoImg, motif: "fgo" as const, anchor: "center" as const };
  return { src: bangbooImg, motif: "zzz" as const, anchor: "center" as const };
}

const STEP_ORDER: readonly Step[] = ["welcome", "location", "games", "verify", "essentials", "schedule"];

function OnboardingSwitch({
  checked,
  onToggle,
  label,
}: {
  checked: boolean;
  onToggle: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onToggle}
      className={cn(
        "btn-press group/sw relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150",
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

export function Onboarding({
  prefs,
  autostart,
  installStatus,
  onApplyPrefs,
  onAutostartUpdated,
  onScheduleUpdated,
  onComplete,
  onLogNotification,
}: OnboardingProps) {
  const { enableAnimations } = useVisualPrefs();
  const showInstallStep = Boolean(installStatus?.is_installer_launch);
  const [step, setStep] = useState<Step>("welcome");
  const stepDirRef = useRef<"forward" | "back" | "enter">("enter");
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const [exiting, setExiting] = useState(false);

  // Self-installer location state
  const [installDir, setInstallDir] = useState<string>(
    installStatus?.default_install_dir || "C:\\Halcyon"
  );
  const [optStartMenu, setOptStartMenu] = useState<boolean>(true);
  const [optDesktopShortcut, setOptDesktopShortcut] = useState<boolean>(true);
  const [optMigrateLegacy, setOptMigrateLegacy] = useState<boolean>(
    Boolean(installStatus?.legacy_workspace_dir)
  );
  const [installingApp, setInstallingApp] = useState<boolean>(false);
  const [installDeckStages, setInstallDeckStages] = useState<SetupDeckStage[]>([]);
  const [changingFolder, setChangingFolder] = useState<boolean>(false);
  const handoffExeRef = useRef<string | null>(null);
  const verifyStartRef = useRef<number>(Date.now());
  const installDeck = useActivityDeck(
    "halcyon:installer",
    installingApp,
    installDeckStages,
    setInstallDeckStages
  );

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, []);

  const initialAutostartRef = useRef<boolean | null>(
    autostart ? autostart.enabled : null
  );
  const [enableAutostart, setEnableAutostart] = useState<boolean>(true);
  const [optMinimizeToTray, setOptMinimizeToTray] = useState<boolean>(
    prefs?.minimizeToTrayOnClose ?? true
  );
  const [optLowerResources, setOptLowerResources] = useState<boolean>(
    prefs?.lowerResourceUsageDuringRun ?? true
  );
  const [optAutoCheckins, setOptAutoCheckins] = useState<boolean>(true);
  const [optCheckUpdates, setOptCheckUpdates] = useState<boolean>(
    prefs?.checkUpdatesOnLaunch ?? true
  );
  const [optSmartAlerts, setOptSmartAlerts] = useState<boolean>(true);

  const goToStep = (next: Step) => {
    const prevIdx = STEP_ORDER.indexOf(step);
    const nextIdx = STEP_ORDER.indexOf(next);
    if (step === "welcome" || next === "welcome") {
      stepDirRef.current = "enter";
    } else {
      stepDirRef.current = nextIdx >= prevIdx ? "forward" : "back";
    }
    setStep(next);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  };
  const [scan, setScan] = useState<EnvironmentScan | null>(null);
  const [selected, setSelected] = useState<Record<GameId, boolean>>({
    GenshinImpact: true,
    StarRail: true,
    ZenlessZoneZero: true,
    Endfield: true,
    Arknights: true,
    Nikke: true,
    Morimens: true,
    WutheringWaves: true,
    FateGrandOrder: true,
  });
  const [verifiedCount, setVerifiedCount] = useState(0);
  const [scheduleMode, setScheduleMode] = useState<"daily" | "logon" | "manual">("daily");
  const [scheduleTime, setScheduleTime] = useState("04:00");
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [depsReport, setDepsReport] = useState<SystemSetupReport | null>(null);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [pkgDeckStages, setPkgDeckStages] = useState<SetupDeckStage[]>([]);
  const [pkgPipelineState, setPkgPipelineState] = useState<
    "idle" | "checking" | "downloading" | "error" | "done"
  >("idle");
  const [pkgFailedId, setPkgFailedId] = useState<string | null>(null);
  const [pkgRunNonce, setPkgRunNonce] = useState(0);
  const pkgSkipRef = useRef(false);
  const pkgQueueRef = useRef<
    Array<{
      id: string;
      label: string;
      accent: string;
      icon: SetupDeckStage["icon"];
    }>
  >([]);

  const botDepIdForGame = (id: GameId): string | null => {
    switch (id) {
      case "GenshinImpact":
        return "bot_bettergi";
      case "StarRail":
        return "bot_march7th";
      case "ZenlessZoneZero":
        return "bot_onedragon";
      case "Endfield":
        return "bot_maaend";
      case "Arknights":
        return "bot_maa";
      case "Nikke":
        return "bot_nkas";
      case "FateGrandOrder":
        return "bot_maafgo";
      case "Morimens":
      case "WutheringWaves":
        return null;
    }
  };

  const handleInstallItem = async (depId: string, label: string, accent?: string) => {
    setInstallingId(depId);
    try {
      await runTrackedActivity({
        key: depId,
        title: `Installing ${label}`,
        initialMessage: "Preparing installation…",
        accent,
        run: () => installDependency(depId),
      });
      const [freshScan, freshDeps] = await Promise.all([
        scanEnvironment(),
        checkSystemDependencies(),
      ]);
      setScan(freshScan);
      setDepsReport(freshDeps);
    } catch {
      // Error toast already shown by runTrackedActivity
    } finally {
      setInstallingId(null);
    }
  };

  useEffect(() => {
    let active = true;
    scanEnvironment()
      .then((res) => {
        if (!active) return;
        setScan(res);
        const nextSel: Record<GameId, boolean> = {
          GenshinImpact: false,
          StarRail: false,
          ZenlessZoneZero: false,
          Endfield: false,
          Arknights: false,
          Nikke: false,
          Morimens: false,
          WutheringWaves: false,
          FateGrandOrder: false,
        };
        for (const g of res.games) {
          nextSel[g.id] = g.game_detected || g.bot_detected;
        }
        if (!Object.values(nextSel).some(Boolean)) {
          nextSel.GenshinImpact = true;
          nextSel.StarRail = true;
          nextSel.ZenlessZoneZero = true;
          nextSel.Endfield = true;
          nextSel.Arknights = true;
          nextSel.Nikke = true;
          nextSel.Morimens = true;
          nextSel.WutheringWaves = true;
          nextSel.FateGrandOrder = true;
        }
        setSelected(nextSel);
      })
      .catch(() => {});

    getSchedule()
      .then((sched) => {
        if (!active) return;
        setScheduleMode(sched.mode);
        if (sched.time) setScheduleTime(sched.time);
      })
      .catch(() => {});

    checkSystemDependencies()
      .then((rep) => {
        if (active) setDepsReport(rep);
      })
      .catch(() => {});

    getAutostartStatus()
      .then((st) => {
        if (!active) return;
        initialAutostartRef.current = st.enabled;
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const selectedIds = GAME_LIST.map((g) => g.id).filter((id) => selected[id]);
  const hasAutomatedGame = selectedIds.some((id) => !GAMES[id].launcherOnly);
  const totalChecks = selectedIds.length + (hasAutomatedGame ? 1 : 0); // games/bots + runner script

  const formatDownloadTelemetry = (ev: ActivityProgressEvent): string => {
    const fmtMb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    if (ev.downloaded_bytes > 0 && ev.total_bytes && ev.total_bytes > 0) {
      const speed =
        ev.speed_bps > 0 ? ` · ${fmtMb(ev.speed_bps)}/s` : "";
      return `${ev.stage === "extracting" ? "Extracting" : "Downloading"} · ${fmtMb(
        ev.downloaded_bytes
      )} / ${fmtMb(ev.total_bytes)}${speed}`;
    }
    if (ev.downloaded_bytes > 0) {
      const speed =
        ev.speed_bps > 0 ? ` · ${fmtMb(ev.speed_bps)}/s` : "";
      return `Downloading · ${fmtMb(ev.downloaded_bytes)}${speed}`;
    }
    return ev.message || "Working…";
  };

  useEffect(() => {
    if (step !== "verify") return;
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    pkgSkipRef.current = false;
    setPkgFailedId(null);
    setVerifiedCount(0);
    setPkgPipelineState("checking");
    verifyStartRef.current = Date.now();

    const timers: number[] = [];

    const runVerificationTick = () => {
      for (let idx = 0; idx < totalChecks; idx++) {
        const t = window.setTimeout(() => {
          if (!cancelled) setVerifiedCount(idx + 1);
        }, 140 + idx * 110);
        timers.push(t);
      }
    };

    const runPackagePipeline = async () => {
      let freshScan = scan;
      let freshDeps = depsReport;
      try {
        const [s, d] = await Promise.all([
          scanEnvironment(),
          checkSystemDependencies(),
        ]);
        if (cancelled) return;
        freshScan = s;
        freshDeps = d;
        setScan(s);
        setDepsReport(d);
      } catch {
        // Fall back to existing state if probe fails
      }

      if (cancelled) return;

      // Build ordered list of missing required packages for the chosen games
      const depById = new Map((freshDeps?.items ?? []).map((item) => [item.id, item]));
      const queue: Array<{
        id: string;
        label: string;
        accent: string;
        icon: SetupDeckStage["icon"];
      }> = [];

      if (hasAutomatedGame) {
        const wsDep = depById.get("automation_workspace");
        if (wsDep && !wsDep.installed && wsDep.installable) {
          queue.push({
            id: "automation_workspace",
            label: "Workspace scaffold",
            accent: "#7e97b8",
            icon: "prepare",
          });
        }
        const sevenZip = depById.get("7zip");
        if (sevenZip && !sevenZip.installed && sevenZip.installable) {
          queue.push({
            id: "7zip",
            label: "7-Zip",
            accent: "#d6b46a",
            icon: "install",
          });
        }
        if (selectedIds.includes("ZenlessZoneZero")) {
          const gitDep = depById.get("git");
          if (gitDep && !gitDep.installed && gitDep.installable) {
            queue.push({
              id: "git",
              label: "Git",
              accent: "#c9889e",
              icon: "install",
            });
          }
        }
        if (
          selectedIds.includes("ZenlessZoneZero") ||
          selectedIds.includes("Nikke")
        ) {
          const pyDep = depById.get("python");
          if (pyDep && !pyDep.installed && pyDep.installable) {
            queue.push({
              id: "python",
              label: "Python 3",
              accent: "#7e97b8",
              icon: "install",
            });
          }
        }
        for (const id of selectedIds) {
          const meta = GAMES[id];
          if (meta.launcherOnly) continue;
          const depId = botDepIdForGame(id);
          if (!depId) continue;
          const probe = freshScan?.games.find((g) => g.id === id);
          const depItem = depById.get(depId);
          const alreadyInstalled = Boolean(probe?.bot_detected || depItem?.installed);
          if (!alreadyInstalled) {
            queue.push({
              id: depId,
              label: meta.botName,
              accent: meta.accent,
              icon: "install",
            });
          }
        }
      }

      pkgQueueRef.current = queue;

      if (queue.length === 0) {
        // Everything for selected games is already installed -> quick verification deck
        setPkgDeckStages([]);
        setPkgPipelineState("done");
        runVerificationTick();
        return;
      }

      // Build 3D SetupDeck stages for all missing required packages + terminal Ready summary card
      const startNow = Date.now();
      const initStages: SetupDeckStage[] = [
        ...queue.map((pkg, idx) => ({
          id: pkg.id,
          label: `Installing ${pkg.label}`,
          accent: pkg.accent,
          icon: pkg.icon,
          status: (idx === 0 ? "active" : "pending") as SetupDeckStage["status"],
          startedAtMs: idx === 0 ? startNow : undefined,
          progress: null,
          logLine: idx === 0 ? `Fetching latest ${pkg.label} release…` : undefined,
          timestamp: idx === 0 ? formatClockTimestamp() : undefined,
        })),
        {
          id: "done",
          label: "Ready",
          accent: "#82be90",
          icon: "done",
          status: "pending",
        },
      ];
      setPkgDeckStages(initStages);
      setPkgPipelineState("downloading");
      setVerifiedCount(totalChecks);

      let currentActiveId = queue[0].id;
      try {
        unlisten = await onActivityProgress((ev) => {
          if (cancelled || ev.key !== currentActiveId) return;
          const ts = formatClockTimestamp();
          const line = formatDownloadTelemetry(ev);
          const pct =
            typeof ev.percent === "number" && Number.isFinite(ev.percent)
              ? Math.max(0, Math.min(100, ev.percent))
              : null;
          setPkgDeckStages((prev) =>
            prev.map((s) =>
              s.id === ev.key && s.status === "active"
                ? {
                    ...s,
                    progress: pct !== null ? pct : s.progress,
                    logLine: line,
                    timestamp: ts,
                  }
                : s
            )
          );
        });
      } catch {
        // Live progress listener unavailable; deck falls back to smooth sweep
      }

      let installedCount = 0;
      for (let idx = 0; idx < queue.length; idx++) {
        if (cancelled || pkgSkipRef.current) break;
        const pkg = queue[idx];
        currentActiveId = pkg.id;
        setInstallingId(pkg.id);
        const stageStart = Date.now();
        const tsStart = formatClockTimestamp();

        setPkgDeckStages((prev) =>
          prev.map((s, sIdx) => {
            if (sIdx < idx && s.status !== "done") {
              return { ...s, status: "done", progress: 100 };
            }
            if (s.id === pkg.id) {
              return {
                ...s,
                status: "active",
                startedAtMs: stageStart,
                progress: null,
                logLine: `Downloading ${pkg.label}…`,
                timestamp: tsStart,
              };
            }
            return s;
          })
        );

        try {
          await installDependency(pkg.id);
          if (cancelled) return;
          installedCount += 1;
          const elapsedSec = Math.max(0.2, (Date.now() - stageStart) / 1000);
          const tsDone = formatClockTimestamp();
          setPkgDeckStages((prev) =>
            prev.map((s) =>
              s.id === pkg.id
                ? {
                    ...s,
                    status: "done",
                    durationSec: elapsedSec,
                    progress: 100,
                    logLine: `${pkg.label} installed`,
                    timestamp: tsDone,
                  }
                : s
            )
          );

          // Live-refresh detection grid so the bot badge flips to Ready immediately
          try {
            const [s, d] = await Promise.all([
              scanEnvironment(),
              checkSystemDependencies(),
            ]);
            if (!cancelled) {
              setScan(s);
              setDepsReport(d);
            }
          } catch {
            // Non-fatal
          }
        } catch (err) {
          if (cancelled) return;
          const msg = err instanceof Error ? err.message : String(err);
          const tsErr = formatClockTimestamp();
          setPkgFailedId(pkg.id);
          setPkgPipelineState("error");
          setInstallingId(null);
          setPkgDeckStages((prev) =>
            prev.map((s) =>
              s.id === pkg.id
                ? {
                    ...s,
                    status: "error",
                    durationSec: Math.max(0.2, (Date.now() - stageStart) / 1000),
                    logLine: msg,
                    timestamp: tsErr,
                  }
                : s
            )
          );
          return;
        }
      }

      if (cancelled) return;
      setInstallingId(null);

      if (pkgSkipRef.current) {
        setPkgPipelineState("done");
        return;
      }

      const tsFinal = formatClockTimestamp();
      setPkgDeckStages((prev) =>
        prev.map((s) =>
          s.id === "done"
            ? {
                ...s,
                status: "done",
                progress: 100,
                logLine: `Installed ${installedCount} required package${
                  installedCount === 1 ? "" : "s"
                } in ${freshScan?.automation_root || installDir}`,
                timestamp: tsFinal,
              }
            : s.status !== "done"
            ? { ...s, status: "done", progress: 100 }
            : s
        )
      );
      setPkgPipelineState("done");
    };

    runPackagePipeline();

    return () => {
      cancelled = true;
      timers.forEach((t) => window.clearTimeout(t));
      if (unlisten) unlisten();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, pkgRunNonce]);

  const toggleGame = (id: GameId) => {
    setSelected((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const allSelected = selectedIds.length === GAME_LIST.length;
  const toggleAllGames = () => {
    const nextVal = !allSelected;
    setSelected({
      GenshinImpact: nextVal,
      StarRail: nextVal,
      ZenlessZoneZero: nextVal,
      Endfield: nextVal,
      Arknights: nextVal,
      Nikke: nextVal,
      Morimens: nextVal,
      WutheringWaves: nextVal,
      FateGrandOrder: nextVal,
    });
  };

  const handleFinish = async () => {
    setSavingSchedule(true);

    // Apply chosen essential preferences immediately
    onApplyPrefs?.({
      minimizeToTrayOnClose: optMinimizeToTray,
      lowerResourceUsageDuringRun: optLowerResources,
      autoClaimDailyCheckins: optAutoCheckins,
      checkUpdatesOnLaunch: optCheckUpdates,
      staminaAlertsEnabled: optSmartAlerts,
      endgameAlertsEnabled: optSmartAlerts,
    });

    // Apply Windows startup registration when it changed from current system state
    if (
      initialAutostartRef.current === null
        ? enableAutostart
        : enableAutostart !== initialAutostartRef.current
    ) {
      try {
        const updatedAuto = await setAutostart(enableAutostart);
        onAutostartUpdated?.(updatedAuto);
      } catch (err) {
        const raw =
          typeof err === "string"
            ? err.trim()
            : err instanceof Error
            ? err.message.trim()
            : "";
        const msg =
          "Could not update Windows startup setting. You can enable it anytime in Settings → Behavior.";
        toast.warning("Saved locally · Autostart not updated", {
          description: msg,
        });
        onLogNotification?.("Autostart not updated", "warning", raw || msg);
      }
    }

    try {
      const updatedSched = await setSchedule(scheduleMode, scheduleTime);
      onScheduleUpdated?.(updatedSched);
      toast.success(
        scheduleMode === "daily"
          ? `Scheduled daily at ${scheduleTime}`
          : scheduleMode === "logon"
          ? "Scheduled to run at sign-in"
          : "Set to manual runs"
      );
    } catch (err) {
      const raw =
        typeof err === "string"
          ? err.trim()
          : err instanceof Error
          ? err.message.trim()
          : "";
      const lower = raw.toLowerCase();
      const isPermissionError =
        lower.includes("access is denied") ||
        lower.includes("permissiondenied") ||
        lower.includes("0x80070005") ||
        lower.includes("administrator") ||
        lower.includes("uac") ||
        lower.includes("cancelled") ||
        lower.includes("canceled");

      if (isPermissionError) {
        const msg =
          "Windows denied Task Scheduler access. Run Halcyon as administrator to register the scheduled task.";
        toast.warning("Saved locally · Schedule not updated", {
          description: msg,
        });
        onLogNotification?.("Schedule not updated", "warning", msg);
      } else {
        const isRawPsDump =
          !raw ||
          raw.includes("CategoryInfo") ||
          raw.includes("FullyQualifiedErrorId") ||
          raw.includes("At line:") ||
          raw.includes("~~~~");
        const firstLine =
          raw
            .split(/\r?\n/)
            .map((l) => l.trim())
            .find((l) => l.length > 0 && !l.startsWith("~") && !l.startsWith("+")) ?? "";
        const summary = isRawPsDump
          ? "Could not register the Windows scheduled task. You can retry anytime in Settings."
          : firstLine;

        toast.warning("Saved locally · Schedule not updated", {
          description: summary,
          action: raw
            ? {
                label: "Copy details",
                onClick: () => {
                  navigator.clipboard.writeText(raw).catch(() => {});
                },
              }
            : undefined,
        });
        onLogNotification?.("Schedule update failed", "warning", raw || summary);
      }
    } finally {
      setSavingSchedule(false);
      const finalGames: GameId[] =
        selectedIds.length > 0 ? selectedIds : ["GenshinImpact"];
      const handoffExe = handoffExeRef.current;
      if (enableAnimations && !handoffExe) {
        setExiting(true);
        if (exitTimerRef.current !== null) {
          window.clearTimeout(exitTimerRef.current);
        }
        exitTimerRef.current = window.setTimeout(() => {
          exitTimerRef.current = null;
          onComplete(finalGames, handoffExe);
        }, 340);
      } else {
        onComplete(finalGames, handoffExe);
      }
    }
  };

  const handleBrowseInstallDir = async () => {
    try {
      const picked = await pickFolder("Choose Halcyon folder", installDir);
      if (picked) {
        setInstallDir(picked);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleInstallAndContinue = async () => {
    const legacyWs = installStatus?.legacy_workspace_dir;
    const shouldMigrate =
      Boolean(legacyWs) &&
      optMigrateLegacy &&
      installDir.trim().toLowerCase() !== (legacyWs ?? "").trim().toLowerCase();
    setInstallDeckStages(createInstallStages(shouldMigrate));
    setInstallingApp(true);
    try {
      const res = await installHalcyon({
        install_dir: installDir,
        create_start_menu: optStartMenu,
        create_desktop_shortcut: optDesktopShortcut,
        migrate_legacy_workspace: shouldMigrate,
        cleanup_legacy_app: true,
      });
      if (res.needs_handoff) {
        handoffExeRef.current = res.installed_exe;
      }
      installDeck.markAllDone(res.message);
      const [freshScan, freshDeps] = await Promise.all([
        scanEnvironment(),
        checkSystemDependencies(),
      ]);
      setScan(freshScan);
      setDepsReport(freshDeps);
      toast.success(res.message);
      await new Promise((r) => window.setTimeout(r, 420));
      goToStep("games");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      installDeck.markError(msg);
      toast.error(msg);
    } finally {
      setInstallingApp(false);
    }
  };

  const handleChangeWorkspaceFolder = async () => {
    setChangingFolder(true);
    try {
      const picked = await pickFolder("Choose Halcyon workspace folder", automationRoot);
      if (!picked) return;
      await setWorkspaceRoot(picked, true);
      const [freshScan, freshDeps] = await Promise.all([
        scanEnvironment(),
        checkSystemDependencies(),
      ]);
      setScan(freshScan);
      setDepsReport(freshDeps);
      setVerifiedCount(0);
      toast.success(`Workspace set to ${picked}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setChangingFolder(false);
    }
  };

  const stepAnimClass =
    stepDirRef.current === "forward"
      ? "animate-tab-enter-right"
      : stepDirRef.current === "back"
      ? "animate-tab-enter-left"
      : "animate-panel-enter";

  const automationRoot = scan?.automation_root ?? "C:\\Halcyon";
  const visibleSteps: readonly Step[] = showInstallStep
    ? ["location", "games", "verify", "essentials", "schedule"]
    : ["games", "verify", "essentials", "schedule"];

  return (
    <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden bg-[var(--bg-canvas)]">
      {/* Persistent Bayer-dithered Halcyon celestial horizon across all onboarding steps */}
      <AsciiHorizon
        phase={exiting ? "exiting" : step === "welcome" ? "welcome" : "steps"}
        className={cn(
          "absolute inset-0 h-full w-full pointer-events-none transition-opacity duration-500",
          exiting ? "opacity-0" : step === "welcome" ? "opacity-100" : "opacity-45"
        )}
      />

      {/* Scroll-safe foreground stage so steps center when fitting and scroll cleanly on compact windows */}
      <div
        ref={scrollRef}
        className="relative z-10 flex flex-1 min-h-0 w-full flex-col items-center overflow-y-auto px-6 py-6"
      >
        {step === "welcome" ? (
          <div
            className={cn(
              "my-auto flex flex-col items-center text-center pb-24 sm:pb-36 transition-opacity duration-300",
              exiting ? "opacity-0" : "opacity-100"
            )}
          >
            <div
              className="welcome-stagger mb-5"
              style={{ "--stagger": "70ms" } as React.CSSProperties}
            >
              <HalcyonLogo size={54} className="drop-shadow-lg" />
            </div>

            <h1
              className="welcome-stagger font-brand text-[44px] font-bold tracking-[-0.03em] text-[var(--text-primary)] leading-[1.06]"
              style={{ "--stagger": "150ms" } as React.CSSProperties}
            >
              Halcyon
            </h1>
            <p
              className="welcome-stagger mt-3 max-w-[400px] text-[14.5px] leading-relaxed text-[var(--text-muted)]"
              style={{ "--stagger": "225ms" } as React.CSSProperties}
            >
              Your central hub for gacha automation.
            </p>

            <div
              className="welcome-stagger glow-cta-wrap mt-7"
              style={{ "--stagger": "310ms" } as React.CSSProperties}
            >
              <button
                type="button"
                onClick={() => goToStep(showInstallStep ? "location" : "games")}
                className="btn-press inline-flex h-10 items-center justify-center rounded-[9.5px] bg-[var(--bg-surface)] px-6 text-[13.5px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_rgba(255,248,235,0.08)] hover:bg-[var(--bg-hover)]"
              >
                Get started
              </button>
            </div>
          </div>
        ) : (
          <div
            className={cn(
              "my-auto flex w-full flex-col items-center transition-[opacity,transform] duration-300 ease-[var(--ease-out)]",
              exiting ? "opacity-0 scale-[0.985] translate-y-2" : "opacity-100"
            )}
          >
            {/* Step indicator */}
            <div className="mb-5 flex items-center gap-2">
              {visibleSteps.map((s) => {
                const stepIdx = STEP_ORDER.indexOf(step);
                const pillIdx = STEP_ORDER.indexOf(s);
                const isCurrent = s === step;
                const isDone = pillIdx < stepIdx;
                return (
                  <button
                    key={s}
                    type="button"
                    disabled={!isDone}
                    onClick={() => isDone && goToStep(s)}
                    aria-label={`Step: ${s}`}
                    className={cn(
                      "h-1.5 rounded-full transition-[width,background-color] duration-200",
                      isCurrent
                        ? "w-7 bg-[var(--text-primary)] cursor-default"
                        : isDone
                        ? "w-3 bg-[var(--text-subtle)]/80 hover:bg-[var(--text-secondary)] cursor-pointer"
                        : "w-3 bg-[var(--border-strong)] cursor-default"
                    )}
                  />
                );
              })}
            </div>

            {step === "location" && (
              <div key="location" className={cn("w-full max-w-[680px]", stepAnimClass)}>
                <div>
                  <h2 className="text-[22px] sm:text-[24px] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
                    Choose your Halcyon folder
                  </h2>
                  <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                    Halcyon installs into one unified folder along with your bots, runner script, logs, and screenshots.
                  </p>
                </div>

                {installingApp && installDeckStages.length > 0 ? (
                  <div className="mt-5">
                    <SetupDeckCard stages={installDeckStages} />
                  </div>
                ) : (
                <div className="surface-card mt-5 overflow-hidden rounded-2xl divide-y divide-[var(--border-hairline)]">
                  <div className="px-5 py-4 space-y-2.5">
                    <label className="block text-[12px] font-medium text-[var(--text-secondary)]">
                      Install &amp; workspace folder
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={installDir}
                        onChange={(e) => setInstallDir(e.target.value)}
                        placeholder="C:\Halcyon"
                        className="font-mono-tech h-9.5 flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12.5px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
                      />
                      <button
                        type="button"
                        onClick={handleBrowseInstallDir}
                        className="btn-press inline-flex h-9.5 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        <span>Browse…</span>
                      </button>
                    </div>
                    <p className="text-[11.5px] leading-relaxed text-[var(--text-subtle)]">
                      Creates <span className="font-mono-tech">Halcyon.exe</span>, <span className="font-mono-tech">bots\</span>, <span className="font-mono-tech">logs\</span>, and <span className="font-mono-tech">screenshots\</span> here. Preferences and account tokens stay safely in <span className="font-mono-tech">%APPDATA%\Halcyon</span>.
                    </p>
                  </div>

                  {installStatus?.legacy_workspace_dir &&
                    installDir.trim().toLowerCase() !==
                      installStatus.legacy_workspace_dir.trim().toLowerCase() && (
                      <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium text-[var(--text-primary)]">
                            Migrate existing {installStatus.legacy_workspace_dir} folder
                          </div>
                          <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                            Moves your existing bots, logs, screenshots, and schedules into {installDir || "your chosen folder"}.
                          </div>
                        </div>
                        <OnboardingSwitch
                          checked={optMigrateLegacy}
                          onToggle={() => setOptMigrateLegacy((v) => !v)}
                          label="Migrate existing Automation folder"
                        />
                      </div>
                    )}

                  <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[var(--text-primary)]">
                        Add Start Menu shortcut
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                        Launch Halcyon from Windows Search and Start Menu.
                      </div>
                    </div>
                    <OnboardingSwitch
                      checked={optStartMenu}
                      onToggle={() => setOptStartMenu((v) => !v)}
                      label="Add Start Menu shortcut"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[var(--text-primary)]">
                        Create Desktop shortcut
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                        Places a Halcyon icon on your Desktop.
                      </div>
                    </div>
                    <OnboardingSwitch
                      checked={optDesktopShortcut}
                      onToggle={() => setOptDesktopShortcut((v) => !v)}
                      label="Create Desktop shortcut"
                    />
                  </div>
                </div>
                )}

                <div className="mt-5 flex items-center justify-between">
                  <button
                    type="button"
                    disabled={installingApp}
                    onClick={() => goToStep("welcome")}
                    className="btn-press inline-flex h-9 items-center rounded-lg border border-[var(--border-strong)]/65 bg-[var(--bg-canvas)]/84 backdrop-blur-sm px-3.5 text-[13px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)]/92 hover:text-[var(--text-primary)] disabled:opacity-40"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={installingApp || !installDir.trim()}
                    onClick={handleInstallAndContinue}
                    className="btn-press btn-tactile inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[13px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{installingApp ? "Installing..." : "Install & continue"}</span>
                  </button>
                </div>
              </div>
            )}

            {step === "games" && (
              <div key="games" className={cn("w-full max-w-[920px]", stepAnimClass)}>
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 className="text-[22px] sm:text-[24px] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
                      Choose your games
                    </h2>
                    <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                      Selected games appear in your sidebar and overview; required bots and tools will download automatically next.
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono-tech tabular-nums-ui text-[11.5px] text-[var(--text-subtle)]">
                      {selectedIds.length} of {GAME_LIST.length} selected
                    </span>
                    <button
                      type="button"
                      onClick={toggleAllGames}
                      className="btn-press rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)]/85 px-2.5 py-1 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                    >
                      {allSelected ? "Clear all" : "Select all"}
                    </button>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {GAME_LIST.map((game) => {
                    const probe = scan?.games.find((g) => g.id === game.id);
                    const isSelected = selected[game.id];
                    const art = artForGame(game.id);

                    return (
                      <button
                        key={game.id}
                        type="button"
                        onClick={() => toggleGame(game.id)}
                        className={cn(
                          "btn-press surface-card card-interactive group relative flex flex-col items-start justify-between overflow-hidden rounded-2xl p-3.5 text-left min-h-[146px]",
                          isSelected
                            ? "border-[var(--border-strong)] bg-[var(--bg-surface)]/96 ring-1 ring-inset ring-[rgba(236,231,223,0.12)]"
                            : "bg-[var(--bg-surface)]/78 opacity-75 hover:opacity-100"
                        )}
                      >
                        {/* Braille art preview inside each game tile */}
                        <div
                          className={cn(
                            "pointer-events-none absolute inset-y-0 right-0 w-[72%] transition-opacity duration-200",
                            isSelected ? "opacity-70 group-hover:opacity-90" : "opacity-30 group-hover:opacity-60"
                          )}
                          style={{
                            maskImage:
                              "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.4) 35%, black 80%)",
                            WebkitMaskImage:
                              "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.4) 35%, black 80%)",
                          }}
                        >
                          <BrailleArtCanvas
                            imageSrc={art.src}
                            motif={art.motif}
                            anchor={art.anchor}
                            density="card"
                            className="h-full w-full"
                          />
                        </div>

                        <div className="relative z-10 w-full flex items-center justify-between gap-2">
                          <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/90 px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{ backgroundColor: game.accent }}
                            />
                            <span className="truncate">{game.botName}</span>
                          </span>
                          <span
                            className={cn(
                              "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors duration-150",
                              isSelected
                                ? "border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]"
                                : "border-[var(--border-strong)] bg-[var(--bg-canvas)]/70 text-transparent"
                            )}
                          >
                            <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                          </span>
                        </div>

                        <div className="relative z-10 mt-3.5">
                          <div className="text-[14px] font-medium text-[var(--text-primary)] leading-snug">
                            {game.name}
                          </div>
                          <div className="mt-1 text-[11.5px] leading-snug text-[var(--text-muted)] line-clamp-2 max-w-[190px]">
                            {game.tagline}
                          </div>
                        </div>

                        <div className="relative z-10 mt-3">
                          {probe?.game_detected ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#82be90]/25 bg-[#82be90]/10 px-2 py-0.5 text-[10.5px] text-[#82be90]">
                              <span className="h-1.5 w-1.5 rounded-full bg-[#82be90]" />
                              Detected on PC
                            </span>
                          ) : (
                            <span className="text-[10.5px] text-[var(--text-subtle)]">
                              Not found locally
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-5 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => goToStep(showInstallStep ? "location" : "welcome")}
                    className="btn-press inline-flex h-9 items-center rounded-lg border border-[var(--border-strong)]/65 bg-[var(--bg-canvas)]/84 backdrop-blur-sm px-3.5 text-[13px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)]/92 hover:text-[var(--text-primary)]"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={selectedIds.length === 0}
                    onClick={() => goToStep("verify")}
                    className="btn-press btn-tactile inline-flex h-9 items-center rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[13px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
                  >
                    Continue
                  </button>
                </div>
              </div>
            )}

            {step === "verify" && (
              <div key="verify" className={cn("w-full max-w-[920px]", stepAnimClass)}>
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <h2 className="text-[22px] sm:text-[24px] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
                      {pkgDeckStages.length > 0 && pkgPipelineState === "downloading"
                        ? "Installing required packages"
                        : pkgDeckStages.length > 0 && pkgPipelineState === "error"
                        ? "Package installation paused"
                        : "Checking your setup"}
                    </h2>
                    <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                      {pkgDeckStages.length > 0 && pkgPipelineState === "downloading"
                        ? "Downloading missing tools and bots for your selected games into "
                        : "Verifying detected games, bots, and runner script in "}
                      <span className="font-mono-tech text-[var(--text-secondary)]">
                        {automationRoot}
                      </span>
                      .
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    {!showInstallStep && pkgPipelineState !== "downloading" && (
                      <button
                        type="button"
                        disabled={changingFolder}
                        onClick={handleChangeWorkspaceFolder}
                        className="btn-press inline-flex h-7.5 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                      >
                        <FolderOpen className="h-3 w-3" />
                        <span>{changingFolder ? "Updating..." : "Change folder…"}</span>
                      </button>
                    )}
                    <span className="font-mono-tech tabular-nums-ui text-[12px] text-[var(--text-secondary)]">
                      {pkgDeckStages.length > 0
                        ? `${
                            pkgDeckStages.filter(
                              (s) => s.id !== "done" && s.status === "done"
                            ).length
                          }/${Math.max(1, pkgDeckStages.length - 1)} packages`
                        : `${Math.min(verifiedCount, totalChecks)}/${totalChecks} verified`}
                    </span>
                  </div>
                </div>

                {/* Deployment-deck style download / verification progress */}
                {pkgDeckStages.length > 0 ? (
                  <div className="mt-4">
                    <SetupDeckCard stages={pkgDeckStages} className="mx-auto" />
                  </div>
                ) : (() => {
                  const pct =
                    totalChecks > 0
                      ? Math.round(
                          (Math.min(verifiedCount, totalChecks) / totalChecks) * 100
                        )
                      : 100;
                  const allDone =
                    pkgPipelineState !== "checking" && verifiedCount >= totalChecks;
                  const currentId = selectedIds[Math.min(verifiedCount, Math.max(0, selectedIds.length - 1))];
                  const currentMeta = currentId ? GAMES[currentId] : null;
                  const elapsedTotal = Math.max(
                    0.4,
                    (Date.now() - verifyStartRef.current) / 1000
                  );
                  const verifyStages: SetupDeckStage[] = [
                    {
                      id: "scan",
                      label: "Scanning",
                      accent: "#7e97b8",
                      icon: "prepare",
                      status:
                        pkgPipelineState !== "checking" && verifiedCount > 0
                          ? "done"
                          : "active",
                      durationSec: 0.3,
                      startedAtMs: verifyStartRef.current,
                      progress: verifiedCount > 0 ? 100 : null,
                      logLine: `Inspecting ${automationRoot}…`,
                      timestamp: formatClockTimestamp(),
                    },
                    {
                      id: "games",
                      label: "Verifying",
                      accent: currentMeta?.accent || "#d6b46a",
                      icon: "verify",
                      status: allDone
                        ? "done"
                        : verifiedCount > 0
                        ? "active"
                        : "pending",
                      startedAtMs: verifyStartRef.current,
                      durationSec: Math.max(0.3, elapsedTotal - 0.3),
                      progress: pct,
                      logLine: currentMeta
                        ? `Checking ${currentMeta.launcherOnly ? currentMeta.name : currentMeta.botName} (${Math.min(verifiedCount, totalChecks)}/${totalChecks})…`
                        : "Verifying runner script…",
                      timestamp: formatClockTimestamp(),
                    },
                    {
                      id: "done",
                      label: "Verified",
                      accent: "#82be90",
                      icon: "done",
                      status: allDone ? "done" : "pending",
                      durationSec: elapsedTotal,
                      progress: allDone ? 100 : 0,
                      logLine: `${Math.min(verifiedCount, totalChecks)}/${totalChecks} checks complete in ${automationRoot}`,
                      timestamp: formatClockTimestamp(),
                    },
                  ];
                  return (
                    <div className="mt-4">
                      <SetupDeckCard stages={verifyStages} compact className="mx-auto" />
                    </div>
                  );
                })()}

                <div className="surface-card mt-4 overflow-hidden rounded-2xl">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-[var(--border-hairline)]">
                    {selectedIds.map((id, idx) => {
                      const meta = GAMES[id];
                      const probe = scan?.games.find((g) => g.id === id);
                      const checked = idx < verifiedCount;
                      const depId = botDepIdForGame(id);
                      const isLauncherOnly = Boolean(meta.launcherOnly);
                      const ok = isLauncherOnly
                        ? Boolean(probe?.game_detected)
                        : Boolean(probe?.bot_detected);
                      const subtitlePath = isLauncherOnly
                        ? probe?.game_exe || meta.tagline
                        : probe?.bot_exe;
                      const spanLastSolo =
                        !hasAutomatedGame &&
                        selectedIds.length % 2 === 1 &&
                        idx === selectedIds.length - 1;

                      return (
                        <div
                          key={id}
                          className={cn(
                            "flex flex-col gap-2.5 bg-[var(--bg-surface)] px-4 py-3",
                            spanLastSolo ? "md:col-span-2" : ""
                          )}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <span
                                className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: meta.accent }}
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                                    {isLauncherOnly ? meta.name : meta.botName}
                                  </span>
                                  <span className="text-[11.5px] text-[var(--text-subtle)] truncate">
                                    {isLauncherOnly ? "Launcher only" : meta.shortName}
                                  </span>
                                </div>
                                {subtitlePath && (
                                  <div className="font-mono-tech mt-0.5 text-[10.5px] text-[var(--text-subtle)] truncate">
                                    {subtitlePath}
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 text-[12px] shrink-0">
                              {!checked ? (
                                <>
                                  <ThinkingOrb variant="matrix" color={meta.accent} size="sm" />
                                  <span className="text-[var(--text-muted)] text-[11.5px]">Checking</span>
                                </>
                              ) : ok ? (
                                <span className="inline-flex items-center gap-1 rounded-full border border-[#82be90]/25 bg-[#82be90]/10 px-2.5 py-0.5 text-[11px] text-[#82be90]">
                                  <Check className="h-3 w-3" />
                                  {isLauncherOnly ? "Launcher ready" : "Ready"}
                                </span>
                              ) : isLauncherOnly ? (
                                <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[11px] text-[var(--text-muted)]">
                                  <Gamepad2 className="h-3 w-3" />
                                  Direct launch
                                </span>
                              ) : (
                                <div className="flex items-center gap-1.5">
                                  <span className="inline-flex items-center gap-1 rounded-full border border-[#d6b46a]/25 bg-[#d6b46a]/10 px-2 py-0.5 text-[11px] text-[#d6b46a]">
                                    <AlertCircle className="h-3 w-3" />
                                    Missing
                                  </span>
                                  {depId && (
                                    <button
                                      type="button"
                                      disabled={installingId !== null}
                                      onClick={() => handleInstallItem(depId, meta.botName, meta.accent)}
                                      className="btn-press inline-flex h-6.5 items-center gap-1 rounded-md bg-[var(--bg-elevated)] px-2 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
                                    >
                                      <Download className="h-3 w-3" />
                                      <span>
                                        {installingId === depId ? "Installing..." : "Install"}
                                      </span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>

                          {depId &&
                            installingId === depId &&
                            pkgPipelineState !== "downloading" && (
                            <InlineActivityBar
                              activityKey={depId}
                              className="space-y-1 pl-4.5"
                            />
                          )}
                        </div>
                      );
                    })}

                    {/* Runner script cell — completes an even 2-column grid or spans full width when odd */}
                    {hasAutomatedGame && (
                      <div
                        className={cn(
                          "flex items-center justify-between gap-3 bg-[var(--bg-sidebar)]/85 px-4 py-3",
                          totalChecks % 2 === 1 ? "md:col-span-2" : ""
                        )}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <Terminal className="mt-1 h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
                          <div className="min-w-0">
                            <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                              Orchestrator runner
                            </div>
                            <div className="font-mono-tech mt-0.5 text-[10.5px] text-[var(--text-subtle)] truncate">
                              {automationRoot}\run_gacha_dailies.ps1
                            </div>
                          </div>
                        </div>
                        <div className="shrink-0">
                          {verifiedCount < totalChecks ? (
                            <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)]">
                              <ThinkingOrb variant="braille" color="var(--text-muted)" />
                              Checking
                            </span>
                          ) : scan?.runner_script_found ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#82be90]/25 bg-[#82be90]/10 px-2.5 py-0.5 text-[11px] text-[#82be90]">
                              <Check className="h-3 w-3" />
                              Ready
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#d6b46a]/25 bg-[#d6b46a]/10 px-2.5 py-0.5 text-[11px] text-[#d6b46a]">
                              <AlertCircle className="h-3 w-3" />
                              Not found
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Missing system prerequisites strip (only shown on fresh PCs where tools are missing) */}
                  {depsReport &&
                    depsReport.items.some((d) => d.category !== "bot" && !d.installed) && (
                      <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/55 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11.5px] text-[var(--text-muted)]">
                          Missing prerequisites
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          {depsReport.items
                            .filter((d) => d.category !== "bot" && !d.installed)
                            .map((dep) => (
                              <button
                                key={dep.id}
                                type="button"
                                disabled={installingId !== null || !dep.installable}
                                onClick={() => handleInstallItem(dep.id, dep.name)}
                                title={dep.description}
                                className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
                              >
                                <Download className="h-3 w-3 text-[#d6b46a]" />
                                <span>
                                  {installingId === dep.id
                                    ? `Installing ${dep.name}...`
                                    : `Install ${dep.name}`}
                                </span>
                              </button>
                            ))}
                        </div>
                      </div>
                    )}
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={pkgPipelineState === "downloading"}
                    onClick={() => goToStep("games")}
                    className="btn-press inline-flex h-9 items-center rounded-lg border border-[var(--border-strong)]/65 bg-[var(--bg-canvas)]/84 backdrop-blur-sm px-3.5 text-[13px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)]/92 hover:text-[var(--text-primary)] disabled:opacity-40"
                  >
                    Back
                  </button>
                  <div className="flex items-center gap-2.5">
                    {pkgPipelineState === "downloading" && (
                      <button
                        type="button"
                        onClick={() => {
                          pkgSkipRef.current = true;
                          setPkgPipelineState("done");
                        }}
                        className="text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] underline-offset-4 hover:underline"
                      >
                        Skip remaining
                      </button>
                    )}
                    {pkgPipelineState === "error" && (
                      <button
                        type="button"
                        onClick={() => setPkgRunNonce((n) => n + 1)}
                        className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>{pkgFailedId ? "Retry download" : "Retry"}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={
                        pkgPipelineState === "checking" ||
                        pkgPipelineState === "downloading" ||
                        (pkgDeckStages.length === 0 && verifiedCount < totalChecks)
                      }
                      onClick={() => goToStep("essentials")}
                      className="btn-press btn-tactile inline-flex h-9 items-center rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[13px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
                    >
                      {pkgPipelineState === "downloading"
                        ? "Installing packages..."
                        : pkgPipelineState === "error"
                        ? "Continue anyway"
                        : "Continue"}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {step === "essentials" && (
              <div key="essentials" className={cn("w-full max-w-[920px]", stepAnimClass)}>
                <div>
                  <h2 className="text-[22px] sm:text-[24px] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
                    Recommended settings
                  </h2>
                  <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                    Pre-configured so bots, scheduled dailies, and alerts work reliably out of the box.
                  </p>
                </div>

                <div className="mt-4 grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
                  {/* Left focal card: Start Halcyon with Windows (Important) */}
                  <div className="lg:col-span-5 surface-card-lifted rounded-2xl p-5 flex flex-col justify-between gap-4">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d6b46a]/28 bg-[#d6b46a]/10 px-2.5 py-1 text-[11px] font-medium leading-none text-[#d6b46a]">
                          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                          <span>Important</span>
                        </span>
                        <OnboardingSwitch
                          checked={enableAutostart}
                          onToggle={() => setEnableAutostart((v) => !v)}
                          label="Start Halcyon with Windows"
                        />
                      </div>

                      <div>
                        <div className="text-[15px] font-medium tracking-[-0.015em] text-[var(--text-primary)]">
                          Start Halcyon with Windows
                        </div>
                        <p className="mt-1 text-[12px] leading-relaxed text-[var(--text-muted)]">
                          Launches Halcyon automatically when you sign in to Windows.
                        </p>
                      </div>

                      <div className="rounded-xl border border-[#d6b46a]/22 bg-[#d6b46a]/8 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                        Keep this enabled so Halcyon stays ready in the background to send Discord webhook updates (stamina alerts, endgame resets, daily digests), claim daily web check-ins, and run your scheduled tasks and routines automatically.
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-[var(--border-hairline)] pt-3 text-[11px] text-[var(--text-subtle)]">
                      <span>Webhooks &amp; scheduled tasks</span>
                      <span className={enableAutostart ? "text-[#82be90]" : "text-[var(--text-subtle)]"}>
                        {enableAutostart ? "Will enable on finish" : "Skipped"}
                      </span>
                    </div>
                  </div>

                  {/* Right compact stack: 5 essential daily-driver preferences */}
                  <div className="lg:col-span-7 surface-card rounded-2xl overflow-hidden divide-y divide-[var(--border-subtle)] flex flex-col justify-between">
                    {[
                      {
                        title: "Minimize to system tray when closed",
                        desc: "Keeps scheduled runs, stamina alerts, and Discord presence active quietly in the tray.",
                        checked: optMinimizeToTray,
                        onToggle: () => setOptMinimizeToTray((v) => !v),
                      },
                      {
                        title: "Lower resource usage while a game is running",
                        desc: "Automatically drops process priority and pauses UI animations and blur during active play.",
                        checked: optLowerResources,
                        onToggle: () => setOptLowerResources((v) => !v),
                      },
                      {
                        title: "Auto-claim daily web check-ins",
                        desc: "Claims HoYoLAB and SKPort daily web attendance once per day after you link accounts.",
                        checked: optAutoCheckins,
                        onToggle: () => setOptAutoCheckins((v) => !v),
                      },
                      {
                        title: "Check for bot updates on launch",
                        desc: "Quietly checks GitHub Releases on startup so bots stay compatible after game patches.",
                        checked: optCheckUpdates,
                        onToggle: () => setOptCheckUpdates((v) => !v),
                      },
                      {
                        title: "Stamina overcap & endgame reset alerts",
                        desc: "Logs tray notices before Resin, Power, Battery, or Sanity caps out or endgame modes reset.",
                        checked: optSmartAlerts,
                        onToggle: () => setOptSmartAlerts((v) => !v),
                      },
                    ].map((item) => (
                      <div
                        key={item.title}
                        className="flex flex-1 items-center justify-between gap-4 px-4 py-2.5 transition-colors duration-150 hover:bg-[var(--bg-elevated)]/35"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-medium text-[var(--text-primary)]">
                            {item.title}
                          </div>
                          <div className="mt-0.5 text-[11.5px] leading-snug text-[var(--text-muted)]">
                            {item.desc}
                          </div>
                        </div>
                        <OnboardingSwitch
                          checked={item.checked}
                          onToggle={item.onToggle}
                          label={item.title}
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => goToStep("verify")}
                    className="btn-press inline-flex h-9 items-center rounded-lg border border-[var(--border-strong)]/65 bg-[var(--bg-canvas)]/84 backdrop-blur-sm px-3.5 text-[13px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)]/92 hover:text-[var(--text-primary)]"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={() => goToStep("schedule")}
                    className="btn-press btn-tactile inline-flex h-9 items-center rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[13px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
                  >
                    Continue
                  </button>
                </div>
              </div>
            )}

            {step === "schedule" && (
              <div key="schedule" className={cn("w-full max-w-[620px]", stepAnimClass)}>
                <h2 className="text-[22px] sm:text-[24px] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
                  Pick a schedule
                </h2>
                <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                  Synced directly with your Windows Task Scheduler job.
                </p>

                <div className="surface-card mt-5 grid grid-cols-1 sm:grid-cols-3 rounded-2xl overflow-hidden divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-hairline)]">
                  {[
                    {
                      id: "daily" as const,
                      title: "Every day",
                      desc: "Runs automatically at your chosen time",
                      icon: Clock,
                    },
                    {
                      id: "logon" as const,
                      title: "At sign-in",
                      desc: "Runs when you turn on and unlock your PC",
                      icon: Power,
                    },
                    {
                      id: "manual" as const,
                      title: "Manual only",
                      desc: "Only runs when you click Run dailies",
                      icon: Hand,
                    },
                  ].map((opt) => {
                    const Icon = opt.icon;
                    const active = scheduleMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setScheduleMode(opt.id)}
                        className={cn(
                          "btn-press relative flex flex-col items-start justify-between p-5 text-left min-h-[124px] sm:min-h-[158px] transition-colors duration-150",
                          active
                            ? "bg-[var(--bg-elevated)] ring-1 ring-inset ring-[rgba(236,231,223,0.16)]"
                            : "bg-transparent hover:bg-[var(--bg-hover)]/65"
                        )}
                      >
                        <div className="flex w-full items-center justify-between">
                          <Icon
                            className={cn(
                              "h-4 w-4 transition-colors",
                              active ? "text-[var(--text-primary)]" : "text-[var(--text-subtle)]"
                            )}
                          />
                          <span
                            className={cn(
                              "inline-flex h-5 w-5 items-center justify-center rounded-md border transition-colors duration-150",
                              active
                                ? "border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]"
                                : "border-[var(--border-strong)] bg-[var(--bg-canvas)]/55 text-transparent"
                            )}
                          >
                            <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                          </span>
                        </div>
                        <div className="mt-4 sm:mt-6">
                          <div className="text-[14px] font-medium text-[var(--text-primary)]">
                            {opt.title}
                          </div>
                          <div className="mt-1 text-[12px] leading-snug text-[var(--text-muted)]">
                            {opt.desc}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="collapsible-grid" data-open={scheduleMode === "daily"}>
                  <div>
                    <div className="surface-card mt-4 flex items-center justify-between rounded-xl px-4 py-3">
                      <span className="text-[13px] text-[var(--text-secondary)]">
                        Daily start time
                      </span>
                      <input
                        type="time"
                        value={scheduleTime}
                        onChange={(e) => setScheduleTime(e.target.value)}
                        className="tabular-nums-ui rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[13px] text-[var(--text-primary)] outline-none transition-colors duration-150 focus:border-[var(--text-muted)]"
                      />
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => goToStep("essentials")}
                    className="btn-press inline-flex h-9 items-center rounded-lg border border-[var(--border-strong)]/65 bg-[var(--bg-canvas)]/84 backdrop-blur-sm px-3.5 text-[13px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)]/92 hover:text-[var(--text-primary)]"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={savingSchedule}
                    onClick={handleFinish}
                    className="btn-press btn-tactile inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[13px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-50"
                  >
                    {savingSchedule ? "Saving..." : "Enter Halcyon"}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
