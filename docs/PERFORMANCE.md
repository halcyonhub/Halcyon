# Halcyon Performance & Architecture Study

This document explains the architectural measurements and comparisons summarized on the [Halcyon website](https://halcyonhub.github.io/).

---

## Architecture Summary

**Halcyon** is built natively with **Tauri v2**, **Rust** (`lto = true`, `strip = true`, `opt-level = 3`), and **React 19** on top of Windows' built-in Microsoft Edge WebView2 runtime:

- **No bundled browser or shell-spawn overhead:** Unlike Electron or QtWebEngine/CEF launchers, Halcyon reuses the OS-provided WebView2 component and runs pooled native Rust HTTP (`ureq` with `rustls` + gzip) plus direct Win32 FFI instead of spawning `curl.exe` or PowerShell subprocesses.
- **Light tray footprint & zero closed overhead:** In headless/tray mode (for live playtime tracking, Discord RPC, or Tailscale Serve), Halcyon's native Rust process uses **~33 MB working set (~4.3 MB private bytes)** and **~0% idle CPU**. If you close Halcyon completely, Windows Task Scheduler (`HalcyonGachaDailies`) still wakes your scheduled morning runs with **0 MB RAM / 0% CPU**.
- **Sequential bot execution:** Halcyon orchestrates whichever open-source community bots you choose to enable, launching **one bot at a time** and cleaning up processes cleanly before moving to the next game.
- **No cloud telemetry:** All tokens, cookies, schedules, and screenshots stay strictly on your PC (`%APPDATA%\Halcyon`), and the optional remote phone bridge binds strictly to loopback (`127.0.0.1:1422`) behind your private Tailscale tailnet.

---

## Side-by-Side Comparison

| Metric | Halcyon *(Tauri v2 + Rust)* | Electron Desktop Hubs *(Bundled Chromium)* | HoYoPlay *(Official HoYoverse Launcher)* |
| :--- | :--- | :--- | :--- |
| **Runtime & Browser Overhead** | **0 bundled browsers** · single native Rust executable using system WebView2 | Ships a **bundled Chromium + Node.js** runtime per app | Ships a **bundled QtWebEngine / CEF** browser runtime |
| **Tray & Idle Memory (RAM)** | **~33 MB** working set (~4.3 MB private) in tray/headless Rust mode; **0 MB** when closed (Task Scheduler wakes runs); shared WebView2 while window is open | **~150 to 350+ MB** typical idle in tray (bundled Chromium process stays resident) | Multi-process `HYP.exe` + `QtWebEngineProcess` (**~60 to 200+ MB** typical idle in tray) |
| **Idle Background CPU & Services** | **~0%** idle CPU in tray (lightweight process polls for playtime/RPC) · **0** Windows services · **0** cloud telemetry · launches **1 bot at a time** | Persistent Chromium/Node tray process required for background features | Minimizes to system tray by default (`HYP.exe` persists); animated `.webm` banners can add GPU/CPU load |
| **Startup Speed** | **Sub-second** native Rust shell (no bundled V8/Chromium cold boot) | Multi-second Chromium + V8 cold boot | Multi-second CEF/QtWebEngine cold boot + banner/news feed load |
| **Daily Setup & Maintenance** | **1 hub**, searchable domain/stage pickers, visual routine builder, pre-launch game settings, crash-safe config backups, 1-click updates with auto-translated release notes | Often single-game or manually scripted | Manual game launches only; zero daily automation, scheduling, or bot management |
| **Game & Companion Coverage** | **9 games across 7 publishers** (7 automated including Fate/Grand Order Alpha + 9 with live profiles, playtime tracking, and launch settings) · unified build/CV inspector, live stamina & Waveplates, 9 endgame timers, local 5★ & Convene pity, MaaFgo Battle Skill Maker, auto web check-ins, 1-click redeem codes, Discord & Tailscale | Varies by tool | HoYoverse PC titles only · no live Resin/Power dashboard, pity counter, or check-ins |

---

## Managed Community Bots

Halcyon is an orchestrator and **does not replace** your game launchers or whichever optional community bots you choose to install. Your games, launchers, and enabled bots remain in their own folders:

| Bot | Game | Runtime Stack |
| :--- | :--- | :--- |
| **BetterGI** | Genshin Impact | .NET / WPF |
| **March7thAssistant** | Honkai: Star Rail | Python / PySide |
| **OneDragon** | Zenless Zone Zero | Python / ONNX |
| **MAA** | Arknights | C++ / WPF / Assets |
| **MaaEnd** | Arknights: Endfield | Native / OCR Assets |
| **NIKKEAutoScript** | GODDESS OF VICTORY: NIKKE | Python / PyWebIO |
| **MaaFgo (Alpha)** | Fate/Grand Order | MAA / Avalonia |

---

## Notes & Transparency

- **Disk usage varies across releases and setups:** Installer sizes change slightly with each release, and total bot disk usage depends strictly on which optional community bots, models, and game assets you choose to install. Because those figures vary across setups, this page avoids publishing fixed storage sizes.
- **Open-window RAM & cold-start times** also vary across Windows systems depending on WebView2 version, installed graphics drivers, and SSD speed.
