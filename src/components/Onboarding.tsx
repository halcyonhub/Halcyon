import { useEffect, useState } from "react";
import { Check, Clock, Power, Hand, AlertCircle, Terminal, Download } from "lucide-react";
import inteyvatImg from "../assets/inteyvat.png";
import astralExpressImg from "../assets/astral-express.png";
import bangbooImg from "../assets/bangboo.png";
import endfieldImg from "../assets/endfield.png";
import arknightsImg from "../assets/arknights.png";
import nikkeImg from "../assets/nikke.png";
import morimensImg from "../assets/morimens.png";
import { AsciiHorizon } from "./AsciiHorizon";
import { BrailleArtCanvas } from "./BrailleArtCanvas";
import { ThinkingOrb } from "./ThinkingOrb";
import { HalcyonLogo } from "./HalcyonLogo";
import { useVisualPrefs } from "../lib/preferences";
import {
  checkSystemDependencies,
  installDependency,
  scanEnvironment,
  setSchedule,
  getSchedule,
  type EnvironmentScan,
  type SystemSetupReport,
} from "../lib/tauri";
import { GAMES, GAME_LIST, cn, type GameId } from "../lib/utils";
import { toast } from "sonner";

import type { NotificationKind } from "./NotificationTray";

interface OnboardingProps {
  onComplete: (selectedGames: GameId[]) => void;
  onLogNotification?: (title: string, kind: NotificationKind, detail?: string) => void;
}

type Step = "welcome" | "games" | "verify" | "schedule";

function artForGame(id: GameId) {
  if (id === "GenshinImpact") return { src: inteyvatImg, motif: "genshin" as const, anchor: "bottom-right" as const };
  if (id === "StarRail") return { src: astralExpressImg, motif: "hsr" as const, anchor: "center" as const };
  if (id === "Endfield") return { src: endfieldImg, motif: "endfield" as const, anchor: "center" as const };
  if (id === "Arknights") return { src: arknightsImg, motif: "arknights" as const, anchor: "center" as const };
  if (id === "Nikke") return { src: nikkeImg, motif: "nikke" as const, anchor: "center" as const };
  if (id === "Morimens") return { src: morimensImg, motif: "morimens" as const, anchor: "center" as const };
  return { src: bangbooImg, motif: "zzz" as const, anchor: "center" as const };
}

export function Onboarding({ onComplete, onLogNotification }: OnboardingProps) {
  const { enableAnimations } = useVisualPrefs();
  const [step, setStep] = useState<Step>("welcome");
  const [exiting, setExiting] = useState(false);
  const [scan, setScan] = useState<EnvironmentScan | null>(null);
  const [selected, setSelected] = useState<Record<GameId, boolean>>({
    GenshinImpact: true,
    StarRail: true,
    ZenlessZoneZero: true,
    Endfield: true,
    Arknights: true,
    Nikke: true,
    Morimens: true,
  });
  const [verifiedCount, setVerifiedCount] = useState(0);
  const [scheduleMode, setScheduleMode] = useState<"daily" | "logon" | "manual">("daily");
  const [scheduleTime, setScheduleTime] = useState("04:00");
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [depsReport, setDepsReport] = useState<SystemSetupReport | null>(null);
  const [installingId, setInstallingId] = useState<string | null>(null);

  const botDepIdForGame = (id: GameId): string => {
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
      case "Morimens":
        return "";
    }
  };

  const handleInstallItem = async (depId: string, label: string) => {
    setInstallingId(depId);
    const tid = toast.loading(`Installing ${label}...`);
    try {
      const msg = await installDependency(depId);
      toast.success(msg, { id: tid });
      const [freshScan, freshDeps] = await Promise.all([
        scanEnvironment(),
        checkSystemDependencies(),
      ]);
      setScan(freshScan);
      setDepsReport(freshDeps);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err), { id: tid });
    } finally {
      setInstallingId(null);
    }
  };

  useEffect(() => {
    let active = true;
    scanEnvironment().then((res) => {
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
      }
      setSelected(nextSel);
    });

    getSchedule().then((sched) => {
      if (!active) return;
      setScheduleMode(sched.mode);
      if (sched.time) setScheduleTime(sched.time);
    });

    checkSystemDependencies()
      .then((rep) => {
        if (active) setDepsReport(rep);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const selectedIds = GAME_LIST.map((g) => g.id).filter((id) => selected[id]);
  const totalChecks = selectedIds.length + 1; // bots + runner script

  useEffect(() => {
    if (step !== "verify") return;
    setVerifiedCount(0);
    const timers: number[] = [];
    for (let idx = 0; idx < totalChecks; idx++) {
      const t = window.setTimeout(() => {
        setVerifiedCount(idx + 1);
      }, 360 + idx * 320);
      timers.push(t);
    }
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [step, totalChecks]);

  const toggleGame = (id: GameId) => {
    setSelected((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleFinish = async () => {
    setSavingSchedule(true);
    try {
      await setSchedule(scheduleMode, scheduleTime);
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
      if (enableAnimations) {
        setExiting(true);
        window.setTimeout(() => {
          onComplete(finalGames);
        }, 340);
      } else {
        onComplete(finalGames);
      }
    }
  };

  return (
    <div className="relative flex-1 flex flex-col items-center justify-center overflow-hidden bg-[var(--bg-canvas)] px-6">
      {/* Persistent Bayer-dithered Halcyon celestial horizon across all onboarding steps */}
      <AsciiHorizon
        phase={exiting ? "exiting" : step === "welcome" ? "welcome" : "steps"}
        className={cn(
          "absolute inset-0 h-full w-full pointer-events-none transition-opacity duration-500",
          exiting ? "opacity-0" : step === "welcome" ? "opacity-100" : "opacity-45"
        )}
      />

      {step === "welcome" ? (
        <div
          className={cn(
            "relative z-10 flex flex-col items-center text-center -mt-36 transition-opacity duration-300",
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
              onClick={() => setStep("games")}
              className="btn-press inline-flex h-10 items-center justify-center rounded-[9.5px] bg-[var(--bg-surface)] px-6 text-[13.5px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_rgba(255,248,235,0.08)] hover:bg-[var(--bg-hover)]"
            >
              Get started
            </button>
          </div>
        </div>
      ) : (
        <div
          className={cn(
            "relative z-10 flex w-full flex-col items-center transition-[opacity,transform] duration-300 ease-[var(--ease-out)]",
            exiting ? "opacity-0 scale-[0.985] translate-y-2" : "opacity-100"
          )}
        >
          {/* Step indicator */}
          <div className="mb-7 flex items-center gap-2">
            {(["games", "verify", "schedule"] as const).map((s) => {
              const isCurrent = s === step;
              const isDone =
                (step === "verify" && s === "games") ||
                (step === "schedule" && (s === "games" || s === "verify"));
              return (
                <span
                  key={s}
                  className={cn(
                    "h-1 rounded-full transition-[width,background-color] duration-200",
                    isCurrent
                      ? "w-7 bg-[var(--text-primary)]"
                      : isDone
                      ? "w-3 bg-[var(--text-subtle)]/75"
                      : "w-3 bg-[var(--border-strong)]"
                  )}
                />
              );
            })}
          </div>

          {step === "games" && (
            <div className="w-full max-w-[740px] animate-panel-enter">
              <div className="flex items-end justify-between gap-4">
                <div>
                  <h2 className="text-[24px] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
                    Choose your games
                  </h2>
                  <p className="mt-1 text-[13.5px] text-[var(--text-muted)]">
                    Only the bots for your selected games will be checked and scheduled.
                  </p>
                </div>
                <span className="font-mono-tech text-[11.5px] text-[var(--text-subtle)]">
                  {selectedIds.length} of {GAME_LIST.length} selected
                </span>
              </div>

              <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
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
                        "btn-press surface-card card-interactive group relative flex flex-col items-start justify-between overflow-hidden rounded-2xl p-4 text-left min-h-[184px]",
                        isSelected
                          ? "border-[var(--border-strong)] bg-[var(--bg-surface)]/96"
                          : "bg-[var(--bg-surface)]/80 opacity-75 hover:opacity-100"
                      )}
                    >
                      {/* Braille art preview inside each game tile */}
                      <div
                        className={cn(
                          "pointer-events-none absolute inset-y-0 right-0 w-[72%] transition-opacity duration-200",
                          isSelected ? "opacity-75 group-hover:opacity-95" : "opacity-35 group-hover:opacity-65"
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

                      <div className="relative z-10 w-full flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/90 px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: game.accent }}
                          />
                          {game.botName}
                        </span>
                        <span
                          className={cn(
                            "inline-flex h-5 w-5 items-center justify-center rounded-md border transition-colors duration-150",
                            isSelected
                              ? "border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]"
                              : "border-[var(--border-strong)] bg-[var(--bg-canvas)]/70 text-transparent"
                          )}
                        >
                          <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                        </span>
                      </div>

                      <div className="relative z-10 mt-6">
                        <div className="text-[15px] font-medium text-[var(--text-primary)]">
                          {game.name}
                        </div>
                        <div className="mt-1 text-[12px] leading-snug text-[var(--text-muted)] max-w-[180px]">
                          {game.tagline}
                        </div>
                      </div>

                      <div className="relative z-10 mt-4">
                        {probe?.game_detected ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#82be90]/25 bg-[#82be90]/10 px-2 py-0.5 text-[11px] text-[#82be90]">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#82be90]" />
                            Detected on PC
                          </span>
                        ) : (
                          <span className="text-[11px] text-[var(--text-subtle)]">
                            Not found locally
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="mt-6 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStep("welcome")}
                  className="btn-press inline-flex h-9 items-center rounded-lg border border-[var(--border-strong)]/65 bg-[var(--bg-canvas)]/84 backdrop-blur-sm px-3.5 text-[13px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)]/92 hover:text-[var(--text-primary)]"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={selectedIds.length === 0}
                  onClick={() => setStep("verify")}
                  className="btn-press btn-tactile inline-flex h-9 items-center rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[13px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
                >
                  Continue
                </button>
              </div>
            </div>
          )}

          {step === "verify" && (
            <div className="w-full max-w-[600px] animate-panel-enter">
              <div className="flex items-end justify-between gap-4">
                <div>
                  <h2 className="text-[24px] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
                    Checking your bots
                  </h2>
                  <p className="mt-1 text-[13.5px] text-[var(--text-muted)]">
                    Verifying executables and runner script in {scan?.automation_root ?? "C:\\Automation"}.
                  </p>
                </div>
                <span className="font-mono-tech text-[12px] text-[var(--text-secondary)]">
                  {Math.min(verifiedCount, totalChecks)}/{totalChecks}
                </span>
              </div>

              {/* Verification progress bar */}
              <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                <div
                  className="h-full rounded-full bg-[#6f9579] transition-[width] duration-300"
                  style={{
                    width: `${Math.round((Math.min(verifiedCount, totalChecks) / totalChecks) * 100)}%`,
                  }}
                />
              </div>

              <div className="surface-card mt-4 rounded-2xl overflow-hidden divide-y divide-[var(--border-hairline)]">
                {selectedIds.map((id, idx) => {
                  const meta = GAMES[id];
                  const probe = scan?.games.find((g) => g.id === id);
                  const checked = idx < verifiedCount;
                  const ok = probe?.bot_detected ?? false;

                  return (
                    <div
                      key={id}
                      className="flex items-center justify-between gap-4 px-4 py-3.5"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <span
                          className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: meta.accent }}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[13.5px] font-medium text-[var(--text-primary)]">
                              {meta.botName}
                            </span>
                            <span className="text-[12px] text-[var(--text-subtle)]">
                              {meta.name}
                            </span>
                          </div>
                          {probe && (
                            <div className="font-mono-tech mt-0.5 text-[11px] text-[var(--text-subtle)] truncate">
                              {probe.bot_exe}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 text-[12.5px] shrink-0">
                        {!checked ? (
                          <>
                            <ThinkingOrb variant="matrix" color={meta.accent} size="sm" />
                            <span className="text-[var(--text-muted)]">Checking</span>
                          </>
                        ) : ok ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#82be90]/25 bg-[#82be90]/10 px-2.5 py-0.5 text-[11.5px] text-[#82be90]">
                            <Check className="h-3 w-3" />
                            Ready
                          </span>
                        ) : (
                          <div className="flex items-center gap-2">
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d6b46a]/25 bg-[#d6b46a]/10 px-2.5 py-0.5 text-[11.5px] text-[#d6b46a]">
                              <AlertCircle className="h-3 w-3" />
                              Missing
                            </span>
                            <button
                              type="button"
                              disabled={installingId !== null}
                              onClick={() =>
                                handleInstallItem(botDepIdForGame(id), meta.botName)
                              }
                              className="btn-press inline-flex h-6.5 items-center gap-1 rounded-md bg-[var(--bg-elevated)] px-2 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
                            >
                              <Download className="h-3 w-3" />
                              <span>
                                {installingId === botDepIdForGame(id)
                                  ? "Installing..."
                                  : "Install"}
                              </span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}

                {/* Runner script row */}
                <div className="flex items-center justify-between gap-4 px-4 py-3.5 bg-[var(--bg-sidebar)]/55">
                  <div className="flex items-start gap-3 min-w-0">
                    <Terminal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[var(--text-primary)]">
                        Orchestrator runner
                      </div>
                      <div className="font-mono-tech mt-0.5 text-[11px] text-[var(--text-subtle)] truncate">
                        C:\Automation\run_gacha_dailies.ps1
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0">
                    {verifiedCount < totalChecks ? (
                      <span className="inline-flex items-center gap-2 text-[12px] text-[var(--text-muted)]">
                        <ThinkingOrb variant="braille" color="var(--text-muted)" />
                        Checking
                      </span>
                    ) : scan?.runner_script_found ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#82be90]/25 bg-[#82be90]/10 px-2.5 py-0.5 text-[11.5px] text-[#82be90]">
                        <Check className="h-3 w-3" />
                        Ready
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d6b46a]/25 bg-[#d6b46a]/10 px-2.5 py-0.5 text-[11.5px] text-[#d6b46a]">
                        <AlertCircle className="h-3 w-3" />
                        Not found
                      </span>
                    )}
                  </div>
                </div>

                {/* Missing system prerequisites (only shown on fresh PCs where tools are missing) */}
                {depsReport &&
                  depsReport.items
                    .filter((d) => d.category !== "bot" && !d.installed)
                    .map((dep) => (
                      <div
                        key={dep.id}
                        className="flex items-center justify-between gap-4 px-4 py-3 bg-[var(--bg-sidebar)]/40"
                      >
                        <div className="min-w-0">
                          <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                            {dep.name}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate">
                            {dep.description}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={installingId !== null || !dep.installable}
                          onClick={() => handleInstallItem(dep.id, dep.name)}
                          className="btn-press inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-[var(--bg-elevated)] px-2.5 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
                        >
                          <Download className="h-3 w-3" />
                          <span>
                            {installingId === dep.id ? "Installing..." : "Install"}
                          </span>
                        </button>
                      </div>
                    ))}
              </div>

              <div className="mt-6 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStep("games")}
                  className="btn-press inline-flex h-9 items-center rounded-lg border border-[var(--border-strong)]/65 bg-[var(--bg-canvas)]/84 backdrop-blur-sm px-3.5 text-[13px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)]/92 hover:text-[var(--text-primary)]"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={verifiedCount < totalChecks}
                  onClick={() => setStep("schedule")}
                  className="btn-press btn-tactile inline-flex h-9 items-center rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[13px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
                >
                  Continue
                </button>
              </div>
            </div>
          )}

          {step === "schedule" && (
            <div className="w-full max-w-[620px] animate-panel-enter">
              <h2 className="text-[24px] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
                Pick a schedule
              </h2>
              <p className="mt-1 text-[13.5px] text-[var(--text-muted)]">
                Synced directly with your Windows Task Scheduler job.
              </p>

              <div className="surface-card mt-5 grid grid-cols-3 rounded-2xl overflow-hidden divide-x divide-[var(--border-hairline)]">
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
                        "btn-press relative flex flex-col items-start justify-between p-5 text-left min-h-[158px] transition-colors duration-150",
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
                      <div className="mt-6">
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

              {scheduleMode === "daily" && (
                <div className="surface-card mt-4 flex items-center justify-between rounded-xl px-4 py-3">
                  <span className="text-[13px] text-[var(--text-secondary)]">
                    Daily start time
                  </span>
                  <input
                    type="time"
                    value={scheduleTime}
                    onChange={(e) => setScheduleTime(e.target.value)}
                    className="tabular-nums-ui rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[13px] text-[var(--text-primary)] outline-none"
                  />
                </div>
              )}

              <div className="mt-6 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStep("verify")}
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
  );
}
