import { createContext, useContext } from "react";

export type BotUpdateMethod = "silent" | "launcher";

export interface AppPreferences {
  // Behavior
  checkUpdatesOnLaunch: boolean;
  autoTranslateNotes: boolean;
  notifyOnFinish: boolean;
  minimizeToTrayOnClose: boolean;
  botUpdateMethod: BotUpdateMethod;

  // Appearance
  showThemeToggleInTitlebar: boolean;

  // Performance & Visual Effects
  lowPerformanceMode: boolean;
  shimmerAsciiArt: boolean;
  showBrailleArt: boolean;
  showDitherTextures: boolean;
  enableBackdropBlur: boolean;
  enableAnimations: boolean;
  highDpiCanvas: boolean;
}

export const DEFAULT_APP_PREFERENCES: AppPreferences = {
  checkUpdatesOnLaunch: true,
  autoTranslateNotes: true,
  notifyOnFinish: true,
  minimizeToTrayOnClose: true,
  botUpdateMethod: "silent",

  showThemeToggleInTitlebar: false,

  lowPerformanceMode: false,
  shimmerAsciiArt: false,
  showBrailleArt: true,
  showDitherTextures: true,
  enableBackdropBlur: true,
  enableAnimations: true,
  highDpiCanvas: true,
};

export interface EffectiveVisualPrefs {
  lowPerformanceMode: boolean;
  shimmerAsciiArt: boolean;
  showBrailleArt: boolean;
  showDitherTextures: boolean;
  enableBackdropBlur: boolean;
  enableAnimations: boolean;
  highDpiCanvas: boolean;
}

export function resolveVisualPrefs(prefs: AppPreferences): EffectiveVisualPrefs {
  if (prefs.lowPerformanceMode) {
    return {
      lowPerformanceMode: true,
      shimmerAsciiArt: false,
      showBrailleArt: false,
      showDitherTextures: false,
      enableBackdropBlur: false,
      enableAnimations: false,
      highDpiCanvas: false,
    };
  }
  return {
    lowPerformanceMode: false,
    shimmerAsciiArt: prefs.shimmerAsciiArt,
    showBrailleArt: prefs.showBrailleArt,
    showDitherTextures: prefs.showDitherTextures,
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
