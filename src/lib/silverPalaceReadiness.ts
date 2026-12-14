import type { GameProbe, SilverPalaceInstallInfo } from "./tauri";

// The Hub's install cache is refreshed on the game page. A subsequent scan,
// including an explicit negative result, takes precedence over that cache.
export function silverPalaceReadiness(
  probe?: Pick<GameProbe, "game_detected" | "bot_detected"> | null,
  cached?: Pick<SilverPalaceInstallInfo, "game_installed" | "launcher_installed"> | null
) {
  const client = probe?.game_detected ?? cached?.game_installed ?? false;
  const launcher = probe?.bot_detected ?? cached?.launcher_installed ?? false;
  return {
    client,
    launcher,
    label: launcher ? "Launcher ready" : client ? "Client only" : "Not detected",
    footer: launcher
      ? client ? "Installed · News & events" : "Launcher ready · News & events"
      : client ? "Launcher missing · News & events" : "News & events",
  };
}

export const SILVER_PALACE_PATH_HINT = "Set Launcher.exe in Settings → Games & Paths";
