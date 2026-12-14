import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, Clock, Power, Hand, AlertCircle, Terminal, Download, Gamepad2, ShieldCheck, FolderOpen, Lock } from "./icons";
import inteyvatImg from "../assets/inteyvat.webp";
import astralExpressImg from "../assets/astral-express.webp";
import bangbooImg from "../assets/bangboo.webp";
import endfieldImg from "../assets/endfield.webp";
import arknightsImg from "../assets/arknights.webp";
import nikkeImg from "../assets/nikke.webp";
import morimensImg from "../assets/morimens.webp";
import wuwaImg from "../assets/wuwa.webp";
import silverPalaceImg from "../assets/silverpalace.webp";
import fgoImg from "../assets/fgo.webp";
import { AsciiHorizon } from "./AsciiHorizon";
import { BrailleArtCanvas } from "./BrailleArtCanvas";
import { PixelLoader } from "./PixelLoader";
import { HalcyonLogo } from "./HalcyonLogo";
import {
  collapseRevealVariants,
  snappySpring,
  stepSlideVariants,
} from "../lib/motion";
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
  setAdminMode,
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
import { silverPalaceReadiness } from "../lib/silverPalaceReadiness";
import { halcyonToast } from "../lib/halcyonToast";
import { formatBytes, formatEta, formatSpeed } from "../lib/activityToast";

import type { NotificationKind } from "./NotificationTray";

export interface OnboardingCompletePayload {
  scan?: EnvironmentScan | null;
  schedule?: ScheduleInfo | null;
  autostart?: AutostartStatus | null;
}

interface OnboardingProps {
  prefs?: AppPreferences;
  autostart?: AutostartStatus | null;
  installStatus?: InstallStatus | null;
  onApplyPrefs?: (patch: Partial<AppPreferences>) => void;
  onAutostartUpdated?: (next: AutostartStatus) => void;
  onScheduleUpdated?: (next: ScheduleInfo) => void;
  onComplete: (
    selectedGames: GameId[],
    handoffExe?: string | null,
    hydrated?: OnboardingCompletePayload
  ) => void;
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
  if (id === "SilverPalace") return { src: silverPalaceImg, motif: "silverpalace" as const, anchor: "center" as const };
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
  const batchRunIdRef = useRef(0);
  const batchUnlistenRef = useRef<(() => void) | null>(null);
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
      batchRunIdRef.current += 1;
      if (batchUnlistenRef.current) {
        batchUnlistenRef.current();
        batchUnlistenRef.current = null;
      }
    };
  }, []);

  const initialAutostartRef = useRef<boolean | null>(
    autostart ? autostart.enabled : null
  );
  const latestAutostartRef = useRef<AutostartStatus | null>(autostart ?? null);
  const initialScheduleRef = useRef<ScheduleInfo | null>(null);
  const latestScheduleRef = useRef<ScheduleInfo | null>(null);
  const [enableAutostart, setEnableAutostart] = useState<boolean>(true);
  const [optRunAsAdmin, setOptRunAsAdmin] = useState<boolean>(true);
  const userTouchedRunAsAdminRef = useRef<boolean>(false);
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
    SilverPalace: true,
    FateGrandOrder: true,
  });
  const [verifiedCount, setVerifiedCount] = useState(0);
  const [scheduleMode, setScheduleMode] = useState<"daily" | "logon" | "manual">("daily");
  const [scheduleTime, setScheduleTime] = useState("04:00");
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [depsReport, setDepsReport] = useState<SystemSetupReport | null>(null);

  type VerifyPhase = "checking" | "scanning" | "verified" | "select" | "installing" | "done" | "error";
  interface BatchPkgItem {
    id: string;
    label: string;
    subtitle?: string;
    accent: string;
    icon: SetupDeckStage["icon"];
    required: boolean;
  }

  const [verifyPhase, setVerifyPhase] = useState<VerifyPhase>("checking");
  const [verifyDeckStages, setVerifyDeckStages] = useState<SetupDeckStage[]>([]);
  const [verifyScanNonce, setVerifyScanNonce] = useState(0);
  const [selectedBotsToInstall, setSelectedBotsToInstall] = useState<Record<string, boolean>>({});
  const [pkgDeckStages, setPkgDeckStages] = useState<SetupDeckStage[]>([]);
  const [pkgBatchItems, setPkgBatchItems] = useState<BatchPkgItem[]>([]);
  const [pkgItemStates, setPkgItemStates] = useState<
    Record<string, "queued" | "installing" | "done" | "error" | "skipped">
  >({});
  const [pkgFailedIndex, setPkgFailedIndex] = useState<number | null>(null);
  const [pkgSkipping, setPkgSkipping] = useState(false);
  const pkgSkipRef = useRef(false);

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
      case "SilverPalace":
        return null;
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
          SilverPalace: false,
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
          nextSel.SilverPalace = true;
          nextSel.FateGrandOrder = true;
        }
        setSelected(nextSel);
      })
      .catch(() => {});

    getSchedule()
      .then((sched) => {
        if (!active) return;
        initialScheduleRef.current = sched;
        latestScheduleRef.current = sched;
        setScheduleMode(sched.mode);
        if (sched.time) setScheduleTime(sched.time);
      })
      .catch(() => {});

    getAutostartStatus()
      .then((st) => {
        if (!active) return;
        initialAutostartRef.current = st.enabled;
        latestAutostartRef.current = st;
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const selectedIds = GAME_LIST.map((g) => g.id).filter((id) => selected[id]);
  const hasAutomatedGame = selectedIds.some((id) => !GAMES[id].launcherOnly);
  const totalChecks = selectedIds.length + (hasAutomatedGame ? 1 : 0); // games/bots + runner script

  useEffect(() => {
    if (!userTouchedRunAsAdminRef.current) {
      setOptRunAsAdmin(hasAutomatedGame);
    }
  }, [hasAutomatedGame]);

  const formatDownloadTelemetry = (ev: ActivityProgressEvent): string => {
    if (ev.downloaded_bytes > 0 || (ev.total_bytes && ev.total_bytes > 0)) {
      const prefix = ev.stage === "extracting" ? "Extracting" : "Downloading";
      const parts: string[] = [prefix];
      if (ev.total_bytes && ev.total_bytes > 0) {
        parts.push(`${formatBytes(ev.downloaded_bytes)} / ${formatBytes(ev.total_bytes)}`);
      } else {
        parts.push(formatBytes(ev.downloaded_bytes));
      }
      const spd = formatSpeed(ev.speed_bps);
      if (spd) parts.push(spd);
      const eta = formatEta(ev.downloaded_bytes, ev.total_bytes, ev.speed_bps);
      if (eta) parts.push(eta);
      return parts.join(" · ");
    }
    return ev.message || "Working…";
  };

  // Ordered required prerequisites for the currently selected games
  const requiredPrereqDefs: Array<{
    id: string;
    label: string;
    accent: string;
    icon: SetupDeckStage["icon"];
    fallbackDesc: string;
  }> = hasAutomatedGame
    ? [
        {
          id: "automation_workspace",
          label: "Workspace scaffold",
          accent: "#7e97b8",
          icon: "prepare",
          fallbackDesc: "Creates Halcyon folders (bots, logs, screenshots) and runner script.",
        },
      ]
    : [];

  useEffect(() => {
    if (step !== "verify") {
      // Cancel any in-flight batch run when leaving verify step
      batchRunIdRef.current += 1;
      if (batchUnlistenRef.current) {
        batchUnlistenRef.current();
        batchUnlistenRef.current = null;
      }
      setVerifyPhase("checking");
      return;
    }

    let cancelled = false;
    pkgSkipRef.current = false;
    setPkgSkipping(false);
    setPkgFailedIndex(null);
    setVerifiedCount(0);
    setPkgDeckStages([]);
    setPkgBatchItems([]);
    setPkgItemStates({});

    const rootPreview = scan?.automation_root ?? installDir ?? "C:\\Halcyon";

    const evaluateMissing = (
      s: EnvironmentScan | null,
      d: SystemSetupReport | null
    ) => {
      const depById = new Map((d?.items ?? []).map((item) => [item.id, item]));
      let hasMissingPrereq = false;
      for (const req of requiredPrereqDefs) {
        const dep = depById.get(req.id);
        if (dep && !dep.installed) {
          hasMissingPrereq = true;
          break;
        }
      }

      const initialBotChecks: Record<string, boolean> = {};
      let hasMissingBot = false;
      for (const id of selectedIds) {
        const meta = GAMES[id];
        if (meta.launcherOnly) continue;
        const depId = botDepIdForGame(id);
        if (!depId) continue;
        const probe = s?.games.find((g) => g.id === id);
        const depItem = depById.get(depId);
        const alreadyInstalled = Boolean(probe?.bot_detected || depItem?.installed);
        if (!alreadyInstalled) {
          hasMissingBot = true;
          initialBotChecks[depId] = true;
        }
      }

      return { hasMissingPrereq, hasMissingBot, initialBotChecks };
    };

    const timers: number[] = [];
    const sleep = (ms: number) =>
      new Promise<void>((resolve) => {
        const t = window.setTimeout(resolve, ms);
        timers.push(t);
      });

    const runPacedVerificationDeck = async (
      resolvedRoot: string,
      scanStart: number
    ) => {
      const scanRemain = Math.max(0, 720 - (Date.now() - scanStart));
      if (scanRemain > 0) await sleep(scanRemain);
      if (cancelled) return;

      const scanDoneAt = Date.now();
      const scanDurationSec = Math.max(0.2, (scanDoneAt - scanStart) / 1000);
      const firstId = selectedIds[0];
      const firstMeta = firstId ? GAMES[firstId] : null;

      setVerifyDeckStages([
        {
          id: "scan",
          label: "Scanning",
          accent: "#7e97b8",
          icon: "prepare",
          status: "done",
          durationSec: scanDurationSec,
          progress: 100,
          logLine: `Scanned ${resolvedRoot}`,
          timestamp: formatClockTimestamp(),
        },
        {
          id: "games",
          label: "Verifying",
          accent: firstMeta?.accent || "#d6b46a",
          icon: "verify",
          status: "active",
          startedAtMs: scanDoneAt,
          progress: null,
          logLine: firstMeta
            ? `Checking ${firstMeta.launcherOnly ? firstMeta.name : firstMeta.botName} (1/${Math.max(1, totalChecks)})…`
            : "Verifying runner script…",
          timestamp: formatClockTimestamp(),
        },
        {
          id: "done",
          label: "Verified",
          accent: "#82be90",
          icon: "done",
          status: "pending",
        },
      ]);

      const verifyDurationTargetMs = 820;
      const steps = Math.max(1, totalChecks);
      const perStepMs = Math.floor(verifyDurationTargetMs / steps);
      for (let idx = 0; idx < steps; idx++) {
        await sleep(perStepMs);
        if (cancelled) return;
        const nextCount = Math.min(totalChecks, idx + 1);
        setVerifiedCount(nextCount);
        const curId = selectedIds[Math.min(idx, Math.max(0, selectedIds.length - 1))];
        const curMeta = curId ? GAMES[curId] : null;
        setVerifyDeckStages((prev) =>
          prev.map((s) =>
            s.id === "games" && s.status === "active"
              ? {
                  ...s,
                  accent: curMeta?.accent || s.accent,
                  logLine:
                    idx < selectedIds.length && curMeta
                      ? `Checking ${curMeta.launcherOnly ? curMeta.name : curMeta.botName} (${nextCount}/${totalChecks})…`
                      : `Verifying runner script (${nextCount}/${totalChecks})…`,
                  timestamp: formatClockTimestamp(),
                }
              : s
          )
        );
      }

      const verifyRemain = Math.max(0, verifyDurationTargetMs - (Date.now() - scanDoneAt));
      if (verifyRemain > 0) await sleep(verifyRemain);
      if (cancelled) return;

      const verifyDoneAt = Date.now();
      const verifyDurationSec = Math.max(0.2, (verifyDoneAt - scanDoneAt) / 1000);
      const totalDurationSec = scanDurationSec + verifyDurationSec;

      setVerifiedCount(totalChecks);
      setVerifyDeckStages((prev) =>
        prev.map((s) => {
          if (s.id === "games") {
            return {
              ...s,
              status: "done",
              durationSec: verifyDurationSec,
              progress: 100,
              logLine: `Verified ${totalChecks} item${totalChecks === 1 ? "" : "s"}`,
              timestamp: formatClockTimestamp(),
            };
          }
          if (s.id === "done") {
            return {
              ...s,
              status: "done",
              durationSec: totalDurationSec,
              progress: 100,
              logLine: `${totalChecks}/${totalChecks} checks complete in ${resolvedRoot}`,
              timestamp: formatClockTimestamp(),
            };
          }
          return s;
        })
      );
      setVerifyPhase("verified");
    };

    const startScanningDeck = (resolvedRoot: string) => {
      const scanStart = Date.now();
      setVerifyDeckStages([
        {
          id: "scan",
          label: "Scanning",
          accent: "#7e97b8",
          icon: "prepare",
          status: "active",
          startedAtMs: scanStart,
          progress: null,
          logLine: `Inspecting ${resolvedRoot}…`,
          timestamp: formatClockTimestamp(),
        },
        {
          id: "games",
          label: "Verifying",
          accent: "#d6b46a",
          icon: "verify",
          status: "pending",
        },
        {
          id: "done",
          label: "Verified",
          accent: "#82be90",
          icon: "done",
          status: "pending",
        },
      ]);
      setVerifyPhase("scanning");
      return scanStart;
    };

    const probeAndRoute = async () => {
      // Fast path: scan & depsReport were already fetched on Onboarding mount
      if (scan && depsReport) {
        const cached = evaluateMissing(scan, depsReport);
        if (cached.hasMissingPrereq || cached.hasMissingBot) {
          // Go straight to package selection with zero progress-bar flash
          setSelectedBotsToInstall(cached.initialBotChecks);
          setVerifiedCount(totalChecks);
          setVerifyPhase("select");

          // Silently refresh in background without wiping user toggles
          try {
            const [s, d] = await Promise.all([
              scanEnvironment(),
              checkSystemDependencies(),
            ]);
            if (cancelled) return;
            setScan(s);
            setDepsReport(d);
            const fresh = evaluateMissing(s, d);
            setSelectedBotsToInstall((prev) => {
              const next: Record<string, boolean> = {};
              for (const depId of Object.keys(fresh.initialBotChecks)) {
                next[depId] = depId in prev ? prev[depId] : true;
              }
              return next;
            });
          } catch {
            // Non-fatal background refresh
          }
          return;
        }

        // Cached state says everything is installed -> mount paced 3-card deck and refresh
        const scanStart = startScanningDeck(rootPreview);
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
          // Fall back to cached state
        }
        if (cancelled) return;

        const fresh = evaluateMissing(freshScan, freshDeps);
        if (fresh.hasMissingPrereq || fresh.hasMissingBot) {
          setSelectedBotsToInstall(fresh.initialBotChecks);
          setVerifiedCount(totalChecks);
          setVerifyPhase("select");
          return;
        }

        await runPacedVerificationDeck(
          freshScan?.automation_root ?? rootPreview,
          scanStart
        );
        return;
      }

      // Initial probe not yet loaded: show calm inline placeholder (no flashing deck)
      setVerifyPhase("checking");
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

      const evaluated = evaluateMissing(freshScan, freshDeps);
      if (evaluated.hasMissingPrereq || evaluated.hasMissingBot) {
        setSelectedBotsToInstall(evaluated.initialBotChecks);
        setVerifiedCount(totalChecks);
        setVerifyPhase("select");
        return;
      }

      const resolvedRoot = freshScan?.automation_root ?? rootPreview;
      const scanStart = startScanningDeck(resolvedRoot);
      await runPacedVerificationDeck(resolvedRoot, scanStart);
    };

    probeAndRoute();

    return () => {
      cancelled = true;
      timers.forEach((t) => window.clearTimeout(t));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, verifyScanNonce]);

  const mapBatchProgress = (
    pkgId: string,
    ev: ActivityProgressEvent,
    prevProgress: number | null | undefined
  ): number | null => {
    // automation_workspace skips download/extract and completes quickly; let SetupDeckCard
    // sweep smoothly 0% -> 100% during the 650ms minimum dwell.
    if (pkgId === "automation_workspace") {
      return ev.stage === "done" ? 100 : null;
    }

    const rawPct =
      typeof ev.percent === "number" && Number.isFinite(ev.percent)
        ? Math.max(0, Math.min(100, ev.percent))
        : null;

    let mapped: number;
    switch (ev.stage) {
      case "checking":
      case "preparing":
        mapped =
          rawPct !== null
            ? Math.min(5, Math.max(2, Math.round(2 + rawPct * 0.03)))
            : 3;
        break;
      case "downloading":
        mapped = rawPct !== null ? 5 + Math.round(rawPct * 0.73) : 6;
        break;
      case "extracting":
        mapped = rawPct !== null ? 78 + Math.round(rawPct * 0.14) : 80;
        break;
      case "installing":
        mapped = rawPct !== null ? 92 + Math.round(rawPct * 0.07) : 95;
        break;
      case "done":
        mapped = 100;
        break;
      default:
        mapped =
          rawPct !== null
            ? Math.max(2, Math.min(99, Math.round(rawPct)))
            : typeof prevProgress === "number"
            ? prevProgress
            : 2;
        break;
    }

    const floor = typeof prevProgress === "number" ? prevProgress : 0;
    return Math.max(floor, Math.min(100, mapped));
  };

  const startBatchInstall = async (queue: BatchPkgItem[], startIndex = 0) => {
    if (queue.length === 0) {
      goToStep("essentials");
      return;
    }

    const runId = ++batchRunIdRef.current;
    if (batchUnlistenRef.current) {
      batchUnlistenRef.current();
      batchUnlistenRef.current = null;
    }
    pkgSkipRef.current = false;
    setPkgSkipping(false);
    setPkgFailedIndex(null);
    setPkgBatchItems(queue);
    setVerifyPhase("installing");

    const initialProgressFor = (pkgId: string): number | null =>
      pkgId === "automation_workspace" ? null : 0;

    const startNow = Date.now();
    if (startIndex === 0) {
      setPkgDeckStages([
        ...queue.map((pkg, idx) => ({
          id: pkg.id,
          label: `Installing ${pkg.label}`,
          accent: pkg.accent,
          icon: pkg.icon,
          status: (idx === 0 ? "active" : "pending") as SetupDeckStage["status"],
          startedAtMs: idx === 0 ? startNow : undefined,
          progress: idx === 0 ? initialProgressFor(pkg.id) : undefined,
          logLine: idx === 0 ? `Preparing ${pkg.label}…` : undefined,
          timestamp: idx === 0 ? formatClockTimestamp() : undefined,
        })),
        {
          id: "done",
          label: "Ready",
          accent: "#82be90",
          icon: "done",
          status: "pending",
        },
      ]);
      const initMap: Record<string, "queued" | "installing" | "done" | "error" | "skipped"> = {};
      queue.forEach((pkg, idx) => {
        initMap[pkg.id] = idx === 0 ? "installing" : "queued";
      });
      setPkgItemStates(initMap);
    }

    let currentActiveId = queue[startIndex]?.id ?? "";
    try {
      const unlisten = await onActivityProgress((ev) => {
        if (batchRunIdRef.current !== runId || ev.key !== currentActiveId) return;
        const ts = formatClockTimestamp();
        const line = formatDownloadTelemetry(ev);
        setPkgDeckStages((prev) =>
          prev.map((s) =>
            s.id === ev.key && s.status === "active"
              ? {
                  ...s,
                  progress: mapBatchProgress(ev.key, ev, s.progress),
                  logLine: line,
                  timestamp: ts,
                }
              : s
          )
        );
      });
      if (batchRunIdRef.current !== runId) {
        unlisten();
        return;
      }
      batchUnlistenRef.current = unlisten;
    } catch {
      // Live progress listener unavailable; deck falls back to smooth sweep
    }

    let completedCount = startIndex;
    let nextStageStart = startNow;
    for (let idx = startIndex; idx < queue.length; idx++) {
      if (batchRunIdRef.current !== runId || pkgSkipRef.current) break;
      const pkg = queue[idx];
      currentActiveId = pkg.id;
      const stageStart = idx === startIndex ? Date.now() : nextStageStart;
      const tsStart = formatClockTimestamp();

      setPkgItemStates((prev) =>
        prev[pkg.id] === "installing" ? prev : { ...prev, [pkg.id]: "installing" }
      );
      setPkgDeckStages((prev) =>
        prev.map((s, sIdx) => {
          if (sIdx < idx && s.status !== "done") {
            return { ...s, status: "done", progress: 100 };
          }
          if (s.id === pkg.id && s.status !== "active") {
            return {
              ...s,
              status: "active",
              startedAtMs: stageStart,
              progress: initialProgressFor(pkg.id),
              logLine: `Preparing ${pkg.label}…`,
              timestamp: tsStart,
            };
          }
          return s;
        })
      );

      try {
        await installDependency(pkg.id);
        if (batchRunIdRef.current !== runId) return;

        // Guarantee minimum visual dwell so fast steps (e.g. workspace scaffold) sweep & glide cleanly
        const minDwellRemain = Math.max(0, 650 - (Date.now() - stageStart));
        if (minDwellRemain > 0) {
          await new Promise((r) => window.setTimeout(r, minDwellRemain));
        }
        if (batchRunIdRef.current !== runId) return;

        completedCount += 1;
        const handoffNow = Date.now();
        const elapsedSec = Math.max(0.2, (handoffNow - stageStart) / 1000);
        const tsDone = formatClockTimestamp();
        const nextPkg = !pkgSkipRef.current && idx + 1 < queue.length ? queue[idx + 1] : null;

        if (nextPkg) {
          // Atomic stage handoff: mark current done AND next active in a single render
          // so the deck never sees zero active stages between packages.
          nextStageStart = handoffNow;
          currentActiveId = nextPkg.id;
          setPkgItemStates((prev) => ({
            ...prev,
            [pkg.id]: "done",
            [nextPkg.id]: "installing",
          }));
          setPkgDeckStages((prev) =>
            prev.map((s) => {
              if (s.id === pkg.id) {
                return {
                  ...s,
                  status: "done",
                  durationSec: elapsedSec,
                  progress: 100,
                  logLine: `${pkg.label} installed`,
                  timestamp: tsDone,
                };
              }
              if (s.id === nextPkg.id) {
                return {
                  ...s,
                  status: "active",
                  startedAtMs: handoffNow,
                  progress: initialProgressFor(nextPkg.id),
                  logLine: `Preparing ${nextPkg.label}…`,
                  timestamp: tsDone,
                };
              }
              return s;
            })
          );
        } else {
          setPkgItemStates((prev) => ({ ...prev, [pkg.id]: "done" }));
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
        }

        // Refresh environment & dependencies asynchronously in background (non-blocking)
        void Promise.all([scanEnvironment(), checkSystemDependencies()])
          .then(([s, d]) => {
            if (batchRunIdRef.current === runId) {
              setScan(s);
              setDepsReport(d);
            }
          })
          .catch(() => {});
      } catch (err) {
        if (batchRunIdRef.current !== runId) return;
        const msg = err instanceof Error ? err.message : String(err);
        const tsErr = formatClockTimestamp();
        setPkgFailedIndex(idx);
        setPkgItemStates((prev) => ({ ...prev, [pkg.id]: "error" }));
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
        if (batchUnlistenRef.current) {
          batchUnlistenRef.current();
          batchUnlistenRef.current = null;
        }
        setPkgSkipping(false);
        setVerifyPhase("error");
        return;
      }
    }

    if (batchRunIdRef.current !== runId) return;
    if (batchUnlistenRef.current) {
      batchUnlistenRef.current();
      batchUnlistenRef.current = null;
    }

    if (pkgSkipRef.current) {
      const tsSkipped = formatClockTimestamp();
      setPkgSkipping(false);
      setPkgItemStates((prev) => {
        const next = { ...prev };
        for (const item of queue) {
          if (next[item.id] === "queued") next[item.id] = "skipped";
        }
        return next;
      });
      setPkgDeckStages((prev) =>
        prev.map((s) =>
          s.id === "done"
            ? {
                ...s,
                status: "done",
                progress: 100,
                logLine: `Installed ${completedCount} of ${queue.length} package${
                  queue.length === 1 ? "" : "s"
                } (remaining skipped)`,
                timestamp: tsSkipped,
              }
            : s.status !== "done"
            ? { ...s, status: "done", durationSec: 0, progress: 100, logLine: "Skipped" }
            : s
        )
      );
      setVerifyPhase("done");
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
              logLine: `Installed ${completedCount} package${
                completedCount === 1 ? "" : "s"
              } in ${scan?.automation_root || installDir}`,
              timestamp: tsFinal,
            }
          : s.status !== "done"
          ? { ...s, status: "done", progress: 100 }
          : s
      )
    );
    setPkgSkipping(false);
    setVerifyPhase("done");
  };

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
      SilverPalace: nextVal,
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

    const shouldUpdateAutostart =
      initialAutostartRef.current === null
        ? enableAutostart
        : enableAutostart !== initialAutostartRef.current;

    const initSched = initialScheduleRef.current;
    const isScheduleNoOp =
      initSched !== null &&
      ((scheduleMode === "manual" && !initSched.exists) ||
        (initSched.exists &&
          initSched.mode === scheduleMode &&
          (scheduleMode !== "daily" || initSched.time === scheduleTime)));

    // Run independent fast native saves concurrently (HKCU AppCompat flag, autostart, schedule)
    const adminTask = setAdminMode(optRunAsAdmin).catch(() => {
      // Non-fatal: user can adjust anytime in Settings
    });

    const autostartTask = shouldUpdateAutostart
      ? setAutostart(enableAutostart)
          .then((updatedAuto) => {
            latestAutostartRef.current = updatedAuto;
            onAutostartUpdated?.(updatedAuto);
          })
          .catch((err) => {
            const raw =
              typeof err === "string"
                ? err.trim()
                : err instanceof Error
                ? err.message.trim()
                : "";
            const msg =
              "Could not update Windows startup setting. You can enable it anytime in Settings → Behavior.";
            halcyonToast.warning("Autostart not updated", {
              category: "Setup",
              description: msg,
            });
            onLogNotification?.("Autostart not updated", "warning", raw || msg);
          })
      : Promise.resolve();

    const notifyScheduleSaved = () => {
      halcyonToast.success(
        scheduleMode === "daily"
          ? "Daily schedule armed"
          : scheduleMode === "logon"
          ? "Sign-in schedule armed"
          : "Manual runs selected",
        {
          category: "Setup",
          description:
            scheduleMode === "daily"
              ? `Halcyon will automatically run your dailies every day at ${scheduleTime}.`
              : scheduleMode === "logon"
              ? "Halcyon will automatically start your dailies when you sign in to Windows."
              : "Dailies will only run when you start them manually from Halcyon.",
        }
      );
    };

    const scheduleTask = isScheduleNoOp
      ? Promise.resolve().then(() => {
          if (initSched) {
            latestScheduleRef.current = initSched;
            onScheduleUpdated?.(initSched);
          }
          notifyScheduleSaved();
        })
      : setSchedule(scheduleMode, scheduleTime)
          .then((updatedSched) => {
            latestScheduleRef.current = updatedSched;
            onScheduleUpdated?.(updatedSched);
            notifyScheduleSaved();
          })
          .catch((err) => {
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
              halcyonToast.warning("Schedule saved locally only", {
                category: "Setup",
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

              halcyonToast.warning("Schedule saved locally only", {
                category: "Setup",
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
          });

    try {
      await Promise.all([adminTask, autostartTask, scheduleTask]);
    } finally {
      setSavingSchedule(false);
      const finalGames: GameId[] =
        selectedIds.length > 0 ? selectedIds : ["GenshinImpact"];
      const handoffExe = handoffExeRef.current;
      const hydrated: OnboardingCompletePayload = {
        scan,
        schedule: latestScheduleRef.current,
        autostart: latestAutostartRef.current,
      };
      if (enableAnimations && !handoffExe) {
        setExiting(true);
        if (exitTimerRef.current !== null) {
          window.clearTimeout(exitTimerRef.current);
        }
        exitTimerRef.current = window.setTimeout(() => {
          exitTimerRef.current = null;
          onComplete(finalGames, handoffExe, hydrated);
        }, 340);
      } else {
        onComplete(finalGames, handoffExe, hydrated);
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
      halcyonToast.error("Could not open folder picker", {
        category: "Setup",
        description: err instanceof Error ? err.message : String(err),
      });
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
      await installDeck.ensureReady();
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
      const freshScan = await scanEnvironment();
      setScan(freshScan);
      await installDeck.waitForDrain(550);
      halcyonToast.success("Halcyon installed", {
        category: "Setup",
        description: res.message || `Installed Halcyon into ${installDir}.`,
      });
      goToStep("games");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      installDeck.markError(msg);
      halcyonToast.error("Installation failed", {
        category: "Setup",
        description: msg,
      });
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
      setVerifyScanNonce((n) => n + 1);
      halcyonToast.success("Workspace folder updated", {
        category: "Setup",
        description: `Moved Halcyon workspace to ${picked} and rescanned local paths.`,
      });
    } catch (err) {
      halcyonToast.error("Could not change workspace folder", {
        category: "Setup",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setChangingFolder(false);
    }
  };

  const stepDir =
    stepDirRef.current === "forward"
      ? 1
      : stepDirRef.current === "back"
      ? -1
      : 0;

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
        className="relative z-10 flex flex-1 min-h-0 w-full flex-col items-center overflow-y-auto px-4 py-4 sm:px-6 sm:py-6"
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
              One calm hub for your gacha games, updates, profiles, and daily automation.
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

            <AnimatePresence mode="wait" custom={stepDir} initial={false}>
            {step === "location" && (
              <motion.div
                key="location"
                custom={stepDir}
                variants={stepSlideVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="w-full max-w-[680px]"
              >
                <div>
                  <h2 className="text-[22px] sm:text-[24px] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
                    Choose your Halcyon folder
                  </h2>
                  <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                    Halcyon installs into one tidy folder along with your bots, logs, and screenshots.
                  </p>
                </div>

                {installingApp && installDeckStages.length > 0 ? (
                  <div className="mt-5">
                    <SetupDeckCard stages={installDeckStages} className="mx-auto" />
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
              </motion.div>
            )}

            {step === "games" && (
              <motion.div
                key="games"
                custom={stepDir}
                variants={stepSlideVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="w-full max-w-[920px]"
              >
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 className="text-[22px] sm:text-[24px] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
                      Choose your games
                    </h2>
                    <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                      Selected games appear in your sidebar and overview; you can review and install any missing bots and tools next.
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
                    const palace = game.id === "SilverPalace" ? silverPalaceReadiness(probe) : null;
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
                          {(palace ? palace.launcher : probe?.game_detected) ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#82be90]/25 bg-[#82be90]/10 px-2 py-0.5 text-[10.5px] text-[#82be90]">
                              <span className="h-1.5 w-1.5 rounded-full bg-[#82be90]" />
                              {palace?.label ?? "Detected on PC"}
                            </span>
                          ) : (
                            <span className="text-[10.5px] text-[var(--text-subtle)]">
                              {palace?.label ?? "Not found locally"}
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
              </motion.div>
            )}

            {step === "verify" && (() => {
              const depById = new Map((depsReport?.items ?? []).map((item) => [item.id, item]));

              // Build ordered selection queue for Phase 1
              const prereqRows = requiredPrereqDefs.map((req) => {
                const dep = depById.get(req.id);
                const installed = Boolean(dep?.installed);
                const installable = dep ? dep.installable : true;
                return {
                  ...req,
                  installed,
                  installable,
                  detail: dep?.version_or_path || dep?.description || req.fallbackDesc,
                };
              });

              const botRows = selectedIds.map((id) => {
                const meta = GAMES[id];
                const probe = scan?.games.find((g) => g.id === id);
                const depId = botDepIdForGame(id);
                const depItem = depId ? depById.get(depId) : undefined;
                const isLauncherOnly = Boolean(meta.launcherOnly);
                const palace = id === "SilverPalace" ? silverPalaceReadiness(probe) : null;
                const installed = isLauncherOnly
                  ? palace?.launcher ?? Boolean(probe?.game_detected)
                  : Boolean(probe?.bot_detected || depItem?.installed);
                return {
                  gameId: id,
                  meta,
                  probe,
                  depId,
                  isLauncherOnly,
                  palace,
                  installed,
                };
              });

              const selectedPackages: BatchPkgItem[] = [
                ...prereqRows
                  .filter((p) => !p.installed && p.installable)
                  .map((p) => ({
                    id: p.id,
                    label: p.label,
                    subtitle: "Required prerequisite",
                    accent: p.accent,
                    icon: p.icon,
                    required: true,
                  })),
                ...botRows
                  .filter(
                    (b) =>
                      !b.isLauncherOnly &&
                      !b.installed &&
                      b.depId &&
                      selectedBotsToInstall[b.depId]
                  )
                  .map((b) => ({
                    id: b.depId!,
                    label: b.meta.botName,
                    subtitle: b.meta.shortName,
                    accent: b.meta.accent,
                    icon: "install" as const,
                    required: false,
                  })),
              ];

              const toggleableBotIds = botRows
                .filter((b) => !b.isLauncherOnly && !b.installed && Boolean(b.depId))
                .map((b) => b.depId!);
              const allToggleableSelected =
                toggleableBotIds.length > 0 &&
                toggleableBotIds.every((id) => Boolean(selectedBotsToInstall[id]));

              const isBatchPhase =
                verifyPhase === "installing" ||
                verifyPhase === "done" ||
                verifyPhase === "error";
              const completedBatchCount = pkgDeckStages.filter(
                (s) => s.id !== "done" && s.status === "done"
              ).length;
              const totalBatchCount = Math.max(1, pkgBatchItems.length);

              return (
                <motion.div
                  key="verify"
                  custom={stepDir}
                  variants={stepSlideVariants}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                  className="w-full max-w-[920px]"
                >
                  <div className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                      <h2 className="text-[22px] sm:text-[24px] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
                        {verifyPhase === "select"
                          ? "Install missing packages"
                          : verifyPhase === "installing"
                          ? "Installing selected packages"
                          : verifyPhase === "error"
                          ? "Package installation paused"
                          : verifyPhase === "done"
                          ? "Packages ready"
                          : "Checking your setup"}
                      </h2>
                      <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                        {verifyPhase === "select"
                          ? "Review required tools and choose which game bots to download into "
                          : verifyPhase === "installing"
                          ? "Downloading and installing your selected packages into "
                          : verifyPhase === "done"
                          ? "Your tools and bots are ready in "
                          : "Verifying your detected games and bots in "}
                        <span className="font-mono-tech text-[var(--text-secondary)]">
                          {automationRoot}
                        </span>
                        .
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      {!showInstallStep && verifyPhase !== "installing" && (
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
                        {verifyPhase === "checking"
                          ? "Checking…"
                          : verifyPhase === "select"
                          ? `${selectedPackages.length} selected`
                          : isBatchPhase
                          ? `${completedBatchCount}/${totalBatchCount} packages`
                          : `${Math.min(verifiedCount, totalChecks)}/${totalChecks} verified`}
                      </span>
                    </div>
                  </div>

                  {/* INITIAL CHECK PLACEHOLDER: Calm inline state while initial probe resolves */}
                  {verifyPhase === "checking" && (
                    <div className="surface-card surface-dot-grid mt-5 flex items-center justify-center gap-2.5 rounded-2xl px-6 py-10 text-[13px] text-[var(--text-muted)]">
                      <PixelLoader variant="verifying" size={15} color="var(--text-secondary)" />
                      <span>Checking your setup…</span>
                    </div>
                  )}

                  {/* PHASE 1: Unified Package Selection View */}
                  {verifyPhase === "select" && (
                    <div className="surface-card mt-4 overflow-hidden rounded-2xl divide-y divide-[var(--border-hairline)]">
                      {prereqRows.length > 0 && (
                        <div>
                          <div className="flex items-center justify-between gap-2 bg-[var(--bg-sidebar)]/70 px-3.5 sm:px-4 py-2 border-b border-[var(--border-hairline)]">
                            <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-subtle)]">
                              Required prerequisites
                            </span>
                            <span className="font-mono-tech tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                              {prereqRows.filter((p) => p.installed).length}/{prereqRows.length} installed
                            </span>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-[var(--border-hairline)]">
                            {prereqRows.map((req, idx) => {
                              const spanLastSolo =
                                prereqRows.length % 2 === 1 && idx === prereqRows.length - 1;
                              return (
                                <div
                                  key={req.id}
                                  title={
                                    req.installed
                                      ? `${req.label} is already installed`
                                      : req.installable
                                      ? "Required prerequisite — automatically included"
                                      : "Requires winget to install automatically"
                                  }
                                  className={cn(
                                    "flex items-center justify-between gap-3 px-3.5 sm:px-4 py-2.5",
                                    req.installed
                                      ? "bg-[var(--bg-sidebar)]/55"
                                      : "bg-[var(--bg-surface)] cursor-not-allowed",
                                    spanLastSolo && "md:col-span-2"
                                  )}
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    {req.installed ? (
                                      <span
                                        aria-hidden="true"
                                        className="inline-flex h-5 w-5 shrink-0 items-center justify-center text-[#82be90]/75"
                                      >
                                        <Check className="h-3.5 w-3.5 stroke-[2.2]" />
                                      </span>
                                    ) : (
                                      <span
                                        aria-label={`${req.label} (required, locked)`}
                                        className={cn(
                                          "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border",
                                          req.installable
                                            ? "border-[var(--border-strong)]/70 bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                                            : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-transparent opacity-50"
                                        )}
                                      >
                                        {req.installable && <Check className="h-3.5 w-3.5 stroke-[2.4]" />}
                                      </span>
                                    )}
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-2 min-w-0">
                                        <span
                                          className={cn(
                                            "text-[13px] font-medium truncate",
                                            req.installed
                                              ? "text-[var(--text-secondary)]/80"
                                              : "text-[var(--text-secondary)]"
                                          )}
                                        >
                                          {req.label}
                                        </span>
                                      </div>
                                      <div
                                        className={cn(
                                          "font-mono-tech mt-0.5 text-[10.5px] truncate",
                                          req.installed
                                            ? "text-[var(--text-subtle)]/75"
                                            : "text-[var(--text-subtle)]"
                                        )}
                                      >
                                        {req.detail}
                                      </div>
                                    </div>
                                  </div>

                                  <div className="shrink-0">
                                    {req.installed ? (
                                      <span className="inline-flex items-center gap-1 rounded-full border border-[#82be90]/20 bg-[#82be90]/8 px-2.5 py-0.5 text-[11px] text-[#82be90]/90">
                                        <Check className="h-3 w-3" />
                                        Installed
                                      </span>
                                    ) : req.installable ? (
                                      <span className="inline-flex items-center gap-1 rounded-full border border-[#d6b46a]/24 bg-[#d6b46a]/8 px-2.5 py-0.5 text-[11px] text-[#d6b46a]/90">
                                        <Lock className="h-2.5 w-2.5 opacity-85" />
                                        Required
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[11px] text-[var(--text-muted)]">
                                        Requires winget
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div>
                        <div className="flex items-center justify-between gap-2 bg-[var(--bg-sidebar)]/70 px-3.5 sm:px-4 py-2 border-b border-[var(--border-hairline)]">
                          <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-subtle)]">
                            Selected game bots
                          </span>
                          <div className="flex items-center gap-3">
                            {toggleableBotIds.length > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const nextVal = !allToggleableSelected;
                                  setSelectedBotsToInstall((prev) => {
                                    const next = { ...prev };
                                    for (const id of toggleableBotIds) {
                                      next[id] = nextVal;
                                    }
                                    return next;
                                  });
                                }}
                                className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors duration-150"
                              >
                                {allToggleableSelected ? "Deselect all" : "Select all"}
                              </button>
                            )}
                            <span className="font-mono-tech tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                              {botRows.length} game{botRows.length === 1 ? "" : "s"}
                            </span>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 p-2.5 bg-[var(--bg-canvas)]/25">
                          {botRows.map((row, idx) => {
                            const spanLastSolo =
                              botRows.length % 2 === 1 && idx === botRows.length - 1;
                            const canToggle =
                              !row.isLauncherOnly && !row.installed && Boolean(row.depId);
                            const isChecked = canToggle && Boolean(selectedBotsToInstall[row.depId!]);
                            const subtitle = row.palace?.launcher
                              ? row.probe?.bot_exe
                              : row.isLauncherOnly
                              ? row.probe?.game_exe || row.meta.tagline
                              : row.installed
                              ? row.probe?.bot_exe || "Detected & ready"
                              : isChecked
                              ? "Will download"
                              : "Install later in Settings";

                            const inner = (
                              <>
                                <div className="flex items-center gap-3 min-w-0">
                                  {canToggle ? (
                                    <span
                                      className={cn(
                                        "inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border transition-colors duration-150",
                                        isChecked
                                          ? "border-[#e6ddd0] bg-[#e6ddd0] text-[#17161a] shadow-[inset_0_1px_0_rgba(255,255,255,0.4)]"
                                          : "border-white/[0.16] bg-black/25 text-transparent"
                                      )}
                                    >
                                      <motion.span
                                        initial={false}
                                        animate={
                                          isChecked
                                            ? { scale: 1, opacity: 1 }
                                            : { scale: 0.55, opacity: 0 }
                                        }
                                        transition={snappySpring}
                                        className="inline-flex items-center justify-center"
                                      >
                                        <Check className="h-3 w-3 stroke-[2.8]" />
                                      </motion.span>
                                    </span>
                                  ) : row.installed ? (
                                    <span
                                      aria-hidden="true"
                                      className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center text-[#82be90]/80"
                                    >
                                      <Check className="h-3.5 w-3.5 stroke-[2.2]" />
                                    </span>
                                  ) : (
                                    <span
                                      aria-hidden="true"
                                      className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center text-[var(--text-subtle)]"
                                    >
                                      <Gamepad2 className="h-3.5 w-3.5 opacity-75" />
                                    </span>
                                  )}
                                  <div className="min-w-0 text-left">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span
                                        aria-hidden="true"
                                        className="h-1.5 w-1.5 shrink-0 rounded-full transition-opacity duration-150"
                                        style={{
                                          backgroundColor: row.meta.accent,
                                          opacity: canToggle
                                            ? isChecked
                                              ? 0.85
                                              : 0.45
                                            : 0.72,
                                        }}
                                      />
                                      <span
                                        className={cn(
                                          "text-[13px] font-medium truncate transition-colors duration-150",
                                          canToggle
                                            ? isChecked
                                              ? "text-[var(--text-primary)]"
                                              : "text-[var(--text-secondary)]"
                                            : row.installed
                                            ? "text-[var(--text-secondary)]/85"
                                            : "text-[var(--text-secondary)]"
                                        )}
                                      >
                                        {row.isLauncherOnly ? row.meta.name : row.meta.botName}
                                      </span>
                                      <span className="text-[11.5px] text-[var(--text-subtle)] truncate">
                                        {row.isLauncherOnly ? "Launcher only" : row.meta.shortName}
                                      </span>
                                    </div>
                                    <div
                                      className={cn(
                                        "mt-0.5 text-[11px] truncate",
                                        row.installed || row.isLauncherOnly
                                          ? "font-mono-tech text-[10.5px] text-[var(--text-subtle)]/80"
                                          : isChecked
                                          ? "text-[var(--text-muted)]"
                                          : "text-[var(--text-subtle)]"
                                      )}
                                    >
                                      {subtitle}
                                    </div>
                                  </div>
                                </div>

                                <div className="shrink-0">
                                  {row.isLauncherOnly ? (
                                    row.installed ? (
                                      <span className="inline-flex items-center gap-1 rounded-full border border-[#82be90]/20 bg-[#82be90]/8 px-2.5 py-0.5 text-[11px] text-[#82be90]/90">
                                        <Check className="h-3 w-3" />
                                        Launcher ready
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-0.5 text-[11px] text-[var(--text-muted)]">
                                        <Gamepad2 className="h-3 w-3" />
                                        {row.palace?.label ?? "Not detected"}
                                      </span>
                                    )
                                  ) : row.installed ? (
                                    <span className="inline-flex items-center gap-1 rounded-full border border-[#82be90]/20 bg-[#82be90]/8 px-2.5 py-0.5 text-[11px] text-[#82be90]/90">
                                      <Check className="h-3 w-3" />
                                      Installed
                                    </span>
                                  ) : !isChecked ? (
                                    <span className="text-[11px] font-medium text-[var(--text-subtle)]">
                                      Skipped
                                    </span>
                                  ) : null}
                                </div>
                              </>
                            );

                            if (canToggle) {
                              return (
                                <motion.button
                                  key={row.gameId}
                                  type="button"
                                  role="checkbox"
                                  aria-checked={isChecked}
                                  whileTap={{ scale: 0.992 }}
                                  transition={snappySpring}
                                  onClick={() =>
                                    setSelectedBotsToInstall((prev) => ({
                                      ...prev,
                                      [row.depId!]: !prev[row.depId!],
                                    }))
                                  }
                                  className={cn(
                                    "group flex min-h-[52px] items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 cursor-pointer transition-[background-color,border-color,opacity] duration-150",
                                    isChecked
                                      ? "border-[#e6ddd0]/25 bg-white/[0.055] hover:border-[#e6ddd0]/35 hover:bg-white/[0.075]"
                                      : "border-white/[0.07] bg-white/[0.025] opacity-65 hover:opacity-95 hover:border-white/[0.12] hover:bg-white/[0.045]",
                                    spanLastSolo && "md:col-span-2"
                                  )}
                                >
                                  {inner}
                                </motion.button>
                              );
                            }

                            return (
                              <div
                                key={row.gameId}
                                className={cn(
                                  "flex min-h-[52px] items-center justify-between gap-3 rounded-xl border border-white/[0.05] px-3.5 py-2.5",
                                  row.installed
                                    ? "bg-white/[0.02]"
                                    : "bg-white/[0.03]",
                                  spanLastSolo && "md:col-span-2"
                                )}
                              >
                                {inner}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* PHASE 2: Stacked 3D Deck Download + Compact Package Status List */}
                  {isBatchPhase && (
                    <>
                      <div className="mt-5 sm:mt-6">
                        <SetupDeckCard stages={pkgDeckStages} className="mx-auto" />
                      </div>

                      <div className="surface-card mt-5 overflow-hidden rounded-2xl">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-[var(--border-hairline)]">
                          {pkgBatchItems.map((pkg, idx) => {
                            const st = pkgItemStates[pkg.id] ?? "queued";
                            const spanLastSolo =
                              pkgBatchItems.length % 2 === 1 &&
                              idx === pkgBatchItems.length - 1;
                            return (
                              <div
                                key={pkg.id}
                                className={cn(
                                  "flex items-center justify-between gap-3 px-3.5 sm:px-4 py-2.5 transition-colors duration-200",
                                  st === "installing"
                                    ? "bg-[var(--bg-elevated)]/90"
                                    : st === "done"
                                    ? "bg-[var(--bg-sidebar)]/55"
                                    : st === "error"
                                    ? "bg-[var(--danger-bg)]/55"
                                    : st === "skipped"
                                    ? "bg-[var(--bg-canvas)]/40"
                                    : "bg-[var(--bg-surface)]",
                                  spanLastSolo && "md:col-span-2"
                                )}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <span
                                    className={cn(
                                      "h-2 w-2 shrink-0 rounded-full transition-opacity duration-200",
                                      st === "done" || st === "skipped" ? "opacity-55" : "opacity-100"
                                    )}
                                    style={{ backgroundColor: pkg.accent }}
                                  />
                                  <span
                                    className={cn(
                                      "text-[13px] font-medium truncate transition-colors duration-200",
                                      st === "installing"
                                        ? "text-[var(--text-primary)]"
                                        : st === "skipped"
                                        ? "text-[var(--text-muted)]"
                                        : st === "done"
                                        ? "text-[var(--text-secondary)]/85"
                                        : "text-[var(--text-secondary)]"
                                    )}
                                  >
                                    {pkg.label}
                                  </span>
                                  {pkg.subtitle && (
                                    <span className="text-[11px] text-[var(--text-subtle)] truncate">
                                      {pkg.subtitle}
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0 text-[11.5px]">
                                  {st === "installing" ? (
                                    <>
                                      <PixelLoader variant="downloading" color={pkg.accent} size={13} />
                                      <span className="font-medium text-[var(--text-primary)]">
                                        Installing
                                      </span>
                                    </>
                                  ) : st === "done" ? (
                                    <span className="inline-flex items-center gap-1 rounded-full border border-[#82be90]/20 bg-[#82be90]/8 px-2.5 py-0.5 text-[11px] text-[#82be90]/90">
                                      <Check className="h-3 w-3" />
                                      Ready
                                    </span>
                                  ) : st === "error" ? (
                                    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2.5 py-0.5 text-[11px] text-[var(--danger-text)]">
                                      <AlertCircle className="h-3 w-3" />
                                      Failed
                                    </span>
                                  ) : st === "skipped" ? (
                                    <span className="inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[11px] text-[var(--text-muted)]">
                                      Skipped
                                    </span>
                                  ) : (
                                    <span className="text-[var(--text-subtle)]">
                                      {pkgSkipping ? "Will skip" : "Queued"}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  )}

                  {/* ALL-INSTALLED PATH: Paced 3-Card Verification Deck + Ready Summary Grid */}
                  {(verifyPhase === "scanning" || verifyPhase === "verified") && (
                    <>
                      <div className="mt-5">
                        <SetupDeckCard stages={verifyDeckStages} compact className="mx-auto" />
                      </div>

                      <div className="surface-card mt-5 overflow-hidden rounded-2xl">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-[var(--border-hairline)]">
                          {selectedIds.map((id, idx) => {
                            const meta = GAMES[id];
                            const probe = scan?.games.find((g) => g.id === id);
                            const checked = idx < verifiedCount;
                            const isLauncherOnly = Boolean(meta.launcherOnly);
                            const palace = id === "SilverPalace" ? silverPalaceReadiness(probe) : null;
                            const ok = isLauncherOnly
                              ? palace?.launcher ?? Boolean(probe?.game_detected)
                              : Boolean(probe?.bot_detected);
                            const subtitlePath = palace?.launcher
                              ? probe?.bot_exe
                              : isLauncherOnly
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
                                  "flex items-center justify-between gap-3 bg-[var(--bg-surface)] px-4 py-3",
                                  spanLastSolo ? "md:col-span-2" : ""
                                )}
                              >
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
                                      <PixelLoader variant="verifying" color={meta.accent} size={13} />
                                      <span className="text-[var(--text-muted)] text-[11.5px]">Checking</span>
                                    </>
                                  ) : ok ? (
                                    <span className="inline-flex items-center gap-1 rounded-full border border-[#82be90]/25 bg-[#82be90]/10 px-2.5 py-0.5 text-[11px] text-[#82be90]">
                                      <Check className="h-3 w-3" />
                                      {isLauncherOnly ? "Launcher ready" : "Ready"}
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[11px] text-[var(--text-muted)]">
                                      <Gamepad2 className="h-3 w-3" />
                                      {palace?.label ?? "Not detected"}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}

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
                                    Daily runner
                                  </div>
                                  <div className="font-mono-tech mt-0.5 text-[10.5px] text-[var(--text-subtle)] truncate">
                                    {automationRoot}\run_gacha_dailies.ps1
                                  </div>
                                </div>
                              </div>
                              <div className="shrink-0">
                                {verifiedCount < totalChecks ? (
                                  <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)]">
                                    <PixelLoader variant="verifying" color="var(--text-muted)" size={13} />
                                    Checking
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-[#82be90]/25 bg-[#82be90]/10 px-2.5 py-0.5 text-[11px] text-[#82be90]">
                                    <Check className="h-3 w-3" />
                                    Ready
                                  </span>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </>
                  )}

                  {/* Footer Actions */}
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      disabled={verifyPhase === "installing"}
                      onClick={() => {
                        if (verifyPhase === "error") {
                          setVerifyPhase("select");
                        } else {
                          goToStep("games");
                        }
                      }}
                      className="btn-press inline-flex h-9 items-center rounded-lg border border-[var(--border-strong)]/65 bg-[var(--bg-canvas)]/84 backdrop-blur-sm px-3.5 text-[13px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)]/92 hover:text-[var(--text-primary)] disabled:opacity-40"
                    >
                      Back
                    </button>

                    <div className="flex items-center gap-3">
                      {verifyPhase === "select" && selectedPackages.length > 0 && (
                        <button
                          type="button"
                          onClick={() => goToStep("essentials")}
                          className="text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] underline-offset-4 hover:underline"
                        >
                          Skip for now
                        </button>
                      )}

                      {verifyPhase === "installing" && (
                        <button
                          type="button"
                          disabled={pkgSkipping}
                          onClick={() => {
                            pkgSkipRef.current = true;
                            setPkgSkipping(true);
                          }}
                          className={cn(
                            "text-[12px] transition-colors duration-150",
                            pkgSkipping
                              ? "cursor-default text-[var(--text-subtle)]"
                              : "text-[var(--text-muted)] hover:text-[var(--text-primary)] underline-offset-4 hover:underline"
                          )}
                        >
                          {pkgSkipping ? "Skipping after current…" : "Skip remaining"}
                        </button>
                      )}

                      {verifyPhase === "error" && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              startBatchInstall(
                                pkgBatchItems,
                                pkgFailedIndex ?? 0
                              )
                            }
                            className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Retry failed</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => goToStep("essentials")}
                            className="btn-press btn-tactile inline-flex h-9 items-center rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[13px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
                          >
                            Skip &amp; continue
                          </button>
                        </>
                      )}

                      {verifyPhase === "select" &&
                        (selectedPackages.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => startBatchInstall(selectedPackages, 0)}
                            className="btn-press btn-tactile inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[13px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Install {selectedPackages.length} selected</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => goToStep("essentials")}
                            className="btn-press btn-tactile inline-flex h-9 items-center rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[13px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
                          >
                            Continue
                          </button>
                        ))}

                      {verifyPhase !== "select" && verifyPhase !== "error" && (
                        <button
                          type="button"
                          disabled={
                            verifyPhase === "checking" ||
                            verifyPhase === "scanning" ||
                            verifyPhase === "installing"
                          }
                          onClick={() => goToStep("essentials")}
                          className="btn-press btn-tactile inline-flex h-9 items-center rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[13px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
                        >
                          {verifyPhase === "installing"
                            ? "Installing packages..."
                            : "Continue"}
                        </button>
                      )}
                    </div>
                  </div>
                </motion.div>
              );
            })()}

            {step === "essentials" && (
              <motion.div
                key="essentials"
                custom={stepDir}
                variants={stepSlideVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="w-full max-w-[920px]"
              >
                <div>
                  <h2 className="text-[22px] sm:text-[24px] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
                    Recommended settings
                  </h2>
                  <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                    Pre-configured so bots, scheduled dailies, and alerts work reliably out of the box.
                  </p>
                </div>

                <div className="mt-4 grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
                  {/* Left focal column: Windows Startup + Run as Administrator */}
                  <div className="lg:col-span-5 flex flex-col gap-3.5">
                    <div className="surface-card-lifted rounded-2xl p-4 flex flex-col justify-between gap-3">
                      <div className="space-y-2.5">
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
                          <div className="text-[14.5px] font-medium tracking-[-0.015em] text-[var(--text-primary)]">
                            Start Halcyon with Windows
                          </div>
                          <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                            Keeps Halcyon ready in the background for Discord alerts, daily web check-ins, and scheduled dailies.
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between border-t border-[var(--border-hairline)] pt-2.5 text-[11px] text-[var(--text-subtle)]">
                        <span>Alerts &amp; scheduled runs</span>
                        <span className={enableAutostart ? "text-[#82be90]" : "text-[var(--text-subtle)]"}>
                          {enableAutostart ? "Will enable on finish" : "Skipped"}
                        </span>
                      </div>
                    </div>

                    <div className="surface-card-lifted rounded-2xl p-4 flex flex-col justify-between gap-3 flex-1">
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-3">
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#7e97b8]/30 bg-[#7e97b8]/10 px-2.5 py-1 text-[11px] font-medium leading-none text-[#7e97b8]">
                            <Lock className="h-3.5 w-3.5 shrink-0" />
                            <span>{hasAutomatedGame ? "Recommended for bots" : "Optional"}</span>
                          </span>
                          <OnboardingSwitch
                            checked={optRunAsAdmin}
                            onToggle={() => {
                              userTouchedRunAsAdminRef.current = true;
                              setOptRunAsAdmin((v) => !v);
                            }}
                            label="Run Halcyon as Administrator"
                          />
                        </div>

                        <div>
                          <div className="text-[14.5px] font-medium tracking-[-0.015em] text-[var(--text-primary)]">
                            Run Halcyon as Administrator
                          </div>
                          <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                            Lets Halcyon launch bots and update your daily schedule without interrupting you.
                          </p>
                        </div>

                        <AnimatePresence initial={false}>
                          {!optRunAsAdmin && (
                            <motion.div
                              key="admin-mode-warning"
                              variants={collapseRevealVariants}
                              initial="initial"
                              animate="animate"
                              exit="exit"
                              className="overflow-hidden"
                            >
                              <div className="rounded-xl border border-[#d6b46a]/30 bg-[#d6b46a]/10 px-3 py-2.5 text-[11.5px] leading-relaxed text-[#e6c989] flex items-start gap-2">
                                <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#d6b46a]" />
                                <span>
                                  Some games (Genshin, Star Rail, ZZZ, Endfield, NIKKE) run with elevated anti-cheat. Without Admin mode, Windows blocks automated clicks and inputs, so dailies won&apos;t run smoothly and you&apos;ll have to confirm admin prompts each time.
                                </span>
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>

                      <div className="flex items-center justify-between border-t border-[var(--border-hairline)] pt-2.5 text-[11px] text-[var(--text-subtle)]">
                        <span>Bot input &amp; schedule</span>
                        <span className={optRunAsAdmin ? "text-[#82be90]" : "text-[#d6b46a]"}>
                          {optRunAsAdmin ? "Will enable on finish" : "Standard mode"}
                        </span>
                      </div>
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
                        desc: "Automatically eases background activity and pauses interface animations while you play.",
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
                        title: "Check for updates on launch",
                        desc: "Quietly checks for Halcyon and bot updates on startup so everything stays working after patches.",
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
              </motion.div>
            )}

            {step === "schedule" && (
              <motion.div
                key="schedule"
                custom={stepDir}
                variants={stepSlideVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="w-full max-w-[620px]"
              >
                <h2 className="text-[22px] sm:text-[24px] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
                  Pick a schedule
                </h2>
                <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                  Runs automatically on Windows at the time you choose.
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
              </motion.div>
            )}
            </AnimatePresence>
          </div>
        )}
      </div>
    </div>
  );
}
