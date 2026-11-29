# Halcyon Performance & Footprint Study

This document explains the architectural measurements and comparisons summarized on the [Halcyon website](https://zequen.github.io/Halcyon/).

---

## Architecture Summary

**Halcyon** is built natively with **Tauri v2**, **Rust** (`lto = true`, `strip = true`, `opt-level = 3`), and **React 19** on top of Windows' built-in Microsoft Edge WebView2 runtime:

- **No bundled browser or Python runtime:** Unlike Electron or QtWebEngine/CEF launchers, Halcyon reuses the OS-provided WebView2 component.
- **Light tray footprint & zero closed overhead:** In headless/tray mode (for live playtime tracking, Discord RPC, or Tailscale Serve), Halcyon's native Rust process uses **~33 MB working set (~4.3 MB private bytes)** and **~0% idle CPU**. If you close Halcyon completely, Windows Task Scheduler (`HalcyonGachaDailies`) still wakes your scheduled morning runs with **0 MB RAM / 0% CPU**.
- **Sequential bot execution:** Halcyon orchestrates whichever open-source community bots you choose to enable, launching **one bot at a time** and cleaning up processes cleanly before moving to the next game.
- **No cloud telemetry:** All tokens, cookies, schedules, and screenshots stay strictly on your PC (`%APPDATA%\Halcyon`), and the optional remote phone bridge binds strictly to loopback (`127.0.0.1:1422`) behind your private Tailscale tailnet.

---

## Side-by-Side Comparison

| Metric | Halcyon *(Tauri v2 + Rust)* | Electron Desktop Hubs *(Bundled Chromium)* | HoYoPlay *(Official HoYoverse Launcher)* |
| :--- | :--- | :--- | :--- |
| **Hub Footprint *(excl. games & bots)*** | **11.1 MB** NSIS `.exe` (`12.3 MB` MSI) · **16.8 MB** unpacked `halcyon.exe`; uses system WebView2 | **~180 – 350 MB** installed; ships a bundled Chromium + Node.js runtime per app | **~260 – 300+ MB** installed (**1 GB** official minimum free space required); bundles QtWebEngine / CEF |
| **Tray & Idle Memory (RAM)** | **~33 MB** working set (~4.3 MB private) in tray/headless Rust mode; **0 MB** when closed (Task Scheduler wakes runs); shared WebView2 while window is open | **~150 – 350+ MB** typical idle in tray (bundled Chromium process stays resident) | Multi-process `HYP.exe` + `QtWebEngineProcess` (**~60 – 200+ MB** typical idle in tray) |
| **Idle Background CPU & Services** | **~0%** idle CPU in tray (lightweight process polls for playtime/RPC) · **0** Windows services · **0 B** cloud telemetry · launches **1 bot at a time** | Persistent Chromium/Node tray process required for background features | Minimizes to system tray by default (`HYP.exe` persists); animated `.webm` banners can add GPU/CPU load |
| **Startup Speed** | **Sub-second** native Rust shell (no bundled V8/Chromium cold boot) | Multi-second Chromium + V8 cold boot | Multi-second CEF/QtWebEngine cold boot + banner/news feed load |
| **Daily Setup & Maintenance** | **1 hub**, searchable domain/stage pickers, visual routine builder, pre-launch game settings, crash-safe config backups, 1-click updates with auto-translated release notes | Often single-game or manually scripted | Manual game launches only — zero daily automation, scheduling, or bot management |
| **Game & Companion Coverage** | **7 games across 5 publishers** (6 automated + 7 with live profiles, playtime tracking, and pre-launch settings; +2 planned) · unified build/CV inspector, live stamina, 9 endgame timers, local 5★ pity, auto web check-ins, 1-click redeem codes, Discord & Tailscale | Varies by tool | HoYoverse PC titles only · no live Resin/Power dashboard, pity counter, or check-ins |

---

## Measured Disk Breakdown (Local Windows 11 x64 Machine)

### Halcyon (`v0.2.1`)
- `Halcyon_0.2.1_x64-setup.exe` (NSIS installer): **11.08 MB**
- `Halcyon_0.2.1_x64_en-US.msi` (MSI installer): **12.25 MB**
- `halcyon.exe` (release binary): **16.82 MB**
- `halcyon.exe` idle tray/headless memory (measured live on Windows 11 x64): **32.8 MB** working set / **4.3 MB** private bytes

### Optional Community Bots Managed by Halcyon (`C:\Automation\bots\`)
Halcyon is an orchestrator and **does not replace** your game launchers or the disk space of whichever community bots you choose to install — your total bot storage depends strictly on which games you automate. Reference sizes measured on a full 6-game installation (excluding temporary download caches):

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

- **Open-window RAM & cold-start times** vary across Windows systems depending on WebView2 version, installed graphics drivers, and SSD speed; therefore this page avoids publishing unverified single-machine millisecond or open-window WebView2 MB numbers.
- **HoYoPlay figures** reflect official HoYoverse minimum launcher specifications (`~260–300+ MB` installed, `1 GB` minimum free disk space) and widely documented `HYP.exe` / `QtWebEngineProcess` tray behavior.
