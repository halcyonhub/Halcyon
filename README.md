<div align="center">
  <img src="./public/halcyon.svg" alt="Halcyon Logo" width="76" height="76" />
  <h1>Halcyon</h1>
  <p><strong>A cozy-dark Windows automation hub for gacha dailies, visual routines, live telemetry, and remote control.</strong></p>

  <p>
    <a href="https://github.com/zequen/Halcyon/releases/latest">
      <img src="https://img.shields.io/badge/release-v0.1.5.1-d6b46a?style=flat-square&labelColor=1e1c22" alt="Release v0.1.5.1" />
    </a>
    <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-7E97B8?style=flat-square&labelColor=1e1c22" alt="Windows 10/11" />
    <img src="https://img.shields.io/badge/stack-Tauri%20v2%20%C2%B7%20React%2019%20%C2%B7%20Rust-a696d6?style=flat-square&labelColor=1e1c22" alt="Tauri v2 · React 19 · Rust" />
    <a href="./LICENSE">
      <img src="https://img.shields.io/badge/license-AGPL--3.0-82be90?style=flat-square&labelColor=1e1c22" alt="AGPL-3.0 License" />
    </a>
  </p>

  <p>
    <a href="#supported-games">Supported Games</a> ·
    <a href="#features">Features</a> ·
    <a href="#quick-start">Quick Start</a> ·
    <a href="#remote-access">Remote Access</a> ·
    <a href="#building-from-source">Development</a> ·
    <a href="#license--legal">License</a>
  </p>
</div>

---

## Overview

**Halcyon** brings your daily gacha automation bots, live account telemetry, endgame reset countdowns, banner pity history, and Windows scheduling into one calm, native desktop hub — built with **Tauri v2**, **Rust**, and **React 19**.

Instead of juggling six separate bot folders, Task Scheduler scripts, and companion apps, Halcyon lets you configure domains/stages, chain games visually with conditional logic, monitor runs from your phone over Tailscale, and receive Discord alerts when dailies finish or stamina nears cap.

---

## Supported Games

| Game | Bot Engine | Live Telemetry API | Endgame & Resets | Check-ins / Codes | Pity Counter |
| --- | --- | --- | --- | --- | --- |
| **Genshin Impact** | BetterGI | HoYoLAB | Abyss · Theater · Stygian | Auto/1-Click + Codes | Local WebCache |
| **Honkai: Star Rail** | March7thAssistant | HoYoLAB | MoC · Pure Fiction · AS | Auto/1-Click + Codes | Local WebCache |
| **Zenless Zone Zero** | OneDragon | HoYoLAB | Shiyu · Deadly Assault | Auto/1-Click + Codes | Local WebCache |
| **Arknights: Endfield** | MaaEnd | SKPort | Daily & Protocol Pass | Auto/1-Click | — |
| **Arknights** | MAA | Yostar Passport | Weekly Annihilation | — | — |
| **Goddess of Victory: NIKKE** | NIKKEAutoScript | BlaBlaLink | Outpost · Campaign | — | — |

> **Planned:** *Wuthering Waves* and *Fate/Grand Order* are scaffolded under **Coming soon** for future releases.

---

## Features

### Visual Routine Builder
- **Node-based workflow canvas** with Trigger, Game, Condition, and End Action (`Close all`, `Leave last open`, `Sleep`, `Shut down`) nodes.
- **Live Conditions** — branch on local weekday, installed bot status, or live **Stamina / Sanity** across Genshin, Star Rail, ZZZ, Endfield, and Arknights.
- **Per-Node Config Overrides** — temporarily override a game's domain, stage, or weekly tasks for a single routine with crash-safe backup & automatic recovery on startup.
- **Auto-Layout & Test Path (Dry-Run)** — organize messy graphs with one click, auto-pan smoothly to newly added nodes, and preview which branch would execute right now without launching any game.

### Live Telemetry, Endgame & Banner Pity
- **Customizable 6-Column Overview Grid** — drag-and-resize widgets for individual games, **Stamina / Resin / Sanity**, **Endgame & Resets**, **Daily Web Check-ins**, **Redeem Codes**, **Banner Pity**, **Server Reset Countdowns**, **Quick Routines**, **Recent Runs**, and **Farming Checklist**.
- **9 Live Endgame Trackers** — tracks clear progress and exact reset countdowns for Spiral Abyss, Imaginarium Theater, Stygian Onslaught, Memory of Chaos, Pure Fiction, Apocalyptic Shadow, Shiyu Defense, Deadly Assault, and Arknights Weekly Annihilation.
- **1-Click & Auto Daily Check-ins** — claim HoYoLAB & SKPort daily web rewards directly from each game card, detail page, or automatically once per day.
- **1-Click Redeem Codes** — fetches active promo/livestream codes for Genshin, Star Rail, and ZZZ with rate-limited **Redeem all** and a custom code input.
- **Local Pity / Pull Counter** — safely reads a temp copy of each HoYo game's Chromium `webCaches` to calculate 5★/S-Rank pity, 4★/A-Rank pity, 50/50 vs. Guaranteed status, and recent pull history (cached locally for instant access on desktop and phone).

### Remote Control & Live Monitoring
- **Tailscale HTTPS Bridge** — serves Halcyon's full desktop UI and real-time SSE event stream on loopback (`127.0.0.1:1422`), proxied securely over your private Tailscale tailnet with PWA Home Screen support and cross-device layout/preference sync.
- **Live Run Console Drawer** — click the active running indicator in the titlebar from anywhere to inspect live streaming bot output, routine step progress, or stop a run.
- **On-Demand Peek PC Screen** — snap and refresh a live view of your PC monitor directly in Halcyon's Lightbox while away from your desk.

### Discord Integrations & Alerts
- **Discord Rich Presence** — local Discord IPC presence supporting all 6 games (with optional per-game Discord Application IDs).
- **Discord Webhooks** — structured completion embeds (with completion screenshots attached) for standalone runs and visual routines, plus optional failure mentions.
- **Stamina Overcap Alerts & Endgame Reset Reminders** — throttled once-per-cycle alerts to the Notification Tray and Discord Webhook before stamina caps or uncleared endgame modes reset.

### Guided Setup, Settings & Reliability
- **2-Pane Settings** — clean category navigation with live search and automatic main-sidebar collapse/restore.
- **Fresh-PC Setup Wizard & Path Manager** — checks Windows prerequisites (`PowerShell 7`, `7-Zip`, `Git`, `Python`) and bots with 1-click installation, auto-detection, and custom executable paths.
- **Elevated Windows Task Scheduler** — clean UAC elevation for daily/sign-in schedules and silent elevated autostart.
- **History Analytics & Backup/Restore** — daily completion streak, 7-day pass rate, average run duration, structured JSON run log viewer, and secret-free `.json` backup export/import.
- **Silent Bot & Self-Update Checks** — checks GitHub Releases for Halcyon and all 6 bots with auto-translated Chinese patch notes.

---

## Quick Start

1. Download **`Halcyon_0.1.5.1_x64-setup.exe`** (recommended) or **`Halcyon_0.1.5.1_x64_en-US.msi`** from the [Releases](https://github.com/zequen/Halcyon/releases) page.
2. Run the installer and launch **Halcyon**.
3. Complete the **Onboarding Wizard** to select your games, install any missing prerequisites or bots in 1 click, and configure your daily schedule.
4. *(Optional)* Open **Settings → Game accounts** to link HoYoLAB, SKPort, Yostar Passport, or BlaBlaLink for live stamina, endgame resets, check-ins, and code redemption.

> **Tip:** Enable **Settings → Behavior → Start Halcyon with Windows (elevated)** so bots that require administrator input privileges and Windows Task Scheduler updates run cleanly without UAC prompts.

---

## Remote Access

Halcyon embeds a loopback-only HTTP + SSE bridge on `127.0.0.1:1422`. To access Halcyon from your phone or tablet:

1. Install [Tailscale](https://tailscale.com) on your PC and mobile device.
2. Open **Settings → Remote access** in Halcyon and toggle **Tailscale HTTPS Serve** on (or run `tailscale serve --bg http://127.0.0.1:1422`).
3. Open your private `https://<machine>.<tailnet>.ts.net` URL on your phone — optionally add it to your Home Screen as a PWA.

---

## Security & Privacy

- **100% Local Storage** — all credentials, cookies, tokens, webhook URLs, routines, and caches are stored strictly on your machine under `%APPDATA%\Halcyon\`. Halcyon has no telemetry, analytics, or third-party cloud backend.
- **Safe Backups** — **Export backup** only exports routines, custom paths, widget layouts, and UI preferences; cookies, tokens, and Discord webhook URLs are never included.
- **Arknights Session Safety** — Halcyon checks whether `Arknights.exe` is running locally before contacting Yostar servers and projects Sanity locally while you play so it never kicks an active game session.
- **Loopback-Only Bridge** — the built-in web bridge binds strictly to `127.0.0.1:1422` and is never exposed directly to LAN or the public internet.

---

## Building from Source

### Prerequisites
- **Windows 10 / 11 (x64)**
- [Node.js](https://nodejs.org/) (v20+)
- [Rust toolchain](https://rustup.rs/) (`stable-x86_64-pc-windows-msvc`) + Visual Studio C++ Build Tools
- Microsoft Edge WebView2 Runtime (preinstalled on Windows 11)

### Commands

```powershell
# Install frontend dependencies
npm install

# Run in development mode (Vite HMR + Rust live rebuild)
npm run tauri dev

# Verify frontend TypeScript + Vite production bundle
npm run build

# Run Rust unit tests
cargo test --manifest-path src-tauri/Cargo.toml

# Build standalone Windows release executable & NSIS/MSI installers
npm run tauri build
```

Release artifacts are written to:
- `src-tauri/target/release/halcyon.exe`
- `src-tauri/target/release/bundle/nsis/Halcyon_<version>_x64-setup.exe`
- `src-tauri/target/release/bundle/msi/Halcyon_<version>_x64_en-US.msi`

---

## License & Legal

- **Halcyon** is released under the **[GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE)**.
- Third-party bot attributions, open-source library licenses, and game publisher trademark disclaimers are documented in **[THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)**.

<p align="center">
  <sub>Halcyon is an independent fan-made utility and is not affiliated with HoYoverse, Hypergryph / GRYPHLINE, Yostar, SHIFT UP, or Level Infinite.</sub>
</p>
