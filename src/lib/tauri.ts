import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { GameId } from "./utils";

export interface GameProbe {
  id: GameId;
  display_name: string;
  bot_name: string;
  game_exe: string;
  game_detected: boolean;
  bot_exe: string;
  bot_detected: boolean;
  latest_screenshot: string | null;
}

export interface EnvironmentScan {
  automation_root: string;
  runner_script_found: boolean;
  games: GameProbe[];
}

export interface GameRunResult {
  game: string;
  display_name: string | null;
  status: string;
  exit_code: number | null;
  duration_sec: number | null;
  screenshot_path: string | null;
  cleaned_procs: string | null;
  error: string | null;
}

export interface RunRecord {
  mode: string | null;
  timestamp: string | null;
  exit_code: number | null;
  results: GameRunResult[];
  log_file?: string | null;
}

export interface LogFileContent {
  path: string;
  content: string;
}

export interface ScreenshotEntry {
  path: string;
  filename: string;
  game: string;
  timestamp_label: string;
}

export interface BotUpdateInfo {
  id: string;
  game_name: string;
  bot_name: string;
  repo: string;
  installed_version: string | null;
  latest_version: string | null;
  update_available: boolean;
  release_url: string;
  published_at: string | null;
  notes: string | null;
  notes_en: string | null;
  error: string | null;
}

export interface RunHistoryResponse {
  latest: RunRecord | null;
  runs: RunRecord[];
}

export interface ActiveRun {
  pid: number;
  game: string;
  started_at: string;
}

export interface RunnerLogEvent {
  line: string;
  stream: "stdout" | "stderr";
  game: string;
}

export interface RunnerStateEvent {
  running: boolean;
  game: string | null;
  exit_code: number | null;
  message: string | null;
}

export interface ScheduleInfo {
  exists: boolean;
  mode: "daily" | "logon" | "manual";
  time: string;
  state: string;
  next_run: string | null;
}

export function isTauriEnv(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function scanEnvironment(): Promise<EnvironmentScan> {
  if (!isTauriEnv()) {
    return {
      automation_root: "C:\\Automation",
      runner_script_found: true,
      games: [
        {
          id: "GenshinImpact",
          display_name: "Genshin Impact",
          bot_name: "BetterGI",
          game_exe: "D:\\Collapse\\GIGlb\\Genshin Impact game\\GenshinImpact.exe",
          game_detected: true,
          bot_exe: "C:\\Automation\\bots\\BetterGI\\BetterGI\\BetterGI.exe",
          bot_detected: true,
          latest_screenshot: null,
        },
        {
          id: "StarRail",
          display_name: "Honkai: Star Rail",
          bot_name: "March7thAssistant",
          game_exe: "D:\\Collapse\\SRGlb\\Games\\StarRail.exe",
          game_detected: true,
          bot_exe: "C:\\Automation\\bots\\run_hsr_dailies.cmd",
          bot_detected: true,
          latest_screenshot: null,
        },
        {
          id: "ZenlessZoneZero",
          display_name: "Zenless Zone Zero",
          bot_name: "OneDragon",
          game_exe: "D:\\Collapse\\ZZZGlb\\ZenlessZoneZero Game\\ZenlessZoneZero.exe",
          game_detected: true,
          bot_exe: "C:\\Automation\\bots\\run_zzz_onedragon.cmd",
          bot_detected: true,
          latest_screenshot: null,
        },
      ],
    };
  }
  return invoke<EnvironmentScan>("scan_environment");
}

export async function getRunHistory(): Promise<RunHistoryResponse> {
  if (!isTauriEnv()) {
    return { latest: null, runs: [] };
  }
  return invoke<RunHistoryResponse>("get_run_history");
}

export async function readRunLog(path: string): Promise<LogFileContent> {
  if (!isTauriEnv()) {
    return { path, content: "Run logs are available in the native app." };
  }
  return invoke<LogFileContent>("read_run_log", { path });
}

export async function readBotLog(game: GameId): Promise<LogFileContent> {
  if (!isTauriEnv()) {
    return { path: game, content: "Bot logs are available in the native app." };
  }
  return invoke<LogFileContent>("read_bot_log", { game });
}

export async function openAutomationFolder(): Promise<void> {
  if (!isTauriEnv()) return;
  return invoke<void>("open_automation_folder");
}

export async function launchBotUpdater(game: string): Promise<string> {
  if (!isTauriEnv()) return "Updater launched";
  return invoke<string>("launch_bot_updater", { game });
}

export async function listScreenshots(): Promise<ScreenshotEntry[]> {
  if (!isTauriEnv()) return [];
  return invoke<ScreenshotEntry[]>("list_screenshots");
}

export async function checkBotUpdates(): Promise<BotUpdateInfo[]> {
  if (!isTauriEnv()) return [];
  return invoke<BotUpdateInfo[]>("check_bot_updates");
}

const screenshotCache = new Map<string, string>();

export async function readScreenshotBase64(path: string): Promise<string> {
  if (!isTauriEnv()) {
    throw new Error("Screenshots are only available in the native app");
  }
  const cached = screenshotCache.get(path);
  if (cached) return cached;
  const dataUrl = await invoke<string>("read_screenshot_base64", { path });
  screenshotCache.set(path, dataUrl);
  return dataUrl;
}

export async function getRunnerStatus(): Promise<ActiveRun | null> {
  if (!isTauriEnv()) return null;
  return invoke<ActiveRun | null>("get_runner_status");
}

export async function runDailies(game: "All" | GameId): Promise<ActiveRun> {
  return invoke<ActiveRun>("run_dailies", { game });
}

export async function stopDailies(): Promise<void> {
  return invoke<void>("stop_dailies");
}

export async function cleanupProcesses(): Promise<string> {
  return invoke<string>("cleanup_processes");
}

export async function getSchedule(): Promise<ScheduleInfo> {
  if (!isTauriEnv()) {
    return {
      exists: true,
      mode: "daily",
      time: "04:00",
      state: "Ready",
      next_run: null,
    };
  }
  return invoke<ScheduleInfo>("get_schedule");
}

export async function setSchedule(
  mode: "daily" | "logon" | "manual",
  time: string
): Promise<ScheduleInfo> {
  if (!isTauriEnv()) {
    return { exists: true, mode, time, state: "Ready", next_run: null };
  }
  return invoke<ScheduleInfo>("set_schedule", { mode, time });
}

export async function setMinimizeToTray(enabled: boolean): Promise<void> {
  if (!isTauriEnv()) return;
  return invoke<void>("set_minimize_to_tray", { enabled });
}

export async function onRunnerLog(
  cb: (event: RunnerLogEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriEnv()) return () => {};
  return listen<RunnerLogEvent>("runner:log", (e) => cb(e.payload));
}

export async function onRunnerState(
  cb: (event: RunnerStateEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriEnv()) return () => {};
  return listen<RunnerStateEvent>("runner:state", (e) => cb(e.payload));
}
