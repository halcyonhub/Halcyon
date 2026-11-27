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

export interface MaaEndSettings {
  preset: string;
  controller_mode: string;
  game_path: string;
  visit_friends: boolean;
  dijiang_rewards: boolean;
  credit_shopping: boolean;
  delivery_jobs: boolean;
  sell_product: boolean;
  daily_rewards: boolean;
  protocol_space: boolean;
  protocol_space_runs: string;
  auto_essence: boolean;
  auto_check_in: boolean;
  after_finish: string;
}

export interface MaaSettings {
  server: string;
  stage: string;
  use_medicine: number;
  use_stone: number;
  startup_auto_fight: boolean;
  auto_recruit: boolean;
  recruit_expedite: boolean;
  infra_auto_shift: boolean;
  mall_credit_fight: boolean;
  award_daily: boolean;
  roguelike_enable: boolean;
  roguelike_theme: string;
  after_finish: string;
  game_path: string;
}

export interface NkasSettings {
  server: string;
  outpost_reward: boolean;
  outpost_dispatch: boolean;
  shop_general: boolean;
  shop_arena: boolean;
  advise: boolean;
  simulation_room: boolean;
  tribe_tower: boolean;
  rookie_arena: boolean;
  interception: boolean;
  daily_missions: boolean;
  after_finish: string;
  game_path: string;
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

export interface HoyolabGameCheckin {
  signed: boolean;
  total_days: number;
}

export interface HoyolabCheckinStatus {
  connected: boolean;
  genshin: HoyolabGameCheckin | null;
  star_rail: HoyolabGameCheckin | null;
  zzz: HoyolabGameCheckin | null;
}

export interface HoyolabCheckinResult {
  game: string;
  success: boolean;
  already_claimed: boolean;
  message: string;
}

export interface EndgameModeEntry {
  id: string;
  game: GameId;
  name: string;
  progress: number;
  max_progress: number;
  progress_label: string;
  detail: string;
  end_time: number;
  cleared: boolean;
}

export interface EndgameSummaryResponse {
  connected: boolean;
  fetched_at: string;
  modes: EndgameModeEntry[];
}

export interface HalcyonUpdateInfo {
  current_version: string;
  latest_version: string | null;
  update_available: boolean;
  release_url: string;
  release_notes: string | null;
  published_at: string | null;
  error: string | null;
}

export interface RedeemCodeEntry {
  code: string;
  game: "GenshinImpact" | "StarRail" | "ZenlessZoneZero";
  rewards: string;
}

export interface RedeemCodeResult {
  code: string;
  game: string;
  success: boolean;
  already_claimed: boolean;
  message: string;
}

export interface DryRunNodeResult {
  nodeId: string;
  status: string;
  detail: string;
}

export interface RoutineDryRunResult {
  nodes: DryRunNodeResult[];
  summary: string;
}

export interface FiveStarEntry {
  name: string;
  pity: number;
  time: string;
  is_standard: boolean;
}

export interface BannerPitySummary {
  key: string;
  label: string;
  current_pity: number;
  hard_pity: number;
  four_star_pity: number;
  total_pulls: number;
  avg_pity: number | null;
  guaranteed: boolean;
  recent_five_stars: FiveStarEntry[];
}

export interface GamePitySummary {
  game: "GenshinImpact" | "StarRail" | "ZenlessZoneZero";
  synced_at: string | null;
  total_pulls: number;
  banners: BannerPitySummary[];
}

export interface GamePathOverride {
  game_exe: string;
  bot_exe: string;
}

export interface PathsConfig {
  automation_root: string;
  runner_script: string;
  games: Record<string, GamePathOverride>;
}

export interface DependencyItem {
  id: string;
  name: string;
  category: "system" | "workspace" | "bot";
  installed: boolean;
  version_or_path: string | null;
  description: string;
  installable: boolean;
}

export interface SystemSetupReport {
  winget_available: boolean;
  items: DependencyItem[];
}

export interface EndfieldAccount {
  role_id: string;
  server_id: string;
  server_name: string;
  nickname: string;
  level: number;
  sk_game_role: string;
}

export interface EndfieldStatus {
  connected: boolean;
  accounts: EndfieldAccount[];
  selected_role_id: string | null;
}

export interface EndfieldNote {
  nickname: string;
  server_name: string;
  level: number;
  world_level: number;
  current_sanity: number;
  max_sanity: number;
  sanity_recovery_sec: number;
  daily_activation: number;
  max_daily_activation: number;
  bp_level: number;
  bp_max_level: number;
  char_count: number;
  weapon_count: number;
  spaceship_rooms: number;
  attendance_done: boolean;
  attendance_days: number;
}

export interface EndfieldNotesResponse {
  connected: boolean;
  fetched_at: string;
  note: EndfieldNote | null;
  error: string | null;
}

export interface EndfieldAttendanceResult {
  success: boolean;
  already_claimed: boolean;
  message: string;
  awards: string[];
}

export interface NikkeAccount {
  game_uid: string;
  area_id: number;
  server_name: string;
  nickname: string;
  commander_level: number;
  intl_openid: string;
}

export interface NikkeStatus {
  connected: boolean;
  account: NikkeAccount | null;
}

export interface NikkeNote {
  nickname: string;
  game_uid: string;
  server_name: string;
  commander_level: number;
  synchro_level: number;
  outpost_level: number;
  normal_campaign: string;
  hard_campaign: string;
  nikke_count: number;
  top_combat: number;
  union_name: string;
}

export interface NikkeNotesResponse {
  connected: boolean;
  fetched_at: string;
  note: NikkeNote | null;
  error: string | null;
}

export interface ArknightsAccount {
  uid: string;
  channel_uid: string;
  server: string;
  server_name: string;
  nickname: string;
  level: number;
  email?: string | null;
}

export interface ArknightsStatus {
  connected: boolean;
  account: ArknightsAccount | null;
}

export interface ArknightsNote {
  nickname: string;
  uid: string;
  server_name: string;
  level: number;
  current_ap: number;
  max_ap: number;
  ap_recovery_sec: number;
  last_ap_add_time: number;
  lmd: number;
  orundum: number;
  originite_prime: number;
  recruit_active: number;
  recruit_total: number;
  recruit_finished: number;
  operator_count: number;
  base_drones: number;
  base_drones_max: number;
  weekly_orundum_current?: number;
  weekly_orundum_max?: number;
  projected_while_playing: boolean;
}

export interface ArknightsNotesResponse {
  connected: boolean;
  fetched_at: string;
  note: ArknightsNote | null;
  error: string | null;
}

export interface WebhookConfig {
  enabled: boolean;
  url: string;
  notify_on_run_complete: boolean;
  notify_on_routine_complete: boolean;
  notify_on_failure: boolean;
  mention_on_failure: string;
  include_screenshot: boolean;
}

export interface RemoteAccessStatus {
  bridge_running: boolean;
  bridge_url: string;
  tailscale_installed: boolean;
  tailscale_online: boolean;
  tailscale_serve_active: boolean;
  tailscale_dns: string | null;
  tailscale_ip: string | null;
  https_url: string | null;
  http_ip_url: string | null;
}

export interface GenshinGraphicsSettings {
  gamma: number;
  render_scale: number;
  anti_aliasing: number;
  anisotropic_filtering: number;
  shadow_quality: number;
  visual_effects: number;
  sfx_quality: number;
  environment_detail: number;
  motion_blur: number;
  crowd_density: number;
  subsurface_scattering: number;
  teammate_effects: number;
  global_illumination: number;
  volumetric_fog: boolean;
  reflection: boolean;
  bloom: boolean;
  regional_party_bg: boolean;
  dynamic_char_resolution: boolean;
}

export interface HoyoModelGraphicsSettings {
  render_scale: number;
  aa_mode: number;
  resolution_quality: number;
  shadow_quality: number;
  light_quality: number;
  character_quality: number;
  env_detail_quality: number;
  reflection_quality: number;
  sfx_quality: number;
  bloom_quality: number;
  enable_self_shadow: number;
  enable_half_res_transparent: boolean;
  dlss_quality: number | null;
}

export interface EndfieldGraphicsSettings {
  quality_preset: number;
  custom_quality: boolean;
  frame_rate_mode: number;
  frame_gen: number;
  chromatic_aberration: boolean;
  controller_motion: boolean;
  controller_trigger_effect: boolean;
}

export interface ArknightsGraphicsSettings {
  performance_rate: number;
  antialiasing: boolean;
  bloom: boolean;
  pause_video_when_hidden: boolean;
}

export interface FullGameSettings {
  game: GameId;
  available: boolean;
  registry_path: string;
  note: string | null;
  width: number;
  height: number;
  display_mode: "windowed" | "borderless" | "fullscreen";
  use_custom_resolution: boolean;
  use_resizable_window: boolean;
  vsync: boolean;
  fps: number;
  boost_game_priority: boolean;
  enable_hdr: boolean;
  master_volume: number;
  bgm_volume: number;
  sfx_volume: number;
  voice_volume: number;
  full_dynamic_range: boolean;
  use_surround_sound: boolean;
  mute_when_minimized: boolean;
  text_language: string;
  audio_language: string;
  use_custom_args: boolean;
  custom_args: string;
  genshin_graphics: GenshinGraphicsSettings | null;
  hoyo_model_graphics: HoyoModelGraphicsSettings | null;
  endfield_graphics: EndfieldGraphicsSettings | null;
  arknights_graphics: ArknightsGraphicsSettings | null;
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

interface BridgeEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

async function callBackend<T>(
  cmd: string,
  args?: Record<string, unknown>
): Promise<T> {
  if (isTauriEnv()) {
    return invoke<T>(cmd, args);
  }
  const resp = await fetch(`/api/${cmd}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args ?? {}),
  });
  if (!resp.ok) {
    throw new Error(`Halcyon bridge unavailable (HTTP ${resp.status})`);
  }
  const envelope = (await resp.json()) as BridgeEnvelope<T>;
  if (!envelope.ok) {
    throw new Error(envelope.error || `Command '${cmd}' failed`);
  }
  return envelope.data as T;
}

type BridgeListener = (payload: unknown) => void;
const bridgeListeners = new Map<string, Set<BridgeListener>>();
let sharedEventSource: EventSource | null = null;

function ensureBridgeEventSource(): EventSource | null {
  if (typeof window === "undefined" || typeof EventSource === "undefined") {
    return null;
  }
  if (!sharedEventSource) {
    sharedEventSource = new EventSource("/api/events");
  }
  return sharedEventSource;
}

function subscribeBridgeEvent<T>(
  eventName: string,
  cb: (payload: T) => void
): UnlistenFn {
  const es = ensureBridgeEventSource();
  if (!es) return () => {};

  let set = bridgeListeners.get(eventName);
  if (!set) {
    set = new Set();
    bridgeListeners.set(eventName, set);
    es.addEventListener(eventName, (ev) => {
      const msg = ev as MessageEvent<string>;
      let parsed: unknown;
      try {
        parsed = JSON.parse(msg.data);
      } catch {
        return;
      }
      const handlers = bridgeListeners.get(eventName);
      if (handlers) {
        for (const fn of handlers) {
          fn(parsed);
        }
      }
    });
  }

  const wrapped: BridgeListener = (payload) => cb(payload as T);
  set.add(wrapped);

  return () => {
    set?.delete(wrapped);
  };
}

export async function scanEnvironment(): Promise<EnvironmentScan> {
  return callBackend<EnvironmentScan>("scan_environment");
}

export async function getRunHistory(): Promise<RunHistoryResponse> {
  return callBackend<RunHistoryResponse>("get_run_history");
}

export async function readRunLog(path: string): Promise<LogFileContent> {
  return callBackend<LogFileContent>("read_run_log", { path });
}

export async function readBotLog(game: GameId): Promise<LogFileContent> {
  return callBackend<LogFileContent>("read_bot_log", { game });
}

export async function openAutomationFolder(): Promise<void> {
  return callBackend<void>("open_automation_folder");
}

export async function launchBotUpdater(
  game: string,
  method: "silent" | "launcher" = "silent",
  mirror?: string
): Promise<string> {
  return callBackend<string>("launch_bot_updater", {
    game,
    method,
    mirror: mirror ?? null,
  });
}

export async function listScreenshots(): Promise<ScreenshotEntry[]> {
  return callBackend<ScreenshotEntry[]>("list_screenshots");
}

export async function checkBotUpdates(): Promise<BotUpdateInfo[]> {
  return callBackend<BotUpdateInfo[]>("check_bot_updates");
}

const screenshotCache = new Map<string, string>();

export async function readScreenshotBase64(path: string): Promise<string> {
  const cached = screenshotCache.get(path);
  if (cached) return cached;
  const dataUrl = await callBackend<string>("read_screenshot_base64", { path });
  screenshotCache.set(path, dataUrl);
  return dataUrl;
}

export async function captureDesktopScreenBase64(): Promise<string> {
  return callBackend<string>("capture_desktop_screen_base64");
}

export async function getRunnerStatus(): Promise<ActiveRun | null> {
  return callBackend<ActiveRun | null>("get_runner_status");
}

export async function runDailies(game: "All" | GameId): Promise<ActiveRun> {
  return callBackend<ActiveRun>("run_dailies", { game });
}

export async function launchGame(game: GameId): Promise<string> {
  return callBackend<string>("launch_game", { game });
}

export async function stopDailies(): Promise<void> {
  return callBackend<void>("stop_dailies");
}

export async function cleanupProcesses(): Promise<string> {
  return callBackend<string>("cleanup_processes");
}

export async function getSchedule(): Promise<ScheduleInfo> {
  return callBackend<ScheduleInfo>("get_schedule");
}

export async function setSchedule(
  mode: "daily" | "logon" | "manual",
  time: string
): Promise<ScheduleInfo> {
  return callBackend<ScheduleInfo>("set_schedule", { mode, time });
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
  Endfield: "1575574401481445406",
  Arknights: "1575574401481445406",
  Nikke: "1575574401481445406",
} as const;

export const DISCORD_RPC_GAME_ASSETS: Record<GameId, string> = {
  GenshinImpact: "genshin",
  StarRail: "hsr",
  ZenlessZoneZero: "zzz",
  Endfield: "endfield",
  Arknights: "arknights",
  Nikke: "nikke",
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
  return callBackend<boolean>("set_discord_rpc", {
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
  return callBackend<void>("clear_discord_rpc");
}

export async function getGameDisplayLang(
  game: GameId
): Promise<GameDisplayLangSettings> {
  return callBackend<GameDisplayLangSettings>("get_game_display_lang", {
    game,
  });
}

export async function saveGameDisplayLang(
  settings: GameDisplayLangSettings
): Promise<void> {
  return callBackend<void>("save_game_display_lang", { settings });
}

export async function getFullGameSettings(
  game: GameId
): Promise<FullGameSettings> {
  return callBackend<FullGameSettings>("get_full_game_settings", { game });
}

export async function saveFullGameSettings(
  settings: FullGameSettings
): Promise<void> {
  return callBackend<void>("save_full_game_settings", { settings });
}

/* ===========================
   ROUTINES COMMANDS & EVENTS
=========================== */

export async function listRoutines(): Promise<RoutineDocument[]> {
  return callBackend<RoutineDocument[]>("list_routines");
}

export async function saveRoutine(
  routine: RoutineDocument
): Promise<RoutineDocument> {
  return callBackend<RoutineDocument>("save_routine", { routine });
}

export async function deleteRoutine(id: string): Promise<void> {
  return callBackend<void>("delete_routine", { id });
}

export async function getRoutineSchedule(
  routineId: string
): Promise<RoutineScheduleStatus> {
  return callBackend<RoutineScheduleStatus>("get_routine_schedule", {
    routineId,
  });
}

export async function syncRoutineSchedule(
  routineId: string
): Promise<RoutineScheduleStatus> {
  return callBackend<RoutineScheduleStatus>("sync_routine_schedule", {
    routineId,
  });
}

export async function runRoutine(routineId: string): Promise<ActiveRoutineRun> {
  return callBackend<ActiveRoutineRun>("run_routine", { routineId });
}

export async function stopRoutine(): Promise<void> {
  return callBackend<void>("stop_routine");
}

export async function getActiveRoutine(): Promise<ActiveRoutineRun | null> {
  return callBackend<ActiveRoutineRun | null>("get_active_routine");
}

export async function recoverInterruptedOverrides(): Promise<OverrideRecoveryReport> {
  return callBackend<OverrideRecoveryReport>("recover_interrupted_overrides");
}

export async function cancelPowerAction(): Promise<void> {
  return callBackend<void>("cancel_power_action");
}

export async function executePowerActionNow(): Promise<void> {
  return callBackend<void>("execute_power_action_now");
}

export async function onRoutineNodeState(
  cb: (event: NodeStateEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriEnv()) {
    return subscribeBridgeEvent<NodeStateEvent>("routine:node_state", cb);
  }
  return listen<NodeStateEvent>("routine:node_state", (e) => cb(e.payload));
}

export async function onRoutineState(
  cb: (event: RoutineStateEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriEnv()) {
    return subscribeBridgeEvent<RoutineStateEvent>("routine:state", cb);
  }
  return listen<RoutineStateEvent>("routine:state", (e) => cb(e.payload));
}

export async function onPowerCountdown(
  cb: (event: PowerCountdownEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriEnv()) {
    return subscribeBridgeEvent<PowerCountdownEvent>(
      "routine:power_countdown",
      cb
    );
  }
  return listen<PowerCountdownEvent>("routine:power_countdown", (e) =>
    cb(e.payload)
  );
}

export async function getBotConfig<T>(
  game: GameId
): Promise<BotConfigResponse<T>> {
  return callBackend<BotConfigResponse<T>>("get_bot_config", { game });
}

export async function saveBotConfig(
  game: GameId,
  settings: unknown
): Promise<void> {
  return callBackend<void>("save_bot_config", { game, settings });
}

export async function getAutostartStatus(): Promise<AutostartStatus> {
  return callBackend<AutostartStatus>("get_autostart_status");
}

export async function setAutostart(enabled: boolean): Promise<AutostartStatus> {
  return callBackend<AutostartStatus>("set_autostart", { enabled });
}

export async function getHoyolabStatus(): Promise<HoyolabStatus> {
  return callBackend<HoyolabStatus>("get_hoyolab_status");
}

export async function saveHoyolabCookie(cookie: string): Promise<HoyolabStatus> {
  return callBackend<HoyolabStatus>("save_hoyolab_cookie", { cookie });
}

export async function setHoyolabAccount(
  game: GameId,
  uid: string
): Promise<HoyolabStatus> {
  return callBackend<HoyolabStatus>("set_hoyolab_account", { game, uid });
}

export async function disconnectHoyolab(): Promise<void> {
  return callBackend<void>("disconnect_hoyolab");
}

export async function fetchHoyolabNotes(): Promise<HoyolabNotesResponse> {
  return callBackend<HoyolabNotesResponse>("fetch_hoyolab_notes");
}

export async function fetchHoyolabEndgame(): Promise<EndgameSummaryResponse> {
  return callBackend<EndgameSummaryResponse>("fetch_hoyolab_endgame");
}

export async function checkHalcyonUpdate(): Promise<HalcyonUpdateInfo> {
  return callBackend<HalcyonUpdateInfo>("check_halcyon_update");
}

export async function exportHalcyonBackup(): Promise<string> {
  return callBackend<string>("export_halcyon_backup");
}

export async function importHalcyonBackup(jsonStr: string): Promise<string> {
  return callBackend<string>("import_halcyon_backup", { jsonStr });
}

export async function sendStaminaAlert(params: {
  game: string;
  resourceName: string;
  current: number;
  max: number;
  recoverySec: number;
}): Promise<boolean> {
  return callBackend<boolean>("send_stamina_alert", params);
}

export async function sendEndgameAlert(params: {
  game: string;
  modeName: string;
  progressLabel: string;
  hoursLeft: number;
}): Promise<boolean> {
  return callBackend<boolean>("send_endgame_alert", params);
}

export async function fetchActiveRedeemCodes(): Promise<RedeemCodeEntry[]> {
  return callBackend<RedeemCodeEntry[]>("fetch_active_redeem_codes");
}

export async function redeemHoyolabCode(
  game: "GenshinImpact" | "StarRail" | "ZenlessZoneZero",
  code: string
): Promise<RedeemCodeResult> {
  return callBackend<RedeemCodeResult>("redeem_hoyolab_code", { game, code });
}

export async function dryRunRoutine(
  routine: RoutineDocument
): Promise<RoutineDryRunResult> {
  return callBackend<RoutineDryRunResult>("dry_run_routine", { routine });
}

export async function getPitySummary(): Promise<GamePitySummary[]> {
  return callBackend<GamePitySummary[]>("get_pity_summary");
}

export async function syncPityFromWebcache(
  game: "GenshinImpact" | "StarRail" | "ZenlessZoneZero"
): Promise<GamePitySummary> {
  return callBackend<GamePitySummary>("sync_pity_from_webcache", { game });
}

export async function getHoyolabCheckinStatus(): Promise<HoyolabCheckinStatus> {
  return callBackend<HoyolabCheckinStatus>("get_hoyolab_checkin_status");
}

export async function claimHoyolabCheckin(
  game: "GenshinImpact" | "StarRail" | "ZenlessZoneZero"
): Promise<HoyolabCheckinResult> {
  return callBackend<HoyolabCheckinResult>("claim_hoyolab_checkin", { game });
}

export async function getPathsConfig(): Promise<PathsConfig> {
  return callBackend<PathsConfig>("get_paths_config");
}

export async function savePathsConfig(
  config: PathsConfig
): Promise<PathsConfig> {
  return callBackend<PathsConfig>("save_paths_config", { config });
}

export async function autoDetectPaths(): Promise<PathsConfig> {
  return callBackend<PathsConfig>("auto_detect_paths");
}

export async function checkSystemDependencies(): Promise<SystemSetupReport> {
  return callBackend<SystemSetupReport>("check_system_dependencies");
}

export async function installDependency(id: string): Promise<string> {
  return callBackend<string>("install_dependency", { id });
}

export async function getEndfieldStatus(): Promise<EndfieldStatus> {
  return callBackend<EndfieldStatus>("get_endfield_status");
}

export async function saveEndfieldToken(token: string): Promise<EndfieldStatus> {
  return callBackend<EndfieldStatus>("save_endfield_token", { token });
}

export async function setEndfieldAccount(roleId: string): Promise<EndfieldStatus> {
  return callBackend<EndfieldStatus>("set_endfield_account", { roleId });
}

export async function disconnectEndfield(): Promise<void> {
  return callBackend<void>("disconnect_endfield");
}

export async function fetchEndfieldNotes(): Promise<EndfieldNotesResponse> {
  return callBackend<EndfieldNotesResponse>("fetch_endfield_notes");
}

export async function claimEndfieldAttendance(): Promise<EndfieldAttendanceResult> {
  return callBackend<EndfieldAttendanceResult>("claim_endfield_attendance");
}

export async function getNikkeStatus(): Promise<NikkeStatus> {
  return callBackend<NikkeStatus>("get_nikke_status");
}

export async function saveNikkeCookie(cookie: string): Promise<NikkeStatus> {
  return callBackend<NikkeStatus>("save_nikke_cookie", { cookie });
}

export async function disconnectNikke(): Promise<void> {
  return callBackend<void>("disconnect_nikke");
}

export async function fetchNikkeNotes(): Promise<NikkeNotesResponse> {
  return callBackend<NikkeNotesResponse>("fetch_nikke_notes");
}

export async function getArknightsStatus(): Promise<ArknightsStatus> {
  return callBackend<ArknightsStatus>("get_arknights_status");
}

export async function sendArknightsEmailCode(
  email: string,
  server = "en"
): Promise<void> {
  return callBackend<void>("send_arknights_email_code", { email, server });
}

export async function verifyArknightsEmailCode(
  email: string,
  code: string,
  server = "en"
): Promise<ArknightsStatus> {
  return callBackend<ArknightsStatus>("verify_arknights_email_code", {
    email,
    code,
    server,
  });
}

export async function saveArknightsToken(
  channelUid: string,
  token: string,
  server = "en"
): Promise<ArknightsStatus> {
  return callBackend<ArknightsStatus>("save_arknights_token", {
    channelUid,
    token,
    server,
  });
}

export async function disconnectArknights(): Promise<void> {
  return callBackend<void>("disconnect_arknights");
}

export async function fetchArknightsNotes(): Promise<ArknightsNotesResponse> {
  return callBackend<ArknightsNotesResponse>("fetch_arknights_notes");
}

export async function getWebhookConfig(): Promise<WebhookConfig> {
  return callBackend<WebhookConfig>("get_webhook_config");
}

export async function saveWebhookConfig(
  config: WebhookConfig
): Promise<WebhookConfig> {
  return callBackend<WebhookConfig>("save_webhook_config", { config });
}

export async function testDiscordWebhook(url?: string): Promise<string> {
  return callBackend<string>("test_discord_webhook", { url: url ?? null });
}

export async function getUiState(): Promise<Record<string, unknown> | null> {
  return callBackend<Record<string, unknown> | null>("get_ui_state");
}

export async function saveUiState(
  state: Record<string, unknown>
): Promise<void> {
  return callBackend<void>("save_ui_state", { state });
}

export async function getRemoteAccessStatus(): Promise<RemoteAccessStatus> {
  return callBackend<RemoteAccessStatus>("get_remote_access_status");
}

export async function setTailscaleServe(
  enabled: boolean
): Promise<RemoteAccessStatus> {
  return callBackend<RemoteAccessStatus>("set_tailscale_serve", { enabled });
}

export async function onRunnerLog(
  cb: (event: RunnerLogEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriEnv()) {
    return subscribeBridgeEvent<RunnerLogEvent>("runner:log", cb);
  }
  return listen<RunnerLogEvent>("runner:log", (e) => cb(e.payload));
}

export async function onRunnerState(
  cb: (event: RunnerStateEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriEnv()) {
    return subscribeBridgeEvent<RunnerStateEvent>("runner:state", cb);
  }
  return listen<RunnerStateEvent>("runner:state", (e) => cb(e.payload));
}
