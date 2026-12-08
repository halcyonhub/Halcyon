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
  target_kind: "sequence" | "routine";
  routine_id: string | null;
}

export interface BetterGiOneDragonTask {
  id: string;
  task_type: string;
  enabled: boolean;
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
  one_dragon_profile: string;
  one_dragon_profiles: string[];
  one_dragon_tasks: BetterGiOneDragonTask[];
  one_dragon_completion_action: string;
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

export interface MaaFgoSettings {
  preset: string;
  resource_pack: string;
  battle_mode: string;
  chaldea_gate_type: string;
  run_count: string;
  apple_refill: string;
  battle_plan: string;
  card_strategy: string;
  fill_priority: string;
  preferred_dps_slot: string;
  support_mode: string;
  auto_cast_extra_skills: boolean;
  auto_login: boolean;
  free_fp_summon: boolean;
  craft_blue_apples: boolean;
  daily_battle: boolean;
  claim_present_box: boolean;
  stop_at_max_bond: boolean;
  skip_story: boolean;
  connect_method: string;
  adb_address: string;
  emulator_path: string;
  after_finish: string;
}

export interface FgoPlanSlot {
  svt_id: number | null;
  name: string;
  face_url: string | null;
  support: boolean;
}

export type FgoPlanStep =
  | {
      kind: "servant_skill";
      slot: number;
      skill: number;
      target: number | null;
      enemy_target?: number | null;
      np_type_choice?: number | null; // 1=Arts, 2=Buster, 3=Quick
      skill_choice?: number | null;   // 1=Option 1, 2=Option 2, 3=Option 3
    }
  | {
      kind: "master_skill";
      skill: number;
      target: number | null;
      enemy_target?: number | null;
    }
  | { kind: "order_change"; front_slot: number; back_slot: number };

export interface FgoPlanTurn {
  steps: FgoPlanStep[];
  np_slots: number[];
  enemy_target?: number | null;
}

export interface FgoBattlePlan {
  file_name: string;
  name: string;
  mystic_code_id: number;
  slots: Array<FgoPlanSlot | null>;
  turns: FgoPlanTurn[];
  card_strategy: string;
  fill_priority: string;
  preferred_dps_slot: string;
  auto_servant_skills: boolean;
  max_turns: number;
}

export interface FgoBattlePlanSummary {
  file_name: string;
  name: string;
  turns: number;
  skills: number;
  noble_phantasms: number;
  card_strategy: string;
  mystic_code_id: number;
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

export interface InstallStatus {
  is_installer_launch: boolean;
  is_uninstall_launch: boolean;
  is_dev_build: boolean;
  current_exe: string;
  current_version: string;
  installed_exe: string | null;
  installed_dir: string | null;
  installed_version: string | null;
  existing_install_detected: boolean;
  default_install_dir: string;
  legacy_detected: boolean;
  legacy_app_dir: string | null;
  legacy_workspace_dir: string | null;
  current_workspace_root: string;
}

export interface InstallRequest {
  install_dir: string;
  create_start_menu?: boolean;
  create_desktop_shortcut?: boolean;
  migrate_legacy_workspace?: boolean;
  cleanup_legacy_app?: boolean;
}

export interface InstallResult {
  installed_exe: string;
  install_dir: string;
  migrated_workspace: boolean;
  cleaned_legacy_app: boolean;
  needs_handoff: boolean;
  message: string;
}

export interface UninstallRequest {
  remove_workspace_data: boolean;
  remove_app_data: boolean;
}

export interface MigrationResult {
  from_dir: string;
  to_dir: string;
  moved_entries: string[];
  updated_tasks: string[];
  cleaned_legacy_app: boolean;
  message: string;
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

export interface MorimensAccount {
  uid: string;
  name: string;
  level: number;
  note: string;
  avatar_url: string;
}

export interface MorimensStatus {
  connected: boolean;
  account: MorimensAccount | null;
  accounts?: MorimensAccount[];
}

export interface MorimensTalent {
  kind: string;
  level: number;
}

export interface MorimensEnlightenmentNode {
  name: string;
  desc: string;
  unlocked: boolean;
}

export interface MorimensCardSlot {
  name: string;
  cost: number | null;
  level: number;
  desc: string;
}

export interface MorimensAwakener {
  id: number;
  name: string;
  level: number;
  potency_level: number;
  rarity: string;
  realm: string;
  role: string;
  image_url: string;
  mini_url: string;
  enlight_unlocked: number;
  enlight_total: number;
  talents: MorimensTalent[];
  enlightenment: MorimensEnlightenmentNode[];
  cards: MorimensCardSlot[];
}

export interface MorimensStatEntry {
  key: string;
  label: string;
  value: number;
}

export interface MorimensStoryProgress {
  key: string;
  label: string;
  code: string;
  stage: string;
}

export interface MorimensChallengeStage {
  name: string;
  score: number;
  rec_level: number | null;
  keeper_skill: string;
  team: string[];
}

export interface MorimensChallengeCycle {
  id: string;
  name: string;
  subtitle: string;
  period: number | null;
  end_time: number;
  ends_in: number;
  career_best: number | null;
  latest_score: number | null;
  latest_stages: number | null;
  latest_label: string;
  keeper_skill: string;
  latest_team: string[];
  stages: MorimensChallengeStage[];
}

export interface MorimensProfile {
  uid: string;
  name: string;
  raw_name: string;
  name_color: string | null;
  level: number;
  note: string;
  birthday: string;
  collection_count: number;
  last_online: number;
  avatar_name: string;
  avatar_url: string;
  frame_name: string;
  frame_url: string;
  likes: number;
  visitors: number;
  following: number;
  assists: number;
  followers: number;
  showcase: MorimensAwakener | null;
  teams: MorimensAwakener[];
  stats: MorimensStatEntry[];
  extra_progress: MorimensStatEntry[];
  story: MorimensStoryProgress[];
  challenges: MorimensChallengeCycle[];
  team_avatars?: Record<string, string>;
  eremora_url: string;
}

export interface MorimensNotesResponse {
  connected: boolean;
  fetched_at: string;
  profile: MorimensProfile | null;
  error: string | null;
}

export interface DailyPlaytime {
  date: string;
  seconds: number;
}

export interface GameRuntimeEntry {
  game: GameId;
  running: boolean;
  pids: number[];
  session_started_at: number | null;
  current_session_secs: number;
  total_seconds: number;
  today_seconds: number;
  week_seconds: number;
  last_played_at: number | null;
  sessions: number;
  recent_days?: DailyPlaytime[];
}

export interface GameRuntimeSnapshot {
  updated_at: number;
  games: Record<string, GameRuntimeEntry>;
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
  recruit_has_top_op?: boolean;
  recruit_has_senior_op?: boolean;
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

export type WebhookPreviewKind =
  | "daily_run"
  | "routine"
  | "failure"
  | "stamina"
  | "endgame";

export interface WebhookConfig {
  enabled: boolean;
  url: string;
  notify_on_run_complete: boolean;
  notify_on_routine_complete: boolean;
  notify_on_failure: boolean;
  mention_on_failure: string;
  include_screenshot: boolean;
  stamina_cooldown_hours: number;
  batch_stamina_alerts: boolean;
  suppress_notifications: boolean;
  compact_mode: boolean;
  quiet_hours_enabled: boolean;
  quiet_start: string;
  quiet_end: string;
  muted_games: string[];
}

export interface StaminaDigestEntry {
  game_id: string;
  game: string;
  resource_name: string;
  current: number;
  max: number;
  recovery_sec: number;
}

export interface OverviewWidgetInstance {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  config?: Record<string, unknown>;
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

export interface MorimensGraphicsSettings {
  graphic_quality: string;
  config_file_found: boolean;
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
  morimens_graphics: MorimensGraphicsSettings | null;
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

const BRIDGE_TOKEN_STORAGE_KEY = "halcyon_bridge_token";
let bridgeTokenInitialized = false;
let cachedBridgeToken: string | null = null;
let bridgeAuthRequired = false;
const bridgeAuthListeners = new Set<() => void>();
const bridgePairedListeners = new Set<() => void>();

function setBridgeAuthRequired(required: boolean): void {
  if (bridgeAuthRequired === required) return;
  bridgeAuthRequired = required;
  for (const fn of bridgeAuthListeners) {
    fn();
  }
}

export function getBridgeAuthRequired(): boolean {
  return bridgeAuthRequired;
}

export function subscribeBridgeAuth(listener: () => void): () => void {
  bridgeAuthListeners.add(listener);
  return () => {
    bridgeAuthListeners.delete(listener);
  };
}

export function onBridgeTokenPaired(listener: () => void): () => void {
  bridgePairedListeners.add(listener);
  return () => {
    bridgePairedListeners.delete(listener);
  };
}

export function extractBridgeTokenFromInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const hashIdx = trimmed.indexOf("#");
  if (hashIdx >= 0) {
    const hashParams = new URLSearchParams(trimmed.slice(hashIdx + 1));
    const t = hashParams.get("token")?.trim();
    if (t) return t;
  }
  const queryIdx = trimmed.indexOf("?");
  if (queryIdx >= 0) {
    const queryPart =
      hashIdx > queryIdx ? trimmed.slice(queryIdx + 1, hashIdx) : trimmed.slice(queryIdx + 1);
    const queryParams = new URLSearchParams(queryPart);
    const t = queryParams.get("token")?.trim();
    if (t) return t;
  }
  return trimmed;
}

function captureBridgeTokenFromHash(): boolean {
  if (typeof window === "undefined" || isTauriEnv()) return false;
  try {
    const rawHash = window.location.hash || "";
    if (rawHash.length > 1) {
      const params = new URLSearchParams(rawHash.slice(1));
      const hashToken = params.get("token")?.trim();
      if (hashToken) {
        const prev = cachedBridgeToken;
        cachedBridgeToken = hashToken;
        try {
          window.localStorage.setItem(BRIDGE_TOKEN_STORAGE_KEY, hashToken);
        } catch {
          // ignore storage errors
        }
        params.delete("token");
        const remaining = params.toString();
        const cleanUrl = `${window.location.pathname}${window.location.search}${
          remaining ? `#${remaining}` : ""
        }`;
        try {
          window.history.replaceState(window.history.state, "", cleanUrl);
        } catch {
          // ignore history errors
        }
        setBridgeAuthRequired(false);
        if (prev !== cachedBridgeToken && sharedEventSource) {
          closeBridgeEventSource();
          if (bridgeListeners.size > 0) {
            ensureBridgeEventSource();
          }
        }
        return true;
      }
    }
  } catch {
    // ignore hash parse errors
  }
  return false;
}

function initBridgeTokenFromLocation(): void {
  if (bridgeTokenInitialized) return;
  bridgeTokenInitialized = true;
  if (typeof window === "undefined" || isTauriEnv()) return;

  window.addEventListener("hashchange", () => {
    if (captureBridgeTokenFromHash()) {
      for (const fn of bridgePairedListeners) {
        fn();
      }
    }
  });

  if (captureBridgeTokenFromHash()) return;

  try {
    const stored = window.localStorage.getItem(BRIDGE_TOKEN_STORAGE_KEY)?.trim();
    cachedBridgeToken = stored || null;
  } catch {
    cachedBridgeToken = null;
  }
}

initBridgeTokenFromLocation();

export function getBridgeToken(): string | null {
  if (typeof window === "undefined" || isTauriEnv()) return null;
  initBridgeTokenFromLocation();
  if (cachedBridgeToken) return cachedBridgeToken;
  try {
    const stored = window.localStorage.getItem(BRIDGE_TOKEN_STORAGE_KEY)?.trim();
    cachedBridgeToken = stored || null;
  } catch {
    // ignore storage errors
  }
  return cachedBridgeToken;
}

export function setBridgeToken(token: string): void {
  if (typeof window === "undefined" || isTauriEnv()) return;
  bridgeTokenInitialized = true;
  const trimmed = extractBridgeTokenFromInput(token);
  const prev = cachedBridgeToken;
  cachedBridgeToken = trimmed || null;
  try {
    if (trimmed) {
      window.localStorage.setItem(BRIDGE_TOKEN_STORAGE_KEY, trimmed);
    } else {
      window.localStorage.removeItem(BRIDGE_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
  if (trimmed) {
    setBridgeAuthRequired(false);
  }
  if (prev !== cachedBridgeToken && sharedEventSource) {
    closeBridgeEventSource();
    if (bridgeListeners.size > 0) {
      ensureBridgeEventSource();
    }
  }
  if (trimmed) {
    for (const fn of bridgePairedListeners) {
      fn();
    }
  }
}

interface BridgeEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

const VERY_LONG_BRIDGE_COMMANDS = new Set([
  "install_dependency",
  "launch_bot_updater",
]);

const LONG_BRIDGE_COMMANDS = new Set([
  "check_game_update",
  "check_all_game_updates",
  "open_game_platform_updater",
  "open_account_login",
  "check_bot_updates",
  "sync_pity_from_webcache",
  "fetch_hoyo_profile",
  "fetch_arknights_profile",
  "fetch_endfield_profile",
  "fetch_nikke_profile",
  "fetch_morimens_profile",
  "save_fgo_account",
  "fetch_fgo_profile",
  "fetch_fgo_servant_detail",
  "search_fgo_servants",
]);

async function callBackend<T>(
  cmd: string,
  args?: Record<string, unknown>
): Promise<T> {
  if (isTauriEnv()) {
    return invoke<T>(cmd, args);
  }
  const timeoutMs = VERY_LONG_BRIDGE_COMMANDS.has(cmd)
    ? 1_800_000
    : LONG_BRIDGE_COMMANDS.has(cmd)
    ? 120_000
    : 30_000;
  const signal =
    typeof AbortSignal !== "undefined" &&
    typeof AbortSignal.timeout === "function"
      ? AbortSignal.timeout(timeoutMs)
      : undefined;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const bridgeToken = getBridgeToken();
  if (bridgeToken) {
    headers["Authorization"] = `Bearer ${bridgeToken}`;
  }
  const resp = await fetch(`/api/${cmd}`, {
    method: "POST",
    headers,
    body: JSON.stringify(args ?? {}),
    signal,
  });
  if (!resp.ok) {
    if (resp.status === 401) {
      setBridgeAuthRequired(true);
    }
    throw new Error(`Halcyon bridge unavailable (HTTP ${resp.status})`);
  }
  setBridgeAuthRequired(false);
  const envelope = (await resp.json()) as BridgeEnvelope<T>;
  if (!envelope.ok) {
    throw new Error(envelope.error || `Command '${cmd}' failed`);
  }
  return envelope.data as T;
}

type BridgeListener = (payload: unknown) => void;
const bridgeListeners = new Map<string, Set<BridgeListener>>();
const bridgeEventHandlers = new Map<string, EventListener>();
let sharedEventSource: EventSource | null = null;
let bridgePagehideBound = false;

function attachBridgeEventHandler(es: EventSource, eventName: string) {
  if (bridgeEventHandlers.has(eventName)) return;
  const handler: EventListener = (ev) => {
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
  };
  bridgeEventHandlers.set(eventName, handler);
  es.addEventListener(eventName, handler);
}

function closeBridgeEventSource() {
  if (sharedEventSource) {
    for (const [eventName, handler] of bridgeEventHandlers) {
      sharedEventSource.removeEventListener(eventName, handler);
    }
    sharedEventSource.close();
    sharedEventSource = null;
  }
  bridgeEventHandlers.clear();
}

function handleBridgePageHide() {
  closeBridgeEventSource();
}

function ensureBridgeEventSource(): EventSource | null {
  if (typeof window === "undefined" || typeof EventSource === "undefined") {
    return null;
  }
  if (sharedEventSource && sharedEventSource.readyState === EventSource.CLOSED) {
    closeBridgeEventSource();
  }
  if (!sharedEventSource) {
    const bridgeToken = getBridgeToken();
    const eventsUrl = bridgeToken
      ? `/api/events?token=${encodeURIComponent(bridgeToken)}`
      : "/api/events";
    sharedEventSource = new EventSource(eventsUrl);
    for (const [eventName, set] of bridgeListeners) {
      if (set.size > 0) {
        attachBridgeEventHandler(sharedEventSource, eventName);
      }
    }
    if (!bridgePagehideBound) {
      window.addEventListener("pagehide", handleBridgePageHide);
      bridgePagehideBound = true;
    }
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
  }
  attachBridgeEventHandler(es, eventName);

  const wrapped: BridgeListener = (payload) => cb(payload as T);
  set.add(wrapped);

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    const currentSet = bridgeListeners.get(eventName);
    if (currentSet) {
      currentSet.delete(wrapped);
      if (currentSet.size === 0) {
        bridgeListeners.delete(eventName);
        const handler = bridgeEventHandlers.get(eventName);
        if (handler && sharedEventSource) {
          sharedEventSource.removeEventListener(eventName, handler);
        }
        bridgeEventHandlers.delete(eventName);
      }
    }
    if (bridgeListeners.size === 0) {
      closeBridgeEventSource();
      if (bridgePagehideBound && typeof window !== "undefined") {
        window.removeEventListener("pagehide", handleBridgePageHide);
        bridgePagehideBound = false;
      }
    }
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

const SCREENSHOT_CACHE_MAX_ENTRIES = 20;
const SCREENSHOT_CACHE_MAX_BYTES = 32 * 1024 * 1024;
const screenshotCache = new Map<string, string>();
let screenshotCacheBytes = 0;
const screenshotInFlight = new Map<string, Promise<string>>();
let screenshotCacheGlobalEpoch = 0;
let screenshotCacheEpoch = 0;
const screenshotCacheEpochs = new Map<string, number>();
const screenshotCacheEpochListeners = new Set<() => void>();

export function getScreenshotCacheEpoch(): number {
  return screenshotCacheEpoch;
}

export function subscribeScreenshotCacheEpoch(listener: () => void): () => void {
  screenshotCacheEpochListeners.add(listener);
  return () => {
    screenshotCacheEpochListeners.delete(listener);
  };
}

function bumpScreenshotCacheEpoch(): void {
  screenshotCacheEpoch += 1;
  for (const listener of screenshotCacheEpochListeners) {
    listener();
  }
}

export function getScreenshotThumbUrl(path: string, version?: number): string {
  const encodedPath = encodeURIComponent(path);
  const versionSuffix = version ? `&v=${version}` : "";
  if (isTauriEnv()) {
    return `http://halcyon-shot.localhost/thumb?path=${encodedPath}${versionSuffix}`;
  }
  const token = getBridgeToken();
  const tokenSuffix = token ? `&token=${encodeURIComponent(token)}` : "";
  return `/api/screenshot-thumb?path=${encodedPath}${tokenSuffix}${versionSuffix}`;
}

export function invalidateScreenshotCache(pathOrPrefix?: string): void {
  bumpScreenshotCacheEpoch();
  if (!pathOrPrefix) {
    screenshotCacheGlobalEpoch += 1;
    screenshotCache.clear();
    screenshotCacheBytes = 0;
    screenshotInFlight.clear();
    screenshotCacheEpochs.clear();
    return;
  }

  const normalizedTarget = pathOrPrefix.replace(/\\/g, "/").toLowerCase();
  const matches = (key: string) => {
    if (key === pathOrPrefix || key.startsWith(pathOrPrefix)) return true;
    const normKey = key.replace(/\\/g, "/").toLowerCase();
    return normKey === normalizedTarget || normKey.startsWith(normalizedTarget);
  };

  const matchedKeys = new Set<string>([pathOrPrefix]);
  for (const k of screenshotCache.keys()) {
    if (matches(k)) matchedKeys.add(k);
  }
  for (const k of screenshotInFlight.keys()) {
    if (matches(k)) matchedKeys.add(k);
  }
  for (const k of screenshotCacheEpochs.keys()) {
    if (matches(k)) matchedKeys.add(k);
  }

  for (const k of matchedKeys) {
    screenshotCacheEpochs.set(k, (screenshotCacheEpochs.get(k) ?? 0) + 1);
    const existing = screenshotCache.get(k);
    if (existing !== undefined) {
      screenshotCacheBytes = Math.max(0, screenshotCacheBytes - existing.length * 2);
      screenshotCache.delete(k);
    }
    screenshotInFlight.delete(k);
  }
}

export async function readScreenshotBase64(path: string): Promise<string> {
  const cached = screenshotCache.get(path);
  if (cached !== undefined) {
    // Promote to most-recently-used
    screenshotCache.delete(path);
    screenshotCache.set(path, cached);
    return cached;
  }

  const inflight = screenshotInFlight.get(path);
  if (inflight) return inflight;

  const startGlobal = screenshotCacheGlobalEpoch;
  const startKeyEpoch = screenshotCacheEpochs.get(path) ?? 0;

  const req = callBackend<string>("read_screenshot_base64", { path })
    .then((dataUrl) => {
      if (
        screenshotCacheGlobalEpoch !== startGlobal ||
        (screenshotCacheEpochs.get(path) ?? 0) !== startKeyEpoch
      ) {
        return dataUrl;
      }
      const entryBytes = dataUrl.length * 2;
      if (entryBytes <= SCREENSHOT_CACHE_MAX_BYTES) {
        const existing = screenshotCache.get(path);
        if (existing !== undefined) {
          screenshotCacheBytes = Math.max(
            0,
            screenshotCacheBytes - existing.length * 2
          );
          screenshotCache.delete(path);
        }
        while (
          screenshotCache.size >= SCREENSHOT_CACHE_MAX_ENTRIES ||
          screenshotCacheBytes + entryBytes > SCREENSHOT_CACHE_MAX_BYTES
        ) {
          const oldestKey = screenshotCache.keys().next().value;
          if (oldestKey === undefined) break;
          const oldestVal = screenshotCache.get(oldestKey);
          screenshotCache.delete(oldestKey);
          if (oldestVal !== undefined) {
            screenshotCacheBytes = Math.max(
              0,
              screenshotCacheBytes - oldestVal.length * 2
            );
          }
        }
        screenshotCache.set(path, dataUrl);
        screenshotCacheBytes += entryBytes;
      }
      return dataUrl;
    })
    .finally(() => {
      if (screenshotInFlight.get(path) === req) {
        screenshotInFlight.delete(path);
      }
    });

  screenshotInFlight.set(path, req);
  return req;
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
  time: string,
  targetKind: "sequence" | "routine" = "sequence",
  routineId: string | null = null
): Promise<ScheduleInfo> {
  return callBackend<ScheduleInfo>("set_schedule", {
    mode,
    time,
    targetKind,
    routineId,
  });
}

export async function setMinimizeToTray(enabled: boolean): Promise<void> {
  if (!isTauriEnv()) return;
  return invoke<void>("set_minimize_to_tray", { enabled });
}

export async function quitApp(): Promise<void> {
  if (!isTauriEnv()) return;
  return invoke<void>("quit_app");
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
  Endfield: "1576647200505593916",
  Arknights: "1576647540227448934",
  Nikke: "1576647666266407192",
  Morimens: "1576647725943103670",
  WutheringWaves: "1576862742328119398",
  FateGrandOrder: "1577000803477233765",
} as const;

export const DISCORD_RPC_HALCYON_ICON =
  "https://halcyonhub.github.io/assets/icon-halcyon.png";

export const DISCORD_RPC_GAME_ASSETS: Record<GameId, string> = {
  GenshinImpact: "https://halcyonhub.github.io/assets/icon-genshin.jpg",
  StarRail: "https://halcyonhub.github.io/assets/icon-hsr.jpg",
  ZenlessZoneZero: "https://halcyonhub.github.io/assets/icon-zzz.jpg",
  Endfield: "https://halcyonhub.github.io/assets/icon-endfield.jpg",
  Arknights: "https://halcyonhub.github.io/assets/icon-arknights.jpg",
  Nikke: "https://halcyonhub.github.io/assets/icon-nikke.jpg",
  Morimens: "https://halcyonhub.github.io/assets/icon-morimens.jpg",
  WutheringWaves: "https://halcyonhub.github.io/assets/icon-wuwa.jpg",
  FateGrandOrder: "https://halcyonhub.github.io/assets/icon-fgo.jpg",
};

export interface DiscordRpcButton {
  label: string;
  url: string;
}

export async function setDiscordRpc(params: {
  enabled: boolean;
  clientId?: string;
  details: string;
  activityState: string;
  largeImage?: string;
  largeText?: string;
  smallImage?: string;
  smallText?: string;
  buttons?: DiscordRpcButton[];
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
    buttons: params.buttons && params.buttons.length > 0 ? params.buttons : null,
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

export interface ActivityProgressEvent {
  key: string;
  title: string;
  stage: string;
  message: string;
  percent: number | null;
  downloaded_bytes: number;
  total_bytes: number | null;
  speed_bps: number;
}

export async function onActivityProgress(
  cb: (event: ActivityProgressEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriEnv()) {
    return subscribeBridgeEvent<ActivityProgressEvent>("activity:progress", cb);
  }
  return listen<ActivityProgressEvent>("activity:progress", (e) =>
    cb(e.payload)
  );
}

/* ===========================
   GAME UPDATER (native Sophon / Kuro / Gryphline + platform-assisted)
=========================== */

export type GameUpdateProvider =
  | "sophon"
  | "kuro"
  | "gryphline"
  | "steam"
  | "launcher"
  | "emulator";

export type GameUpdateMode = "update" | "predownload" | "install";
export type GameUpdaterAction = "update" | "predownload" | "install" | "verify" | "repair";

export interface GameUpdateInfo {
  game_id: string;
  provider: GameUpdateProvider;
  region: "global" | "cn";
  install_dir: string | null;
  installed_version: string | null;
  latest_version: string | null;
  predownload_version: string | null;
  update_available: boolean;
  predownload_available: boolean;
  download_bytes: number;
  unpacked_bytes: number;
  supports_native_update: boolean;
  supports_verify: boolean;
  supports_predownload: boolean;
  available_voice_packs: string[];
  installed_voice_packs: string[];
  status_note: string | null;
}

export interface VerifyFileIssue {
  path: string;
  kind: "missing" | "size_mismatch" | "hash_mismatch";
  expected_size: number;
  actual_size: number;
}

export interface VerifyReport {
  game_id: string;
  total_files: number;
  verified_files: number;
  missing_files: number;
  corrupted_files: number;
  repair_bytes: number;
  issues: VerifyFileIssue[];
  repaired_files: number;
  duration_ms: number;
  cancelled: boolean;
}

export interface GameUpdaterJobState {
  game_id: string;
  action: GameUpdaterAction;
  /** "checking" | "verifying" | "downloading" | "installing" | "extracting" | "done" | "error" | "cancelled" */
  stage: string;
  message: string;
  percent: number;
  downloaded_bytes: number;
  total_bytes: number;
  speed_bps: number;
  files_done: number;
  files_total: number;
  paused: boolean;
  running: boolean;
  error: string | null;
}

export async function checkGameUpdate(gameId: string): Promise<GameUpdateInfo> {
  return callBackend<GameUpdateInfo>("check_game_update", { gameId });
}

export async function checkAllGameUpdates(): Promise<GameUpdateInfo[]> {
  return callBackend<GameUpdateInfo[]>("check_all_game_updates");
}

/** Starts a background job and resolves immediately with its initial state. */
export async function startGameUpdate(
  gameId: string,
  mode: GameUpdateMode = "update",
  voicePacks?: string[] | null
): Promise<GameUpdaterJobState> {
  return callBackend<GameUpdaterJobState>("start_game_update", {
    gameId,
    mode,
    voicePacks: voicePacks ?? null,
  });
}

/**
 * Starts a background verify (or verify + repair) job. The final report arrives via
 * `onGameVerifyDone` and stays retrievable with `getGameVerifyReport`.
 */
export async function verifyGameFiles(
  gameId: string,
  repair = false,
  voicePacks?: string[] | null
): Promise<GameUpdaterJobState> {
  return callBackend<GameUpdaterJobState>("verify_game_files", {
    gameId,
    repair,
    voicePacks: voicePacks ?? null,
  });
}

export async function getGameVerifyReport(gameId: string): Promise<VerifyReport | null> {
  return callBackend<VerifyReport | null>("get_game_verify_report", { gameId });
}

export async function pauseGameUpdate(gameId: string): Promise<GameUpdaterJobState> {
  return callBackend<GameUpdaterJobState>("pause_game_update", { gameId });
}

export async function resumeGameUpdate(gameId: string): Promise<GameUpdaterJobState> {
  return callBackend<GameUpdaterJobState>("resume_game_update", { gameId });
}

export async function cancelGameUpdate(gameId: string): Promise<GameUpdaterJobState> {
  return callBackend<GameUpdaterJobState>("cancel_game_update", { gameId });
}

export async function pauseBotDownload(key: string): Promise<void> {
  return callBackend<void>("pause_bot_download", { key });
}

export async function resumeBotDownload(key: string): Promise<void> {
  return callBackend<void>("resume_bot_download", { key });
}

export async function cancelBotDownload(key: string): Promise<void> {
  return callBackend<void>("cancel_bot_download", { key });
}

export async function getGameUpdaterJobs(): Promise<GameUpdaterJobState[]> {
  return callBackend<GameUpdaterJobState[]>("get_game_updater_jobs");
}

export async function openGamePlatformUpdater(
  gameId: string,
  action: "update" | "verify" | "open" = "update"
): Promise<string> {
  return callBackend<string>("open_game_platform_updater", { gameId, action });
}

export async function onGameUpdaterProgress(
  cb: (state: GameUpdaterJobState) => void
): Promise<UnlistenFn> {
  if (!isTauriEnv()) {
    return subscribeBridgeEvent<GameUpdaterJobState>("game_updater:progress", cb);
  }
  return listen<GameUpdaterJobState>("game_updater:progress", (e) => cb(e.payload));
}

export async function onGameVerifyDone(
  cb: (report: VerifyReport) => void
): Promise<UnlistenFn> {
  if (!isTauriEnv()) {
    return subscribeBridgeEvent<VerifyReport>("game_updater:verify_done", cb);
  }
  return listen<VerifyReport>("game_updater:verify_done", (e) => cb(e.payload));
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

export type AccountLoginProvider = "hoyolab" | "skport" | "blablalink";

export async function openAccountLogin(provider: AccountLoginProvider): Promise<string> {
  return callBackend<string>("open_account_login", { provider });
}

export async function cancelAccountLogin(): Promise<void> {
  return callBackend<void>("cancel_account_login");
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

export async function fetchHoyolabNotes(
  forceRefresh = false
): Promise<HoyolabNotesResponse> {
  return callBackend<HoyolabNotesResponse>(
    "fetch_hoyolab_notes",
    forceRefresh ? { forceRefresh: true } : undefined
  );
}

export async function fetchHoyolabEndgame(
  forceRefresh = false
): Promise<EndgameSummaryResponse> {
  return callBackend<EndgameSummaryResponse>(
    "fetch_hoyolab_endgame",
    forceRefresh ? { forceRefresh: true } : undefined
  );
}

export async function checkHalcyonUpdate(): Promise<HalcyonUpdateInfo> {
  return callBackend<HalcyonUpdateInfo>("check_halcyon_update");
}

export async function installHalcyonUpdate(): Promise<string> {
  return callBackend<string>("install_halcyon_update");
}

export async function exportHalcyonBackup(): Promise<string> {
  return callBackend<string>("export_halcyon_backup");
}

export async function exportHalcyonBackupToFile(
  defaultFilename?: string
): Promise<string | null> {
  return callBackend<string | null>("export_halcyon_backup_to_file", {
    defaultFilename,
  });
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

export async function sendStaminaDigest(
  entries: StaminaDigestEntry[]
): Promise<boolean> {
  return callBackend<boolean>("send_stamina_digest", { entries });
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

export async function pickFolder(
  title?: string,
  initialDir?: string
): Promise<string | null> {
  return callBackend<string | null>("pick_folder", {
    title: title ?? null,
    initialDir: initialDir ?? null,
  });
}

export async function setWorkspaceRoot(
  root: string,
  scaffold = true
): Promise<PathsConfig> {
  return callBackend<PathsConfig>("set_workspace_root", { root, scaffold });
}

export async function getInstallStatus(): Promise<InstallStatus> {
  return callBackend<InstallStatus>("get_install_status");
}

export async function installHalcyon(
  request: InstallRequest
): Promise<InstallResult> {
  return callBackend<InstallResult>("install_halcyon", { request });
}

export async function handoffToInstalledHalcyon(
  installedExe: string
): Promise<void> {
  return callBackend<void>("handoff_to_installed_halcyon", {
    installedExe,
  });
}

export async function uninstallHalcyon(
  request: UninstallRequest
): Promise<void> {
  return callBackend<void>("uninstall_halcyon", { request });
}

export async function migrateLegacyInstall(
  targetDir: string,
  migrateApp = true
): Promise<MigrationResult> {
  return callBackend<MigrationResult>("migrate_legacy_install", {
    targetDir,
    migrateApp,
  });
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

export async function getMorimensStatus(): Promise<MorimensStatus> {
  return callBackend<MorimensStatus>("get_morimens_status");
}

export async function saveMorimensUid(uid: string): Promise<MorimensStatus> {
  return callBackend<MorimensStatus>("save_morimens_uid", { uid });
}

export async function selectMorimensUid(uid: string): Promise<MorimensStatus> {
  return callBackend<MorimensStatus>("select_morimens_uid", { uid });
}

export async function removeMorimensUid(uid: string): Promise<MorimensStatus> {
  return callBackend<MorimensStatus>("remove_morimens_uid", { uid });
}

export async function disconnectMorimens(): Promise<void> {
  return callBackend<void>("disconnect_morimens");
}

export async function fetchMorimensProfile(
  forceRefresh = false
): Promise<MorimensNotesResponse> {
  return callBackend<MorimensNotesResponse>(
    "fetch_morimens_profile",
    forceRefresh ? { forceRefresh: true } : undefined
  );
}

export async function getGameRuntimeStatus(): Promise<GameRuntimeSnapshot> {
  return callBackend<GameRuntimeSnapshot>("get_game_runtime_status");
}

export async function stopGame(game: GameId): Promise<string> {
  return callBackend<string>("stop_game", { game });
}

export async function onGameRuntime(
  cb: (event: GameRuntimeSnapshot) => void
): Promise<UnlistenFn> {
  if (!isTauriEnv()) {
    return subscribeBridgeEvent<GameRuntimeSnapshot>("game:runtime", cb);
  }
  return listen<GameRuntimeSnapshot>("game:runtime", (e) => cb(e.payload));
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

export async function testDiscordWebhook(
  url?: string,
  kind?: WebhookPreviewKind,
  config?: WebhookConfig
): Promise<string> {
  return callBackend<string>("test_discord_webhook", {
    url: url ?? null,
    kind: kind ?? null,
    config: config ?? null,
  });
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

export async function getBridgePairingUrl(baseUrl?: string): Promise<string> {
  return callBackend<string>(
    "get_bridge_pairing_url",
    baseUrl ? { baseUrl } : {}
  );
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


/* ===========================
   UNIFIED PER-GAME PROFILE APIS
=========================== */

export interface HoyoStatItem {
  key: string;
  label: string;
  value: string;
}

export interface HoyoStatPair {
  name: string;
  value: string;
  rolls?: number | null;
}

export interface HoyoCombatStat {
  name: string;
  base: string;
  bonus: string;
  total: string;
  icon_url: string;
}

export interface HoyoWeapon {
  id: number;
  name: string;
  rarity: number;
  rarity_label: string;
  level: number;
  refinement: number;
  icon_url: string;
  type_name: string;
  main_stat: HoyoStatPair | null;
  sub_stat: HoyoStatPair | null;
  passive_name: string | null;
  passive_desc: string | null;
}

export interface HoyoGearPiece {
  slot: number;
  slot_name: string;
  category: "artifact" | "relic" | "ornament" | "disc" | string;
  name: string;
  set_name: string;
  rarity: number;
  level: number;
  icon_url: string;
  main_stat: HoyoStatPair | null;
  sub_stats: HoyoStatPair[];
}

export interface HoyoSetBonus {
  name: string;
  count: number;
  desc: string;
}

export interface HoyoSkillEntry {
  name: string;
  kind: string;
  level: number;
  max_level: number | null;
  display_level: string;
  icon_url: string;
}

export interface HoyoRankNode {
  pos: number;
  name: string;
  desc: string;
  icon_url: string;
  unlocked: boolean;
}

export interface HoyoCharacter {
  id: number;
  name: string;
  short_name: string;
  rarity: number;
  rarity_label: string;
  level: number;
  element: string;
  sub_element: string | null;
  role: string;
  faction: string | null;
  rank: number;
  friendship: number | null;
  is_featured: boolean;
  is_support: boolean;
  icon_url: string;
  portrait_url: string;
  detail_loaded: boolean;
  weapon: HoyoWeapon | null;
  gear: HoyoGearPiece[];
  set_bonuses: HoyoSetBonus[];
  stats: HoyoCombatStat[];
  skills: HoyoSkillEntry[];
  ranks: HoyoRankNode[];
}

export interface HoyoMiniAvatar {
  id: number;
  name: string;
  icon_url: string;
  level: number;
  rarity: number;
  element: string;
  rank: number | null;
}

export interface HoyoEndgameTeamSide {
  label: string;
  score: number | null;
  avatars: HoyoMiniAvatar[];
  buddy_icon: string | null;
}

export interface HoyoEndgameStage {
  name: string;
  rating: string;
  score: number | null;
  rounds_or_time: string | null;
  boss_name: string | null;
  boss_icon: string | null;
  buff_name: string | null;
  sides: HoyoEndgameTeamSide[];
}

export interface HoyoEndgameHighlight {
  label: string;
  value: string;
  avatar_id: number;
  avatar_icon: string;
}

export interface HoyoEndgameCycle {
  id: string;
  name: string;
  subtitle: string;
  progress: number;
  max_progress: number;
  progress_label: string;
  cleared: boolean;
  end_time: number;
  total_battles: number | null;
  total_score: number | null;
  rank_percent: string | null;
  highlights: HoyoEndgameHighlight[];
  stages: HoyoEndgameStage[];
}

export interface HoyoExploration {
  id: number;
  name: string;
  percent: number;
  level: number | null;
  icon_url: string;
  region_type: string;
  offerings: { name: string; level: number; icon_url: string }[];
  sub_areas: { name: string; percent: number }[];
}

export interface HoyoSereniteaHome {
  name: string;
  level: number;
  comfort: number;
  comfort_name: string;
  item_num: number;
  visit_num: number;
  icon_url: string;
}

export interface HoyoBangboo {
  id: number;
  name: string;
  rarity: string;
  level: number;
  star: number;
  icon_url: string;
}

export interface HoyoLedgerCurrency {
  key: string;
  label: string;
  amount: number;
  previous_amount: number | null;
  mom_percent: number | null;
}

export interface HoyoLedgerSource {
  label: string;
  amount: number;
  percent: number;
}

export interface HoyoMonthlyLedger {
  month_label: string;
  primary_currency_label: string;
  pulls_equiv: number | null;
  currencies: HoyoLedgerCurrency[];
  breakdown: HoyoLedgerSource[];
}

export interface HoyoLedgersBundle {
  connected: boolean;
  fetched_at: string;
  genshin: HoyoMonthlyLedger | null;
  star_rail: HoyoMonthlyLedger | null;
  zzz: HoyoMonthlyLedger | null;
  errors: string[];
}

export interface HoyoTcgSummary {
  level: number;
  avatar_cards_gained: number;
  avatar_cards_total: number;
  action_cards_gained: number;
  action_cards_total: number;
  covers: string[];
}

export interface HoyoRogueSummary {
  su_blessings: number;
  su_curios: number;
  su_ability_tree: number;
  su_clears: number;
  du_season_level: number;
  du_weekly_score: number;
  du_weekly_score_max: number;
  du_skill_tree: number;
  du_tasks_finished: number;
  du_tasks_total: number;
  du_title: string | null;
  du_title_icon: string | null;
}

export interface HoyoHollowSummary {
  license_level: number;
  license_max_level: number;
  license_icon: string;
  talent_current: number;
  talent_max: number;
}

export interface HoyoPlayerHeader {
  uid: string;
  nickname: string;
  level: number;
  world_level: number | null;
  world_level_name: string | null;
  region: string;
  region_name: string;
  avatar_url: string;
  banner_url: string;
  signature: string;
  friend_count: number | null;
  active_days: number;
  achievements: number;
  character_count: number;
  source: "hoyolab" | "hoyolab+enka" | string;
}

export interface HoyoProfile {
  game: "GenshinImpact" | "StarRail" | "ZenlessZoneZero" | string;
  player: HoyoPlayerHeader;
  summary_stats: HoyoStatItem[];
  showcase: HoyoCharacter[];
  roster: HoyoCharacter[];
  endgame: HoyoEndgameCycle[];
  previous_endgame?: HoyoEndgameCycle[];
  ledger?: HoyoMonthlyLedger | null;
  tcg?: HoyoTcgSummary | null;
  rogue?: HoyoRogueSummary | null;
  hollow?: HoyoHollowSummary | null;
  explorations: HoyoExploration[];
  oculi: HoyoStatItem[];
  chests: HoyoStatItem[];
  homes: HoyoSereniteaHome[];
  bangboos: HoyoBangboo[];
}

export interface HoyoProfileResponse {
  connected: boolean;
  game: string;
  fetched_at: string;
  profile: HoyoProfile | null;
  error: string | null;
}

export interface HoyoCharacterDetailResponse {
  game: string;
  character: HoyoCharacter | null;
  error: string | null;
}

export interface ArknightsOperatorSkill {
  skill_id: string;
  index: number;
  specialize_level: number;
}

export interface ArknightsOperator {
  inst_id: string;
  char_id: string;
  name: string;
  rarity: number;
  profession: string;
  sub_profession: string;
  level: number;
  evolve_phase: number;
  potential_rank: number;
  trust_pct: number;
  main_skill_lvl: number;
  default_skill_index: number;
  skills: ArknightsOperatorSkill[];
  skin_id: string;
  skin_name?: string | null;
  skin_group?: string | null;
  current_equip: string | null;
  equip_level: number | null;
  module_name?: string | null;
  module_code?: string | null;
  module_count?: number;
  star_mark: boolean;
  gain_time: number;
  avatar_url: string;
  portrait_url: string;
}

export interface ArknightsRecruitTag {
  id: number;
  name: string;
  selected: boolean;
  tier: "top" | "senior" | "robot" | "rare" | "normal" | string;
}

export interface ArknightsRecruitSlot {
  slot_id: number;
  state: "locked" | "idle" | "recruiting" | "ready" | string;
  start_ts: number;
  finish_ts: number;
  duration_sec: number;
  tags: ArknightsRecruitTag[];
  has_top_operator: boolean;
  has_senior_operator: boolean;
}

export interface ArknightsBaseOperator {
  inst_id: string;
  char_id: string;
  name: string;
  rarity: number;
  avatar_url: string;
  morale_pct: number;
  morale_pts: number;
}

export interface ArknightsBaseRoom {
  slot_id: string;
  room_type: string;
  label: string;
  level: number;
  detail: string;
  operators: ArknightsBaseOperator[];
}

export interface ArknightsTrainingStatus {
  state: "training" | "ready" | "idle" | string;
  trainee_inst_id: string | null;
  trainee_name: string | null;
  trainee_avatar_url: string | null;
  trainee_rarity: number;
  trainer_inst_id: string | null;
  trainer_name: string | null;
  trainer_avatar_url: string | null;
  skill_index: number;
  target_mastery: number;
  speed: number;
  finish_ts: number;
}

export interface ArknightsDepotItem {
  item_id: string;
  name: string;
  count: number;
  rarity: number;
  category: "upgrade" | "chips_books" | "consumable" | "other" | string;
  icon_url: string;
  sort_id: number;
}

export interface ArknightsSandboxSummary {
  season_id: string;
  name: string;
  days_survived: number;
  base_level: number;
  tech_unlocked: number;
  trophies_unlocked: number;
}

export interface ArknightsCrisisSeason {
  season_id: string;
  name: string;
  max_score: number;
  stages_cleared: number;
}

export interface ArknightsCrisisV2Summary {
  current_season: string;
  seasons: ArknightsCrisisSeason[];
}

export interface ArknightsProfile {
  uid: string;
  nickname: string;
  server_name: string;
  level: number;
  resume: string;
  register_ts: number;
  days_active: number;
  main_stage_progress: string;
  lmd: number;
  orundum: number;
  originite_prime: number;
  headhunting_tickets: number;
  ten_roll_tickets: number;
  yellow_certs: number;
  green_certs: number;
  operator_count: number;
  e2_count: number;
  m3_skill_count: number;
  max_trust_count: number;
  skin_count: number;
  stages_cleared: number;
  weekly_orundum_current: number;
  weekly_orundum_max: number;
  avatar_url?: string;
  banner_url?: string;
  secretary: ArknightsOperator | null;
  support_units: ArknightsOperator[];
  operators: ArknightsOperator[];
  medals: { total_unlocked: number; trimmed_count: number };
  integrated_strategies: {
    theme_id: string;
    name: string;
    reward_level: number;
    invested_ingots: number;
    relics_unlocked: number;
    endings_unlocked: number;
    clear_count: number;
  }[];
  sss_tower: { towers_cleared: number; total_towers: number } | null;
  base: {
    control_center_level: number;
    total_rooms: number;
    dorm_count: number;
    factory_count: number;
    trading_count: number;
    furniture_owned: number;
    drones_current?: number;
    drones_max?: number;
    drones_last_update_ts?: number;
    drones_base_value?: number;
    drones_regen_sec?: number;
    drones_full_ts?: number;
    tired_count?: number;
    hire_refresh_count?: number;
    rooms?: ArknightsBaseRoom[];
    training?: ArknightsTrainingStatus | null;
  } | null;
  recruit_slots?: ArknightsRecruitSlot[];
  depot?: ArknightsDepotItem[];
  sandbox?: ArknightsSandboxSummary | null;
  crisis_v2?: ArknightsCrisisV2Summary | null;
  cached_while_playing: boolean;
}

export interface ArknightsProfileResponse {
  connected: boolean;
  fetched_at: string;
  profile: ArknightsProfile | null;
  error: string | null;
}

export interface EndfieldOperator {
  id: string;
  name: string;
  rarity: number;
  profession: string;
  property: string;
  weapon_type: string;
  level: number;
  evolve_phase: number;
  potential_level: number;
  is_featured: boolean;
  avatar_sq_url: string;
  avatar_rt_url: string;
  illustration_url: string;
  skills: {
    id: string;
    name: string;
    skill_type: string;
    level: number;
    max_level: number;
    icon_url: string;
  }[];
  weapon: {
    id: string;
    name: string;
    rarity: number;
    weapon_type: string;
    level: number;
    refine_level: number;
    breakthrough_level: number;
    icon_url: string;
    gem_icon_url: string;
  } | null;
  equips: {
    slot: string;
    name: string;
    rarity: number;
    level: number;
    icon_url: string;
  }[];
}

export interface EndfieldCountProgress {
  count: number;
  total: number;
}

export interface EndfieldZoneProgress {
  level_id: string;
  name: string;
  chests: EndfieldCountProgress;
  equip_chests: EndfieldCountProgress;
  puzzles: EndfieldCountProgress;
  pieces: EndfieldCountProgress;
  blackboxes: EndfieldCountProgress;
  trstars: EndfieldCountProgress;
}

export interface EndfieldSettlement {
  id: string;
  name: string;
  level: number;
  remain_money?: number;
  money_max?: number;
  officer_avatar_url?: string;
  officer_name?: string | null;
}

export interface EndfieldDomain {
  domain_id: string;
  name: string;
  level: number;
  chests: number;
  chests_total?: number;
  equip_chests?: number;
  equip_chests_total?: number;
  puzzles: number;
  puzzles_total?: number;
  pieces: number;
  pieces_total?: number;
  blackboxes: number;
  blackboxes_total?: number;
  trstars?: number;
  trstars_total?: number;
  settlements: EndfieldSettlement[];
  zones?: EndfieldZoneProgress[];
}

export interface EndfieldRoomCrew {
  char_id: string;
  operator_id: string | null;
  name: string;
  rarity: number;
  avatar_url: string;
  physical_strength: number;
  favorability: number;
}

export interface EndfieldSpaceshipRoom {
  id: string;
  room_type: number;
  name: string;
  level: number;
  crew_count: number;
  crew?: EndfieldRoomCrew[];
}

export interface EndfieldProfile {
  role_id: string;
  nickname: string;
  server_name: string;
  avatar_url: string;
  level: number;
  world_level: number;
  create_time: number;
  days_active: number;
  main_mission: string;
  char_count: number;
  weapon_count: number;
  doc_count: number;
  achievement_count: number;
  achieve_medals: { name: string; icon_url: string; tier: number }[];
  daily_activation: number;
  max_daily_activation: number;
  weekly_activation: number | null;
  max_weekly_activation: number | null;
  bp_level: number;
  bp_max_level: number;
  attendance_done: boolean;
  attendance_days: number;
  operators: EndfieldOperator[];
  domains: EndfieldDomain[];
  spaceship_rooms: EndfieldSpaceshipRoom[];
}

export interface EndfieldProfileResponse {
  connected: boolean;
  fetched_at: string;
  profile: EndfieldProfile | null;
  error: string | null;
}

export interface NikkeCurrencies {
  paid_gems: number;
  free_gems: number;
  credits: number;
  battle_data: number;
  core_dust: number;
  recruit_vouchers: number;
  adv_recruit_vouchers: number;
  silver_mileage: number;
  gold_mileage: number;
}

export interface NikkeSimOverclock {
  current_sub_season: number;
  latest_season: number;
  all_time_best: number;
}

export interface NikkeMemorialCount {
  category: string;
  count: number;
}

export interface NikkeOutpostDetails {
  infra_core_level: number;
  synchro_slots_used: number;
  jukebox_count: number;
  tactic_academy_class: number;
  tactic_academy_lesson: number;
  lost_relics_total: number;
  memorial_counts: NikkeMemorialCount[];
}

export interface NikkeUnitDetailPatch {
  name_code: number;
  bond_level: number | null;
  skill1_lv: number | null;
  skill2_lv: number | null;
  burst_lv: number | null;
  cube_name: string | null;
  cube_level: number | null;
  arena_combat: number | null;
  arena_cube_name: string | null;
  arena_cube_level: number | null;
  favorite_item_name: string | null;
  favorite_item_rarity: string | null;
  favorite_item_phase: number | null;
  favorite_item_level: number | null;
  equipments: {
    slot: string;
    tier: number;
    level: number;
    is_overload: boolean;
    effects: string[];
    effect_levels?: number[];
  }[];
}

export interface NikkeCharacterDetailResponse {
  name_code: number;
  detail: NikkeUnitDetailPatch | null;
  error: string | null;
}

export interface NikkeUnit {
  name_code: number;
  resource_id: string;
  name: string;
  rarity: string;
  manufacturer: string;
  class_name: string;
  element: string;
  weapon_type: string;
  burst: string;
  level: number;
  combat: number;
  limit_break: number;
  core_level: number;
  bond_level: number | null;
  skill1_lv: number | null;
  skill2_lv: number | null;
  burst_lv: number | null;
  cube_name: string | null;
  cube_level: number | null;
  favorite_item_name?: string | null;
  favorite_item_rarity?: string | null;
  favorite_item_phase: number | null;
  favorite_item_level: number | null;
  equipments: {
    slot: string;
    tier: number;
    level: number;
    is_overload: boolean;
    effects: string[];
    effect_levels?: number[];
  }[];
  avatar_url: string;
  portrait_url: string;
  detail_loaded?: boolean;
  equipped_costume?: string | null;
  arena_combat?: number | null;
  arena_cube_name?: string | null;
  arena_cube_level?: number | null;
}

export interface NikkeProfile {
  nickname: string;
  game_uid: string;
  server_name: string;
  avatar_url: string;
  commander_level: number;
  synchro_level: number;
  outpost_level: number;
  union_name: string;
  union_level: number | null;
  normal_campaign: string;
  hard_campaign: string;
  nikke_count: number;
  costume_count: number | null;
  top_combat: number;
  towers: {
    tribe: number | null;
    elysion: number | null;
    missilis: number | null;
    tetra: number | null;
    pilgrim: number | null;
  } | null;
  recycle_room: {
    general: number;
    attacker: number;
    defender: number;
    supporter: number;
    elysion?: number;
    missilis?: number;
    tetra?: number;
    pilgrim?: number;
    abnormal?: number;
  } | null;
  currencies?: NikkeCurrencies | null;
  sim_overclock?: NikkeSimOverclock | null;
  outpost_details?: NikkeOutpostDetails | null;
  pinned_combat?: number;
  pinned_squad?: NikkeUnit[];
  top_squad: NikkeUnit[];
  roster: NikkeUnit[];
}

export interface NikkeProfileResponse {
  connected: boolean;
  fetched_at: string;
  profile: NikkeProfile | null;
  error: string | null;
}

export async function fetchHoyoProfile(
  game: "GenshinImpact" | "StarRail" | "ZenlessZoneZero"
): Promise<HoyoProfileResponse> {
  return callBackend<HoyoProfileResponse>("fetch_hoyo_profile", { game });
}

export async function fetchHoyoCharacterDetail(
  game: "GenshinImpact" | "StarRail" | "ZenlessZoneZero",
  characterId: number
): Promise<HoyoCharacterDetailResponse> {
  return callBackend<HoyoCharacterDetailResponse>("fetch_hoyo_character_detail", {
    game,
    characterId,
  });
}

export async function fetchHoyoLedgers(): Promise<HoyoLedgersBundle> {
  return callBackend<HoyoLedgersBundle>("fetch_hoyo_ledgers");
}

export async function fetchArknightsProfile(): Promise<ArknightsProfileResponse> {
  return callBackend<ArknightsProfileResponse>("fetch_arknights_profile");
}

export async function getCachedArknightsProfile(): Promise<ArknightsProfile | null> {
  return callBackend<ArknightsProfile | null>("get_cached_arknights_profile");
}

export async function fetchEndfieldProfile(): Promise<EndfieldProfileResponse> {
  return callBackend<EndfieldProfileResponse>("fetch_endfield_profile");
}

export async function fetchNikkeProfile(): Promise<NikkeProfileResponse> {
  return callBackend<NikkeProfileResponse>("fetch_nikke_profile");
}

export async function fetchNikkeCharacterDetail(
  nameCode: number
): Promise<NikkeCharacterDetailResponse> {
  return callBackend<NikkeCharacterDetailResponse>("fetch_nikke_character_detail", {
    nameCode,
  });
}

/* ===========================
   WUTHERING WAVES (KURO LAUNCHER API & CONVENE PITY)
=========================== */

export interface WuwaStatus {
  connected: boolean;
  uid: string | null;
  name: string | null;
  region: string | null;
  level: number | null;
  last_synced: string | null;
  has_convene_cache: boolean;
}

export interface WuwaGeetestResult {
  lot_number: string;
  captcha_output: string;
  pass_token: string;
  gen_time: string;
}

export interface WuwaBattlePass {
  level: number;
  is_open: boolean;
  exp: number;
  exp_limit: number;
  week_exp: number;
  week_exp_limit: number;
}

export interface WuwaBikeInfo {
  level: number;
  exp: number;
  next_exp: number;
  skins_count: number;
  stickers_count: number;
}

export interface WuwaMusicSummary {
  collected_tracks: number;
  total_tracks: number;
  completed_albums: number;
  total_albums: number;
}

export interface WuwaProfile {
  connected: boolean;
  uid: string;
  name: string;
  region: string;
  avatar_url: string | null;
  banner_portrait_url?: string | null;
  avatar_element_id?: number | null;
  level: number;
  world_level: number;
  active_days: number;
  create_time: number;
  character_count: number;
  sonance_casket_count: number;
  waveplates: number;
  max_waveplates: number;
  waveplates_recover_ts: number;
  stored_waveplates: number;
  max_stored_waveplates: number;
  stored_waveplates_recover_ts: number;
  activity_points: number;
  max_activity_points: number;
  weekly_challenge_left: number;
  chests: Record<string, number>;
  basic_chests: Record<string, number>;
  tidal_heritages: Record<string, number>;
  battle_pass: WuwaBattlePass | null;
  bike?: WuwaBikeInfo | null;
  music?: WuwaMusicSummary | null;
  fetched_at: string;
  stale: boolean;
  error: string | null;
}

export interface WuwaLoginResponse {
  ok: boolean;
  needs_geetest: boolean;
  captcha_id: string | null;
  message: string;
  status: WuwaStatus | null;
  profile: WuwaProfile | null;
}

export interface WuwaConvenePull {
  name: string;
  resource_id: number;
  resource_type: string;
  quality: number;
  time: string;
  pity: number;
}

export interface WuwaConveneBanner {
  pool_type: number;
  name: string;
  total_pulls: number;
  pity_5: number;
  pity_4: number;
  hard_pity: number;
  avg_pity_5: number | null;
  five_stars: WuwaConvenePull[];
  recent_pulls?: WuwaConvenePull[];
}

export interface WuwaConveneSummary {
  player_id: string;
  server_id: string;
  region: string;
  synced_at: string;
  total_pulls: number;
  banners: WuwaConveneBanner[];
}

export async function getWuwaStatus(): Promise<WuwaStatus> {
  return callBackend<WuwaStatus>("get_wuwa_status");
}

export async function wuwaLogin(
  email: string,
  password: string,
  region?: string | null,
  geetest?: WuwaGeetestResult | null
): Promise<WuwaLoginResponse> {
  return callBackend<WuwaLoginResponse>("wuwa_login", {
    email,
    password,
    region: region ?? null,
    geetest: geetest ?? null,
  });
}

export async function openWuwaGeetest(lang?: string): Promise<WuwaGeetestResult> {
  return callBackend<WuwaGeetestResult>("open_wuwa_geetest", {
    lang: lang ?? null,
  });
}

export async function fetchWuwaProfile(
  forceRefresh = false
): Promise<WuwaProfile> {
  return callBackend<WuwaProfile>("fetch_wuwa_profile", {
    forceRefresh,
  });
}

export async function syncWuwaConvene(
  manualUrl?: string | null
): Promise<WuwaConveneSummary> {
  return callBackend<WuwaConveneSummary>("sync_wuwa_convene", {
    manualUrl: manualUrl ?? null,
  });
}

export async function getWuwaConveneCache(): Promise<WuwaConveneSummary | null> {
  return callBackend<WuwaConveneSummary | null>("get_wuwa_convene_cache");
}

export async function disconnectWuwa(): Promise<void> {
  return callBackend<void>("disconnect_wuwa");
}

/* ===========================
   FATE/GRAND ORDER (RAYSHIFT & ATLAS ACADEMY)
=========================== */

export interface FgoAccount {
  region: string;
  friend_code: string;
  formatted_friend_code: string;
  master_name: string;
  master_level: number;
  message: string;
  rayshift_synced: boolean;
  rayshift_url: string;
  last_login: number;
  last_rayshift_update: number;
}

export interface FgoStatus {
  connected: boolean;
  account: FgoAccount | null;
}

export interface FgoApState {
  current_ap: number;
  max_ap: number;
  ap_regen_interval_secs: number;
  secs_until_next_ap: number;
  secs_until_full: number;
  updated_at: number;
  is_capped: boolean;
  is_overflow: boolean;
}

export interface FgoCommandCode {
  collection_no: number;
  name: string;
  rarity: number;
  icon_url: string;
  detail: string;
  card_index: number;
}

export interface FgoSupportCe {
  collection_no: number;
  name: string;
  rarity: number;
  level: number;
  atk: number;
  hp: number;
  mlb: boolean;
  face_url: string;
  portrait_url: string;
  effect: string;
  mlb_effect: string;
  atlas_url: string;
}

export interface FgoMultiplierRow {
  label: string;
  values: string[];
  scaling: "lv" | "np" | "oc" | string;
}

export interface FgoServantSkill {
  num: number;
  name: string;
  level: number;
  upgraded: boolean;
  cooldown: number;
  icon_url: string;
  detail: string;
  multipliers?: FgoMultiplierRow[];
}

export interface FgoAppendSkill {
  num: number;
  name: string;
  level: number;
  icon_url: string;
  detail: string;
}

export interface FgoNoblePhantasm {
  name: string;
  card: string;
  rank: string;
  np_type: string;
  level: number;
  detail: string;
  multipliers?: FgoMultiplierRow[];
}

export interface FgoSupportServant {
  slot_index: number;
  slot_class: string;
  collection_no: number;
  servant_id: number;
  name: string;
  class_name: string;
  rarity: number;
  attribute: string;
  level: number;
  np_level: number;
  atk: number;
  hp: number;
  fou_atk: number;
  fou_hp: number;
  skill_levels: number[];
  append_levels: number[];
  cards: string[];
  face_url: string;
  portrait_url: string;
  ascension_urls: string[];
  narrow_url: string;
  skills: FgoServantSkill[];
  append_skills: FgoAppendSkill[];
  noble_phantasm: FgoNoblePhantasm | null;
  command_codes: FgoCommandCode[];
  ce: FgoSupportCe | null;
  atlas_url: string;
}

export interface FgoSupportDeck {
  key: string;
  label: string;
  kind: string;
  deck_index: number;
  deck_bit: number;
  image_url: string;
  servants: FgoSupportServant[];
}

export interface FgoEventItem {
  id: number;
  name: string;
  event_type: string;
  category: string;
  started_at: number;
  ended_at: number;
  ends_in_secs: number;
  starts_in_secs: number;
  atlas_url: string;
  banner_url?: string;
}

export interface FgoMasterMission {
  id: number;
  detail: string;
}

export interface FgoMasterMissionGroup {
  id: number;
  title: string;
  is_weekly: boolean;
  started_at: number;
  ended_at: number;
  ends_in_secs: number;
  missions: FgoMasterMission[];
}

export interface FgoDailyGate {
  day_name: string;
  server_label: string;
  ember_classes: string[];
  training_class: string;
  daily_reset_in_secs: number;
  weekly_reset_in_secs: number;
}

export interface FgoServantIndexEntry {
  id: number;
  collection_no: number;
  name: string;
  class_name: string;
  rarity: number;
  face_url: string;
  atk_max: number;
  hp_max: number;
}

export interface FgoServantDossier {
  id: number;
  collection_no: number;
  name: string;
  original_name: string;
  class_name: string;
  rarity: number;
  cost: number;
  attribute: string;
  gender: string;
  atk_base: number;
  atk_max: number;
  hp_base: number;
  hp_max: number;
  lv_max: number;
  cards: string[];
  face_url: string;
  ascension_urls: string[];
  narrow_url: string;
  skills: FgoServantSkill[];
  append_skills: FgoAppendSkill[];
  passive_skills: FgoServantSkill[];
  noble_phantasm: FgoNoblePhantasm | null;
  atlas_url: string;
}

export interface FgoProfile {
  account: FgoAccount;
  ap: FgoApState;
  daily_gate: FgoDailyGate;
  decks: FgoSupportDeck[];
  active_events: FgoEventItem[];
  active_campaigns: FgoEventItem[];
  upcoming_events: FgoEventItem[];
  weekly_missions: FgoMasterMissionGroup | null;
  campaign_missions: FgoMasterMissionGroup[];
  servant_count_in_region: number;
  stale: boolean;
}

export interface FgoNotesResponse {
  connected: boolean;
  fetched_at: string;
  profile: FgoProfile | null;
  error: string | null;
}

export async function getFgoStatus(): Promise<FgoStatus> {
  return callBackend<FgoStatus>("get_fgo_status");
}

export async function saveFgoAccount(
  region: string,
  friendCode: string,
  masterName?: string,
  masterLevel?: number
): Promise<FgoStatus> {
  return callBackend<FgoStatus>("save_fgo_account", {
    region,
    friendCode,
    masterName: masterName ?? null,
    masterLevel: masterLevel ?? null,
  });
}

export async function disconnectFgo(): Promise<void> {
  return callBackend<void>("disconnect_fgo");
}

export async function fetchFgoProfile(
  forceRefresh?: boolean
): Promise<FgoNotesResponse> {
  return callBackend<FgoNotesResponse>("fetch_fgo_profile", {
    forceRefresh: forceRefresh ?? false,
  });
}

export async function updateFgoAp(
  currentAp: number,
  maxAp?: number
): Promise<FgoApState> {
  return callBackend<FgoApState>("update_fgo_ap", {
    currentAp,
    maxAp: maxAp ?? null,
  });
}

export async function searchFgoServants(
  query: string,
  className?: string,
  rarity?: number,
  region?: string
): Promise<FgoServantIndexEntry[]> {
  return callBackend<FgoServantIndexEntry[]>("search_fgo_servants", {
    query,
    className: className ?? null,
    rarity: rarity ?? null,
    region: region ?? null,
  });
}

export async function fetchFgoServantDetail(
  collectionNo: number,
  region?: string
): Promise<FgoServantDossier> {
  return callBackend<FgoServantDossier>("fetch_fgo_servant_detail", {
    collectionNo,
    region: region ?? null,
  });
}

export async function listFgoBattlePlans(): Promise<FgoBattlePlanSummary[]> {
  return callBackend<FgoBattlePlanSummary[]>("list_fgo_battle_plans");
}

export async function loadFgoBattlePlan(
  fileName: string
): Promise<FgoBattlePlan> {
  return callBackend<FgoBattlePlan>("load_fgo_battle_plan", { fileName });
}

export async function saveFgoBattlePlan(
  plan: FgoBattlePlan
): Promise<FgoBattlePlanSummary> {
  return callBackend<FgoBattlePlanSummary>("save_fgo_battle_plan", { plan });
}

export async function deleteFgoBattlePlan(fileName: string): Promise<void> {
  return callBackend<void>("delete_fgo_battle_plan", { fileName });
}

export interface AdminModeStatus {
  is_elevated: boolean;
  run_as_admin_enabled: boolean;
  exe_path: string;
}

export async function getAdminModeStatus(): Promise<AdminModeStatus> {
  return callBackend<AdminModeStatus>("get_admin_mode_status");
}

export async function setAdminMode(enabled: boolean): Promise<AdminModeStatus> {
  return callBackend<AdminModeStatus>("set_admin_mode", { enabled });
}

export async function relaunchAsAdmin(): Promise<void> {
  return callBackend<void>("relaunch_as_admin");
}

export interface AppBootstrapSnapshot {
  install_status: InstallStatus;
  ui_state: Record<string, unknown> | null;
  environment: EnvironmentScan | null;
  run_history: RunHistoryResponse | null;
  active_run: ActiveRun | null;
  webhook_config: WebhookConfig;
  runtime_status: GameRuntimeSnapshot;
  pity_summary: GamePitySummary[] | null;
}

export async function bootstrapAppState(): Promise<AppBootstrapSnapshot> {
  return callBackend<AppBootstrapSnapshot>("bootstrap_app_state");
}
