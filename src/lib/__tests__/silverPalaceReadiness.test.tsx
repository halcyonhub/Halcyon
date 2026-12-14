import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  GameClientsUpdatesSection,
  setCachedGameUpdateInfo,
} from "../../components/GameUpdaterPanel";
import { silverPalaceReadiness } from "../silverPalaceReadiness";

vi.mock("../tauri", () => ({ isTauriEnv: () => true }));

describe("Silver Palace scan readiness", () => {
  const installed = { game_installed: true, launcher_installed: true };

  it.each([
    [false, false, "Not detected", "News & events"],
    [true, false, "Client only", "Launcher missing · News & events"],
    [false, true, "Launcher ready", "Launcher ready · News & events"],
    [true, true, "Launcher ready", "Installed · News & events"],
  ] as const)("prefers scan client=%s launcher=%s over cached installation", (client, launcher, label, footer) => {
    expect(silverPalaceReadiness({ game_detected: client, bot_detected: launcher }, installed))
      .toEqual({ client, launcher, label, footer });
  });

  it("uses cached installation only before the first probe", () => {
    expect(silverPalaceReadiness(undefined, installed).launcher).toBe(true);
    expect(silverPalaceReadiness().launcher).toBe(false);
  });
});

describe("Silver Palace updater card", () => {
  function card(client: boolean, launcher: boolean | undefined) {
    setCachedGameUpdateInfo({
      game_id: "SilverPalace", provider: "launcher", region: "global",
      install_dir: client ? "D:\\Silver Palace" : null,
      installed_version: client ? "1.0.1.0" : null,
      launcher_available: launcher,
      latest_version: null, predownload_version: null,
      update_available: false, predownload_available: false,
      download_bytes: 0, unpacked_bytes: 0,
      supports_native_update: false, supports_verify: false, supports_predownload: false,
      available_voice_packs: [], installed_voice_packs: [], status_note: null,
    });
    return renderToStaticMarkup(<GameClientsUpdatesSection enabledGames={["SilverPalace"]} />);
  }

  it("suppresses launch and shows path guidance even with a client version", () => {
    for (const html of [card(true, false), card(false, false), card(true, undefined)]) {
      expect(html).not.toContain("Open launcher");
      expect(html).not.toContain("Launcher managed");
      expect(html).toContain("Games &amp; Paths");
    }
    expect(card(true, false)).toContain("Client only");
  });

  it("offers the official launcher with or without a client", () => {
    expect(card(false, true)).toContain("Launcher ready");
    expect(card(false, true)).toContain("Open launcher");
    expect(card(true, true)).toContain("Open launcher");
  });
});
