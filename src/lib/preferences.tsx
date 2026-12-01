import { createContext, useContext } from "react";

export type BotUpdateMethod = "silent" | "launcher";
export type WindowSizePreset = "default" | "small";
export type BotUpdateMirror = "github" | "ghproxy" | "custom";
export type NotificationDelivery = "tray" | "toast";

export interface AppPreferences {
  // Behavior
  checkUpdatesOnLaunch: boolean;
  autoTranslateNotes: boolean;
  autoClaimDailyCheckins: boolean;
  notifyOnFinish: boolean;
  notificationDelivery: NotificationDelivery;
  minimizeToTrayOnClose: boolean;
  minimizeToTrayDuringRun: boolean;
  hideBotWindows: boolean;
  lowerResourceUsageDuringRun: boolean;
  botUpdateMethod: BotUpdateMethod;
  botUpdateMirror: BotUpdateMirror;
  customMirrorUrl: string;
  shortcutsEnabled: boolean;

  // Discord Rich Presence & Stamina Alerts
  discordRpcEnabled: boolean;
  discordRpcShowGame: boolean;
  discordRpcShowAccountDetails: boolean;
  discordRpcShowIdle: boolean;
  discordRpcClientId: string;
  discordRpcGameClientIds?: Partial<Record<string, string>>;
  staminaAlertsEnabled: boolean;
  staminaAlertThresholdPct: number;
  staminaAlertDiscord: boolean;
  endgameAlertsEnabled: boolean;
  endgameAlertHours: number;
  endgameAlertDiscord: boolean;

  // Appearance & Window
  windowSize: WindowSizePreset;
  showThemeToggleInTitlebar: boolean;

  // Performance & Visual Effects
  lowPerformanceMode: boolean;
  shimmerAsciiArt: boolean;
  showBrailleArt: boolean;
  showDitherTextures: boolean;
  showMatrixProgressBars: boolean;
  enableBackdropBlur: boolean;
  enableAnimations: boolean;
  highDpiCanvas: boolean;
}

export const DEFAULT_APP_PREFERENCES: AppPreferences = {
  checkUpdatesOnLaunch: true,
  autoTranslateNotes: true,
  autoClaimDailyCheckins: false,
  notifyOnFinish: true,
  notificationDelivery: "tray",
  minimizeToTrayOnClose: true,
  minimizeToTrayDuringRun: true,
  hideBotWindows: true,
  lowerResourceUsageDuringRun: true,
  botUpdateMethod: "silent",
  botUpdateMirror: "github",
  customMirrorUrl: "",
  shortcutsEnabled: true,

  discordRpcEnabled: true,
  discordRpcShowGame: true,
  discordRpcShowAccountDetails: false,
  discordRpcShowIdle: false,
  discordRpcClientId: "",
  staminaAlertsEnabled: false,
  staminaAlertThresholdPct: 90,
  staminaAlertDiscord: true,
  endgameAlertsEnabled: false,
  endgameAlertHours: 24,
  endgameAlertDiscord: true,

  windowSize: "default",
  showThemeToggleInTitlebar: false,

  lowPerformanceMode: false,
  shimmerAsciiArt: false,
  showBrailleArt: true,
  showDitherTextures: true,
  showMatrixProgressBars: true,
  enableBackdropBlur: true,
  enableAnimations: true,
  highDpiCanvas: true,
};

export interface EffectiveVisualPrefs {
  lowPerformanceMode: boolean;
  shimmerAsciiArt: boolean;
  showBrailleArt: boolean;
  showDitherTextures: boolean;
  showMatrixProgressBars: boolean;
  enableBackdropBlur: boolean;
  enableAnimations: boolean;
  highDpiCanvas: boolean;
}

export function resolveVisualPrefs(
  prefs: AppPreferences,
  isRunningGame = false
): EffectiveVisualPrefs {
  if (prefs.lowPerformanceMode) {
    return {
      lowPerformanceMode: true,
      shimmerAsciiArt: false,
      showBrailleArt: false,
      showDitherTextures: false,
      showMatrixProgressBars: false,
      enableBackdropBlur: false,
      enableAnimations: false,
      highDpiCanvas: false,
    };
  }
  if (prefs.lowerResourceUsageDuringRun && isRunningGame) {
    // When a game/emulator is running, lower OS CPU priority (in App.tsx) and drop heavy
    // background canvas shimmer/HiDPI without stripping UI animations, transitions, or hover feel.
    return {
      lowPerformanceMode: false,
      shimmerAsciiArt: false,
      showBrailleArt: prefs.showBrailleArt,
      showDitherTextures: prefs.showDitherTextures,
      showMatrixProgressBars: prefs.showMatrixProgressBars,
      enableBackdropBlur: prefs.enableBackdropBlur,
      enableAnimations: prefs.enableAnimations,
      highDpiCanvas: false,
    };
  }
  return {
    lowPerformanceMode: false,
    shimmerAsciiArt: prefs.shimmerAsciiArt,
    showBrailleArt: prefs.showBrailleArt,
    showDitherTextures: prefs.showDitherTextures,
    showMatrixProgressBars: prefs.showMatrixProgressBars,
    enableBackdropBlur: prefs.enableBackdropBlur,
    enableAnimations: prefs.enableAnimations,
    highDpiCanvas: prefs.highDpiCanvas,
  };
}

export const VisualPrefsContext = createContext<EffectiveVisualPrefs>(
  resolveVisualPrefs(DEFAULT_APP_PREFERENCES)
);

export function useVisualPrefs(): EffectiveVisualPrefs {
  return useContext(VisualPrefsContext);
}
