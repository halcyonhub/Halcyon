import type { UiState } from "./tauri";

// Game selection has its own atomic commands and must never ride along with
// an unrelated preference, including during hydration or a bridge reconnect.
const preferenceKeys = [
  "widgets",
  "prefs",
  "collapsedGroups",
  "shortcuts",
  "serverRegion",
  "quickNotes",
] as const;

export function diffUiPreferences(
  previous: UiState,
  current: UiState,
  editedBeforeHydration?: ReadonlySet<string>
): UiState {
  const patch: UiState = {};
  for (const key of preferenceKeys) {
    if (editedBeforeHydration && !editedBeforeHydration.has(key)) continue;
    if (current[key] === undefined || current[key] === previous[key]) continue;
    if (JSON.stringify(current[key]) !== JSON.stringify(previous[key])) {
      patch[key as string] = current[key];
    }
  }
  return patch;
}
