import { motion } from "motion/react";
import {
  AlertCircle,
  ArrowDownCircle,
  CheckCircle2,
  Clock,
  Cpu,
  Layers,
  Monitor,
  XCircle,
} from "./icons";
import { instantTransition, snappySpring } from "../lib/motion";
import { useVisualPrefs } from "../lib/preferences";
import inteyvatImg from "../assets/inteyvat.webp";
import astralExpressImg from "../assets/astral-express.webp";
import bangbooImg from "../assets/bangboo.webp";
import arknightsImg from "../assets/arknights.webp";
import endfieldImg from "../assets/endfield.webp";
import fgoImg from "../assets/fgo.webp";
import wuwaImg from "../assets/wuwa.webp";
import nikkeImg from "../assets/nikke.webp";
import morimensImg from "../assets/morimens.webp";
import { BrailleArtCanvas, type BrailleMotif } from "./BrailleArtCanvas";
import { GameEnergyIcon } from "./GameEnergyIcon";
import { HoyolabCompactStats } from "./HoyolabWidgets";
import { ThinkingOrb } from "./ThinkingOrb";
import { cn } from "../lib/utils";
import type {
  ArknightsNotesResponse,
  BotUpdateInfo,
  EndfieldNotesResponse,
  FgoNotesResponse,
  GameProbe,
  GameRunResult,
  GameRuntimeEntry,
  HoyolabNotesResponse,
  MorimensNotesResponse,
  NikkeNotesResponse,
  WuwaProfile,
} from "../lib/tauri";
import {
  COMING_SOON_GAMES,
  GAMES,
  formatDuration,
  formatPlaytime,
  formatRelativeTimestamp,
  formatSessionClock,
  type ComingSoonGameId,
  type ComingSoonGameMeta,
  type GameId,
} from "../lib/utils";

const HOVER_ART: Record<
  GameId | ComingSoonGameId,
  { src?: string; motif: BrailleMotif; anchor: "bottom-right" | "center" }
> = {
  GenshinImpact: { src: inteyvatImg, motif: "genshin", anchor: "bottom-right" },
  StarRail: { src: astralExpressImg, motif: "hsr", anchor: "center" },
  ZenlessZoneZero: { src: bangbooImg, motif: "zzz", anchor: "center" },
  Arknights: { src: arknightsImg, motif: "arknights", anchor: "center" },
  Endfield: { src: endfieldImg, motif: "endfield", anchor: "center" },
  FateGrandOrder: { src: fgoImg, motif: "fgo", anchor: "center" },
  WutheringWaves: { src: wuwaImg, motif: "wuwa", anchor: "center" },
  Nikke: { src: nikkeImg, motif: "nikke", anchor: "center" },
  Morimens: { src: morimensImg, motif: "morimens", anchor: "center" },
};

export type HoveredSidebarGame =
  | {
      kind: "active";
      id: GameId;
      top: number;
    }
  | {
      kind: "comingSoon";
      id: ComingSoonGameId;
      top: number;
    };

interface GameHoverCardProps {
  hovered: HoveredSidebarGame;
  sidebarOpen?: boolean;
  probe?: GameProbe;
  latestRun?: { timestamp: string | null; result: GameRunResult };
  updateInfo?: BotUpdateInfo;
  hoyolabNotes?: HoyolabNotesResponse | null;
  endfieldNotes?: EndfieldNotesResponse | null;
  nikkeNotes?: NikkeNotesResponse | null;
  morimensProfile?: MorimensNotesResponse | null;
  wuwaProfile?: WuwaProfile | null;
  fgoProfile?: FgoNotesResponse | null;
  arknightsNotes?: ArknightsNotesResponse | null;
  runtime?: GameRuntimeEntry;
  isRunning: boolean;
  todayStatus?: "success" | "failed";
}

export function GameHoverCard({
  hovered,
  sidebarOpen = true,
  probe,
  latestRun,
  updateInfo,
  hoyolabNotes,
  endfieldNotes,
  nikkeNotes,
  morimensProfile,
  wuwaProfile,
  fgoProfile,
  arknightsNotes,
  runtime,
  isRunning,
  todayStatus,
}: GameHoverCardProps) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  // Clamp vertically so the card never clips past the bottom of the window
  const maxTop =
    typeof window !== "undefined" ? Math.max(48, window.innerHeight - 230) : 500;
  const clampedTop = Math.max(48, Math.min(hovered.top - 4, maxTop));
  const cardLeft = sidebarOpen ? 240 : 66;

  const art = HOVER_ART[hovered.id];

  if (hovered.kind === "comingSoon") {
    const meta = (COMING_SOON_GAMES as Record<string, ComingSoonGameMeta>)[hovered.id];
    if (!meta) return null;
    return (
      <motion.div
        key={`coming-${hovered.id}`}
        role="tooltip"
        initial={enableAnimations ? { opacity: 0, x: -5, scale: 0.97 } : false}
        animate={{ opacity: 1, x: 0, scale: 1 }}
        transition={enableAnimations ? snappySpring : instantTransition}
        style={{ top: clampedTop, left: cardLeft, transformOrigin: "left top" }}
        className="surface-card pointer-events-none fixed z-50 w-[296px] overflow-hidden rounded-xl border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[var(--shadow-popover)]"
      >
        {/* Clean editorial accent header strip */}
        <div
          className="relative overflow-hidden border-b border-[var(--border-subtle)] px-3.5 py-2.5"
          style={{
            background: `radial-gradient(ellipse 68% 130% at 0% 50%, ${meta.accent}18, transparent 72%)`,
          }}
        >
          <div className="relative z-10 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: meta.accent }}
              />
              <span className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)] truncate">
                {meta.name}
              </span>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] text-[var(--text-subtle)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--text-subtle)]" />
              <span>Coming soon</span>
            </span>
          </div>
        </div>

        <div
          className={cn(
            "relative overflow-hidden p-3.5 pt-2.5",
            showDitherTextures && "surface-dot-grid"
          )}
        >
          <div
            className="pointer-events-none absolute inset-y-0 right-0 w-[62%] opacity-40"
            style={{
              maskImage:
                "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.4) 38%, black 85%)",
              WebkitMaskImage:
                "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.4) 38%, black 85%)",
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

          <div className="relative z-10">
            <div className="space-y-1.5 text-[12px] text-[var(--text-secondary)]">
              <div className="flex items-center gap-2 min-w-0">
                <Cpu className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
                <span className="truncate">{meta.botName}</span>
              </div>
              <div className="flex items-center gap-2 min-w-0">
                <Layers className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
                <span className="text-[11.5px] text-[var(--text-muted)] truncate">
                  {meta.framework}
                </span>
              </div>
              <div className="flex items-center gap-2 min-w-0">
                <Monitor className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
                <span className="text-[var(--text-muted)] truncate">
                  {meta.platforms}
                </span>
              </div>
            </div>

            <div className="mt-2.5 border-t border-[var(--border-subtle)] pt-2 text-[11.5px] leading-snug text-[var(--text-muted)]">
              {meta.tagline}
            </div>
          </div>
        </div>
      </motion.div>
    );
  }

  const meta = GAMES[hovered.id];
  const lastResult = latestRun?.result;
  const botMissing = !meta.launcherOnly && probe ? !probe.bot_detected : false;
  const gameMissing = probe ? !probe.game_detected : false;

  return (
    <motion.div
      key={`active-${hovered.id}`}
      role="tooltip"
      initial={enableAnimations ? { opacity: 0, x: -5, scale: 0.97 } : false}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      transition={enableAnimations ? snappySpring : instantTransition}
      style={{ top: clampedTop, left: cardLeft, transformOrigin: "left top" }}
      className="surface-card pointer-events-none fixed z-50 w-[300px] overflow-hidden rounded-xl border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[var(--shadow-popover)]"
    >
      {/* Clean editorial accent header strip (never clashes with Braille art below) */}
      <div
        className="relative overflow-hidden border-b border-[var(--border-subtle)] px-3.5 py-2.5"
        style={{
          background: `radial-gradient(ellipse 68% 130% at 0% 50%, ${meta.accent}18, transparent 72%)`,
        }}
      >
        <div className="relative z-10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: meta.accent }}
            />
            <span className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)] truncate">
              {meta.name}
            </span>
          </div>

          {runtime?.running ? (
            <span
              className="tabular-nums-ui inline-flex shrink-0 items-center gap-1.5 text-[11px] font-medium"
              style={{ color: meta.accent }}
            >
              <ThinkingOrb variant="braille" color={meta.accent} />
              <span>Playing</span>
              <span className="opacity-85">
                {formatSessionClock(runtime.current_session_secs)}
              </span>
            </span>
          ) : meta.launcherOnly ? (
            <span
              className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-medium"
              style={{ color: meta.accent }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: meta.accent }}
              />
              <span>Launcher</span>
            </span>
          ) : isRunning ? (
            <span
              className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-medium"
              style={{ color: meta.accent }}
            >
              <ThinkingOrb variant="braille" color={meta.accent} />
              <span>Running</span>
            </span>
          ) : todayStatus === "success" ? (
            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[var(--tone-success)]">
              <CheckCircle2 className="h-3 w-3" />
              <span>Done today</span>
            </span>
          ) : todayStatus === "failed" ? (
            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[var(--tone-warning)]">
              <XCircle className="h-3 w-3" />
              <span>Needs attention</span>
            </span>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] text-[var(--text-subtle)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--text-subtle)]/75" />
              <span>Idle</span>
            </span>
          )}
        </div>
      </div>

      {/* Metadata rows + subtle right-aligned Braille art watermark */}
      <div
        className={cn(
          "relative overflow-hidden p-3.5 pt-2.5",
          showDitherTextures && "surface-dot-grid"
        )}
      >
        <div
          className="pointer-events-none absolute inset-y-0 right-0 w-[62%] opacity-40"
          style={{
            maskImage:
              "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.4) 38%, black 85%)",
            WebkitMaskImage:
              "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.4) 38%, black 85%)",
          }}
        >
          <BrailleArtCanvas
            imageSrc={art.src}
            motif={art.motif}
            anchor={art.anchor}
            active={isRunning}
            density="card"
            className="h-full w-full"
          />
        </div>

        <div className="relative z-10">
          <div className="space-y-1.5 text-[12px] text-[var(--text-secondary)]">
            <div className="flex items-center gap-2 min-w-0">
              <Cpu className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
              <span className="truncate">{meta.botName}</span>
              {updateInfo?.installed_version && (
                <span className="font-mono-tech shrink-0 text-[11px] text-[var(--text-subtle)]">
                  {updateInfo.installed_version}
                </span>
              )}
            </div>

            {!meta.launcherOnly ? (
              <div className="flex items-center gap-2 min-w-0">
                <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
                {lastResult ? (
                  <span className="truncate text-[var(--text-muted)]">
                    Last run{" "}
                    <span className="text-[var(--text-secondary)]">
                      {formatRelativeTimestamp(latestRun?.timestamp)}
                    </span>
                    {lastResult.duration_sec ? (
                      <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                        {" "}
                        ({formatDuration(lastResult.duration_sec)})
                      </span>
                    ) : null}
                  </span>
                ) : (
                  <span className="text-[var(--text-subtle)]">No runs recorded yet</span>
                )}
              </div>
            ) : hovered.id === "Morimens" && morimensProfile?.profile ? (
              <div className="flex items-center gap-2 min-w-0">
                <Layers className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
                <span className="flex items-baseline gap-2 min-w-0">
                  <span className="truncate text-[var(--text-secondary)]">
                    {morimensProfile.profile.name}
                  </span>
                  <span className="tabular-nums-ui shrink-0 text-[11px] text-[var(--text-muted)]">
                    Lv. {morimensProfile.profile.level}
                  </span>
                </span>
              </div>
            ) : hovered.id === "WutheringWaves" && wuwaProfile?.connected ? (
              <>
                <div className="flex items-center gap-2 min-w-0">
                  <Layers className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
                  <span className="flex items-baseline gap-2 min-w-0">
                    <span className="truncate text-[var(--text-secondary)]">
                      {wuwaProfile.name || "Rover"}
                    </span>
                    {wuwaProfile.level > 0 && (
                      <span className="tabular-nums-ui shrink-0 text-[11px] text-[var(--text-muted)]">
                        UL {wuwaProfile.level}
                      </span>
                    )}
                  </span>
                </div>
                <div className="tabular-nums-ui flex items-center gap-2 min-w-0 text-[var(--text-muted)]">
                  <GameEnergyIcon
                    gameId="WutheringWaves"
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: meta.accent }}
                  />
                  <span className="truncate">
                    <span
                      className={
                        wuwaProfile.waveplates >= 200
                          ? "font-medium text-[var(--tone-warning)]"
                          : "text-[var(--text-secondary)]"
                      }
                    >
                      {wuwaProfile.waveplates}/
                      {wuwaProfile.max_waveplates > 0 ? wuwaProfile.max_waveplates : 240}
                    </span>{" "}
                    Waveplates
                    {wuwaProfile.stored_waveplates > 0 && (
                      <span className="text-[var(--text-subtle)]">
                        {" "}
                        (+{wuwaProfile.stored_waveplates} solvent)
                      </span>
                    )}
                  </span>
                </div>
              </>
            ) : hovered.id === "FateGrandOrder" && fgoProfile?.connected && fgoProfile.profile ? (
              (() => {
                const fp = fgoProfile.profile;
                const deckCount = fp.decks.length;
                const activeCount = fp.active_events.length + fp.active_campaigns.length;
                return (
                  <>
                    <div className="flex items-center gap-2 min-w-0">
                      <Layers className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
                      <span className="flex items-baseline gap-2 min-w-0">
                        <span className="truncate text-[var(--text-secondary)]">
                          {fp.account.master_name || "Master"}
                        </span>
                        {fp.account.master_level > 0 && (
                          <span className="tabular-nums-ui shrink-0 text-[11px] text-[var(--text-muted)]">
                            Lv. {fp.account.master_level}
                          </span>
                        )}
                        <span className="font-mono-tech shrink-0 text-[10.5px] text-[var(--text-subtle)]">
                          {fp.account.region}
                        </span>
                      </span>
                    </div>
                    <div className="tabular-nums-ui flex items-center gap-2 min-w-0 text-[var(--text-muted)]">
                      <GameEnergyIcon
                        gameId="FateGrandOrder"
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: meta.accent }}
                      />
                      <span className="truncate">
                        {deckCount > 0 ? (
                          <span className="text-[var(--text-secondary)]">
                            {deckCount} support {deckCount === 1 ? "deck" : "decks"}
                          </span>
                        ) : (
                          <span>Chaldea connected</span>
                        )}
                        {activeCount > 0 && (
                          <span className="text-[var(--text-subtle)]">
                            {" "}
                            · {activeCount} active {activeCount === 1 ? "event" : "events"}
                          </span>
                        )}
                      </span>
                    </div>
                  </>
                );
              })()
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                <Monitor className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
                <span className="truncate text-[var(--text-muted)]">
                  {hovered.id === "WutheringWaves"
                    ? "Direct launcher & Kuro Pass dossier"
                    : hovered.id === "FateGrandOrder"
                    ? "Chaldea Master dossier & Rayshift hub"
                    : "Launcher only (anti-bot policy)"}
                </span>
              </div>
            )}

            {runtime && runtime.total_seconds > 0 && (
              <div className="tabular-nums-ui flex items-center gap-2 min-w-0 text-[var(--text-muted)]">
                <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
                <span className="truncate">
                  <span className="text-[var(--text-secondary)]">
                    {formatPlaytime(runtime.total_seconds)}
                  </span>{" "}
                  played
                  {runtime.today_seconds > 0 && (
                    <span className="text-[var(--text-subtle)]">
                      {" "}
                      ({formatPlaytime(runtime.today_seconds)} today)
                    </span>
                  )}
                </span>
              </div>
            )}

            {updateInfo?.update_available && (
              <div className="flex items-center gap-2 text-[var(--tone-warning)]">
                <ArrowDownCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  Update available
                  {updateInfo.latest_version ? ` (${updateInfo.latest_version})` : ""}
                </span>
              </div>
            )}

            {(botMissing || gameMissing) && (
              <div className="flex items-center gap-2 text-[var(--tone-warning)]">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  {botMissing
                    ? `${meta.botName} executable not found`
                    : "Game installation not detected"}
                </span>
              </div>
            )}

            {(hoyolabNotes?.connected ||
              (hovered.id === "Endfield" && endfieldNotes?.connected) ||
              (hovered.id === "Nikke" && nikkeNotes?.connected) ||
              (hovered.id === "Arknights" && arknightsNotes?.connected)) && (
              <div className="pt-1">
                <HoyolabCompactStats
                  gameId={hovered.id}
                  notes={hoyolabNotes ?? null}
                  endfieldNotes={endfieldNotes}
                  nikkeNotes={nikkeNotes}
                  arknightsNotes={arknightsNotes}
                />
              </div>
            )}
          </div>

          <div className="mt-2.5 border-t border-white/[0.06] pt-2 text-[11.5px] leading-snug text-[var(--text-muted)]">
            {meta.tagline}
          </div>
        </div>
      </div>
    </motion.div>
  );
}
