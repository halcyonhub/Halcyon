# Halcyon Performance & Footprint Study

This document explains the architectural measurements and comparisons summarized on the [Halcyon website](https://zequen.github.io/Halcyon/).

---

## Architecture Summary

**Halcyon** is built natively with **Tauri v2**, **Rust** (`lto = true`, `strip = true`, `opt-level = 3`), and **React 19** on top of Windows' built-in Microsoft Edge WebView2 runtime:

- **No bundled browser or Python runtime:** Unlike Electron or QtWebEngine/CEF launchers, Halcyon reuses the OS-provided WebView2 component.
- **Zero always-on background services:** Halcyon registers standard Windows Task Scheduler jobs (`HalcyonGachaDailies`) so scheduled runs wake cleanly even when Halcyon is completely closed (**0 MB RAM / 0% CPU** while closed).
- **Sequential bot execution:** Halcyon orchestrates whichever open-source community bots you choose to enable, launching **one bot at a time** and cleaning up processes cleanly before moving to the next game.
- **No cloud telemetry:** All tokens, cookies, schedules, and screenshots stay strictly on your PC (`%APPDATA%\Halcyon`), and the optional remote phone bridge binds strictly to loopback (`127.0.0.1:1422`) behind your private Tailscale tailnet.

---

## Side-by-Side Comparison

| Metric | Halcyon *(Tauri v2 + Rust)* | Standalone Bots *(3–6 tools manually)* | HoYoPlay *(Official HoYoverse Launcher)* |
| :--- | :--- | :--- | :--- |
| **Installer & Disk Storage** | **9.5 MB** NSIS `.exe` (`10.5 MB` MSI) · **14.4 MB** unpacked `halcyon.exe`; uses system WebView2 | **~1.5 – 4+ GB** typical (**~8.6 GB** measured locally across all 6 bot runtimes) | **~260 – 300+ MB** installed (**1 GB** official minimum free space required); bundles QtWebEngine / CEF |
| **Idle Memory (RAM)** | **0 MB** when closed (Task Scheduler wakes runs); shared system WebView2 when open | Separate `.NET WPF`, `PySide6/Qt`, `Electron`, or `Python/ONNX` runtime per open window | Multi-process `HYP.exe` + `QtWebEngineProcess` (**~60 – 200+ MB** typical idle in tray) |
| **Background CPU & Services** | **0%** idle CPU · **0** always-on Windows services · **0 B** cloud telemetry · launches **1 bot at a time** | Manual Task Scheduler scripts or multiple tray apps; up to 6 separate updaters | Minimizes to system tray by default (`HYP.exe` persists); animated `.webm` banners can add GPU/CPU load |
| **Startup Speed** | **Sub-second** native Rust shell (no bundled V8/Chromium cold boot) | Separate cold boot per bot and runtime | Multi-second CEF/QtWebEngine cold boot + banner/news feed load |
| **Daily Setup & Maintenance** | **1 hub**, searchable domain/stage pickers, visual routine builder, crash-safe config backups, 1-click updates | Up to 6 folders, 6 GUIs, 6 YAML/JSON configs, and 6 updaters | Manual game launches only — zero daily automation, scheduling, or bot management |
| **Game & Companion Coverage** | **6 games across 4 publishers** (+2 planned) · live stamina, 9 endgame timers, local 5★ pity, auto web check-ins, 1-click redeem codes, Discord & Tailscale | 1 game per tool · no unified dashboard, pity tracker, or Discord run cards | HoYoverse PC titles only · no live Resin/Power dashboard, pity counter, or check-ins |

---

## Measured Disk Breakdown (Local Windows 11 x64 Machine)

### Halcyon (`v0.1.5.1`)
- `Halcyon_0.1.5.1_x64-setup.exe` (NSIS installer): **9.50 MB**
- `Halcyon_0.1.5.1_x64_en-US.msi` (MSI installer): **10.48 MB**
- `halcyon.exe` (release binary): **14.43 MB**

### Community Bots Managed by Halcyon (`C:\Automation\bots\`)
Halcyon is an orchestrator and **does not replace** the disk space of the community bots you choose to install — your total bot storage depends strictly on which games you enable. Reference sizes measured on a full 6-game installation (excluding temporary download caches):

| Bot | Game | Runtime Stack | Measured Folder Size |
| :--- | :--- | :--- | ---: |
| **BetterGI** | Genshin Impact | .NET / WPF | ~703 MB |
| **March7thAssistant** | Honkai: Star Rail | Python / PySide | ~1.59 GB |
| **OneDragon + Env** | Zenless Zone Zero | Python / ONNX | ~3.84 GB |
| **MAA** | Arknights | C++ / WPF / Assets | ~567 MB |
| **MaaEnd** | Arknights: Endfield | Native / OCR Assets | ~415 MB |
| **NIKKEAutoScript** | GODDESS OF VICTORY: NIKKE | Python / PyWebIO | ~1.52 GB |
| **Combined (all 6)** | — | — | **~8.63 GB** |

---

## Notes & Transparency

- **Open-window RAM & cold-start times** vary across Windows systems depending on WebView2 version, installed graphics drivers, and SSD speed; therefore this page avoids publishing unverified single-machine millisecond or open-window MB numbers.
- **HoYoPlay figures** reflect official HoYoverse minimum launcher specifications (`~260–300+ MB` installed, `1 GB` minimum free disk space) and widely documented `HYP.exe` / `QtWebEngineProcess` tray behavior.
