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

export interface BetterGiSettings {
  auto_enter_game: boolean;
  linked_start: boolean;
  auto_disable_hdr: boolean;
  install_path: string;
  auto_skip_enabled: boolean;
  auto_claim_daily_rewards: boolean;
  auto_re_explore: boolean;
  quick_skip_dialogue: boolean;
  submit_goods: boolean;
  close_popups: boolean;
  auto_pick_enabled: boolean;
  auto_pick_fast_mode: boolean;
  pick_drops_after_fight: boolean;
  kazuha_pickup: boolean;
  fight_timeout: number;
  domain_name: string;
  party_name: string;
  auto_artifact_salvage: boolean;
  auto_eat: boolean;
  specify_resin_use: boolean;
  training_guide_calc_runs: boolean;
  mask_enabled: boolean;
  show_log_box: boolean;
  uid_cover_enabled: boolean;
  capture_mode: string;
  auto_fix_win11_bitblt: boolean;
}

export interface March7thSettings {
  power_enable: boolean;
  instance_type: string;
  instance_name: string;
  calyx_golden_preference: string;
  use_reserved_trailblaze_power: boolean;
  use_fuel: boolean;
  echo_of_war_enable: boolean;
  borrow_enable: boolean;
  daily_enable: boolean;
  daily_material_enable: boolean;
  reward_enable: boolean;
  reward_dispatch_enable: boolean;
  reward_mail_enable: boolean;
  reward_assist_enable: boolean;
  reward_quest_enable: boolean;
  reward_srpass_enable: boolean;
  reward_redemption_code_enable: boolean;
  activity_enable: boolean;
  activity_dailycheckin_enable: boolean;
  weekly_divergent_enable: boolean;
  currencywars_enable: boolean;
  forgottenhall_enable: boolean;
  purefiction_enable: boolean;
  apocalyptic_enable: boolean;
  relic_bag_cleanup_enable: boolean;
  break_down_level_four_relicset: boolean;
  after_finish: string;
  log_overlay_enable: boolean;
  exit_after_failure: boolean;
  check_update: boolean;
  game_path: string;
}

export interface OneDragonAppToggle {
  app_id: string;
  enabled: boolean;
}

export interface OneDragonSettings {
  game_language: string;
  game_region: string;
  game_path: string;
  charge_plan_loop: boolean;
  restore_charge: string;
  charge_category: string;
  charge_mission_type: string;
  charge_mission_name: string;
  apps: OneDragonAppToggle[];
}

export interface BotConfigResponse<T> {
  exists: boolean;
  path: string;
  settings: T | null;
}

export interface AutostartStatus {
  enabled: boolean;
  task_name: string;
  exe_path: string;
  state: string;
}

export interface HoyolabAccount {
  game: string;
  uid: string;
  nickname: string;
  region: string;
  region_name: string;
  level: number;
}

export interface HoyolabStatus {
  connected: boolean;
  accounts: HoyolabAccount[];
  selected_uids: Record<string, string>;
}

export interface GenshinNote {
  current_resin: number;
  max_resin: number;
  resin_recovery_time: number;
  finished_task_num: number;
  total_task_num: number;
  is_extra_task_reward_received: boolean;
  current_home_coin: number;
  max_home_coin: number;
  current_expedition_num: number;
  max_expedition_num: number;
  transformer_ready: boolean;
}

export interface StarRailNote {
  current_stamina: number;
  max_stamina: number;
  stamina_recover_time: number;
  current_reserve_stamina: number;
  current_train_score: number;
  max_train_score: number;
  accepted_epedition_num: number;
  total_expedition_num: number;
  current_rogue_score: number;
  max_rogue_score: number;
}

export interface ZzzNote {
  energy_current: number;
  energy_max: number;
  energy_restore_sec: number;
  vitality_current: number;
  vitality_max: number;
  card_sign: string;
  vhs_sale_state: string;
  bounty_num: number;
  bounty_total: number;
}

export interface HoyolabNotesResponse {
  connected: boolean;
  fetched_at: string;
  genshin: GenshinNote | null;
  star_rail: StarRailNote | null;
  zzz: ZzzNote | null;
  error: string | null;
}

/* ===========================
   PHASE 3: VISUAL ROUTINES
=========================== */

export type RoutineNodeType = "trigger" | "condition" | "game" | "action";

export interface RoutineNode {
  id: string;
  type: RoutineNodeType;
  position: { x: number; y: number };
  data: Record<string, unknown>;
}

export interface RoutineEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  label?: string | null;
}

export interface RoutineDocument {
  id: string;
  name: string;
  description?: string | null;
  icon?: string | null;
  color?: string | null;
  isDefault?: boolean;
  updatedAt: string;
  nodes: RoutineNode[];
  edges: RoutineEdge[];
}

export type RoutineNodeStatus =
  | "pending"
  | "running"
  | "success"
  | "failed"
  | "skipped";

export interface NodeStateEvent {
  routineId: string;
  nodeId: string;
  status: RoutineNodeStatus;
  detail?: string | null;
}

export interface RoutineStateEvent {
  running: boolean;
  routineId: string | null;
  routineName: string | null;
  hadFailure: boolean;
  message?: string | null;
}

export interface PowerCountdownEvent {
  active: boolean;
  action: "sleep" | "shutdown";
  secondsTotal: number;
  routineName: string;
}

export interface OverrideRecoveryReport {
  recovered: boolean;
  games: string[];
  message: string | null;
}

export interface RoutineScheduleStatus {
  routine_id: string;
  task_name: string;
  registered: boolean;
  mode: string;
  state: string;
  next_run: string | null;
}

export interface ActiveRoutineRun {
  routineId: string;
  routineName: string;
  startedAt: string;
  nodeStates: Record<string, RoutineNodeStatus>;
}

export interface GameDisplayLangSettings {
  game: GameId;
  available: boolean;
  width: number;
  height: number;
  fullscreen: boolean;
  text_language: string;
  audio_language: string;
  note?: string | null;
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

export async function launchBotUpdater(
  game: string,
  method: "silent" | "launcher" = "silent",
  mirror?: string
): Promise<string> {
  if (!isTauriEnv()) return "Updater launched";
  return invoke<string>("launch_bot_updater", { game, method, mirror: mirror ?? null });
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

export async function setWindowSizePreset(
  preset: "default" | "small",
  recenter = true
): Promise<void> {
  if (!isTauriEnv()) return;
  return invoke<void>("set_window_size_preset", { preset, recenter });
}

export async function setProcessLowPriority(low: boolean): Promise<void> {
  if (!isTauriEnv()) return;
  return invoke<void>("set_process_low_priority", { low });
}

export const DISCORD_RPC_APPS = {
  Halcyon: "1575574401481445406",
  GenshinImpact: "1575577444734210178",
  StarRail: "1575578430056046643",
  ZenlessZoneZero: "1575577892874748016",
} as const;

export const DISCORD_RPC_GAME_ASSETS: Record<GameId, string> = {
  GenshinImpact: "genshin",
  StarRail: "hsr",
  ZenlessZoneZero: "zzz",
};

export async function setDiscordRpc(params: {
  enabled: boolean;
  clientId?: string;
  details: string;
  activityState: string;
  largeImage?: string;
  largeText?: string;
  smallImage?: string;
  smallText?: string;
}): Promise<boolean> {
  if (!isTauriEnv()) return false;
  return invoke<boolean>("set_discord_rpc", {
    enabled: params.enabled,
    clientId: params.clientId || null,
    details: params.details,
    activityState: params.activityState,
    largeImage: params.largeImage || null,
    largeText: params.largeText || null,
    smallImage: params.smallImage || null,
    smallText: params.smallText || null,
  });
}

export async function clearDiscordRpc(): Promise<void> {
  if (!isTauriEnv()) return;
  return invoke<void>("clear_discord_rpc");
}

export async function getGameDisplayLang(
  game: GameId
): Promise<GameDisplayLangSettings> {
  if (!isTauriEnv()) {
    return {
      game,
      available: false,
      width: 1920,
      height: 1080,
      fullscreen: false,
      text_language: "en",
      audio_language: "en",
      note: "Available in desktop app",
    };
  }
  return invoke<GameDisplayLangSettings>("get_game_display_lang", { game });
}

export async function saveGameDisplayLang(
  settings: GameDisplayLangSettings
): Promise<void> {
  if (!isTauriEnv()) return;
  return invoke<void>("save_game_display_lang", { settings });
}

/* ===========================
   ROUTINES COMMANDS & EVENTS
=========================== */

export async function listRoutines(): Promise<RoutineDocument[]> {
  if (!isTauriEnv()) return [];
  return invoke<RoutineDocument[]>("list_routines");
}

export async function saveRoutine(
  routine: RoutineDocument
): Promise<RoutineDocument> {
  if (!isTauriEnv()) return routine;
  return invoke<RoutineDocument>("save_routine", { routine });
}

export async function deleteRoutine(id: string): Promise<void> {
  if (!isTauriEnv()) return;
  return invoke<void>("delete_routine", { id });
}

export async function getRoutineSchedule(
  routineId: string
): Promise<RoutineScheduleStatus> {
  if (!isTauriEnv()) {
    return {
      routine_id: routineId,
      task_name: `HalcyonRoutine_${routineId}`,
      registered: false,
      mode: "manual",
      state: "Not scheduled",
      next_run: null,
    };
  }
  return invoke<RoutineScheduleStatus>("get_routine_schedule", { routineId });
}

export async function syncRoutineSchedule(
  routineId: string
): Promise<RoutineScheduleStatus> {
  if (!isTauriEnv()) {
    return {
      routine_id: routineId,
      task_name: `HalcyonRoutine_${routineId}`,
      registered: true,
      mode: "daily",
      state: "Ready",
      next_run: null,
    };
  }
  return invoke<RoutineScheduleStatus>("sync_routine_schedule", { routineId });
}

export async function runRoutine(routineId: string): Promise<ActiveRoutineRun> {
  return invoke<ActiveRoutineRun>("run_routine", { routineId });
}

export async function stopRoutine(): Promise<void> {
  if (!isTauriEnv()) return;
  return invoke<void>("stop_routine");
}

export async function getActiveRoutine(): Promise<ActiveRoutineRun | null> {
  if (!isTauriEnv()) return null;
  return invoke<ActiveRoutineRun | null>("get_active_routine");
}

export async function recoverInterruptedOverrides(): Promise<OverrideRecoveryReport> {
  if (!isTauriEnv()) {
    return { recovered: false, games: [], message: null };
  }
  return invoke<OverrideRecoveryReport>("recover_interrupted_overrides");
}

export async function cancelPowerAction(): Promise<void> {
  if (!isTauriEnv()) return;
  return invoke<void>("cancel_power_action");
}

export async function executePowerActionNow(): Promise<void> {
  if (!isTauriEnv()) return;
  return invoke<void>("execute_power_action_now");
}

export async function onRoutineNodeState(
  cb: (event: NodeStateEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriEnv()) return () => {};
  return listen<NodeStateEvent>("routine:node_state", (e) => cb(e.payload));
}

export async function onRoutineState(
  cb: (event: RoutineStateEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriEnv()) return () => {};
  return listen<RoutineStateEvent>("routine:state", (e) => cb(e.payload));
}

export async function onPowerCountdown(
  cb: (event: PowerCountdownEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriEnv()) return () => {};
  return listen<PowerCountdownEvent>("routine:power_countdown", (e) =>
    cb(e.payload)
  );
}

export async function getBotConfig<T>(
  game: GameId
): Promise<BotConfigResponse<T>> {
  if (!isTauriEnv()) {
    return { exists: false, path: "Native app required", settings: null };
  }
  return invoke<BotConfigResponse<T>>("get_bot_config", { game });
}

export async function saveBotConfig(
  game: GameId,
  settings: unknown
): Promise<void> {
  if (!isTauriEnv()) return;
  return invoke<void>("save_bot_config", { game, settings });
}

export async function getAutostartStatus(): Promise<AutostartStatus> {
  if (!isTauriEnv()) {
    return {
      enabled: false,
      task_name: "HalcyonAutostart",
      exe_path: "",
      state: "Disabled",
    };
  }
  return invoke<AutostartStatus>("get_autostart_status");
}

export async function setAutostart(enabled: boolean): Promise<AutostartStatus> {
  if (!isTauriEnv()) {
    return {
      enabled,
      task_name: "HalcyonAutostart",
      exe_path: "",
      state: enabled ? "Ready" : "Disabled",
    };
  }
  return invoke<AutostartStatus>("set_autostart", { enabled });
}

export async function getHoyolabStatus(): Promise<HoyolabStatus> {
  if (!isTauriEnv()) {
    return { connected: false, accounts: [], selected_uids: {} };
  }
  return invoke<HoyolabStatus>("get_hoyolab_status");
}

export async function saveHoyolabCookie(cookie: string): Promise<HoyolabStatus> {
  if (!isTauriEnv()) {
    throw new Error("HoYoLAB connection requires the desktop app.");
  }
  return invoke<HoyolabStatus>("save_hoyolab_cookie", { cookie });
}

export async function setHoyolabAccount(
  game: GameId,
  uid: string
): Promise<HoyolabStatus> {
  if (!isTauriEnv()) {
    return { connected: false, accounts: [], selected_uids: {} };
  }
  return invoke<HoyolabStatus>("set_hoyolab_account", { game, uid });
}

export async function disconnectHoyolab(): Promise<void> {
  if (!isTauriEnv()) return;
  return invoke<void>("disconnect_hoyolab");
}

export async function fetchHoyolabNotes(): Promise<HoyolabNotesResponse> {
  if (!isTauriEnv()) {
    return {
      connected: false,
      fetched_at: "",
      genshin: null,
      star_rail: null,
      zzz: null,
      error: null,
    };
  }
  return invoke<HoyolabNotesResponse>("fetch_hoyolab_notes");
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
