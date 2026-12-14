import { describe, expect, it } from "vitest";
import { diffUiPreferences } from "../uiStatePatch";

describe("paired device preference saves", () => {
  const stale = {
    enabledGames: ["StarRail", "SilverPalace"],
    migratedGames: [],
    quickNotes: [{ id: "1", text: "Weekly", done: false }],
    collapsedGroups: { games: false },
    prefs: { enableAnimations: true },
  };

  it("sends just the changed keys even if the paired game snapshot diverged", () => {
    const desktop = { ...stale, enabledGames: ["StarRail"], migratedGames: ["SilverPalace"] };
    for (const edited of [
      { quickNotes: [] },
      { collapsedGroups: { games: true } },
      { prefs: { enableAnimations: false } },
      { quickNotes: [], collapsedGroups: { games: true } },
    ]) {
      expect(diffUiPreferences(desktop, { ...stale, ...edited })).toEqual(edited);
    }
  });

  it("skips equal cloned data and limits hydration saves to local edits", () => {
    expect(diffUiPreferences(stale, structuredClone(stale))).toEqual({});
    expect(diffUiPreferences({}, stale, new Set(["quickNotes"]))).toEqual({
      quickNotes: stale.quickNotes,
    });
    expect(diffUiPreferences(stale, stale, new Set(["quickNotes"]))).toEqual({});
  });
});
