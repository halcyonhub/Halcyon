<div align="center">
  <img src="./public/halcyon.svg" alt="Halcyon Logo" width="84" height="84" />
  <h1>Halcyon</h1>
  <p><strong>Wake up to finished dailies.</strong></p>
  <p>
    A lightweight, native Windows hub for automated gacha dailies, visual routines,
    unified game profiles, pre-launch settings, banner pity, and private phone control.
  </p>

  <p>
    <a href="https://github.com/zequen/Halcyon/releases/latest">
      <img src="https://img.shields.io/badge/release-v0.2.1-d6b46a?style=flat-square&labelColor=1e1c22" alt="Release v0.2.1" />
    </a>
    <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-7E97B8?style=flat-square&labelColor=1e1c22" alt="Windows 10/11" />
    <a href="./docs/PERFORMANCE.md">
      <img src="https://img.shields.io/badge/installer-11.1%20MB%20native-a696d6?style=flat-square&labelColor=1e1c22" alt="11.1 MB native installer" />
    </a>
    <a href="https://zequen.github.io/Halcyon/">
      <img src="https://img.shields.io/badge/website-live%20preview-8fb5b0?style=flat-square&labelColor=1e1c22" alt="Halcyon Website" />
    </a>
    <a href="./LICENSE">
      <img src="https://img.shields.io/badge/license-AGPL--3.0-82be90?style=flat-square&labelColor=1e1c22" alt="AGPL-3.0 License" />
    </a>
  </p>

  <p>
    <a href="#at-a-glance">Overview</a> ·
    <a href="#supported-games">Supported Games</a> ·
    <a href="#features">Features</a> ·
    <a href="#native-footprint">Footprint</a> ·
    <a href="#quick-start">Quick Start</a> ·
    <a href="#remote-access">Remote Access</a> ·
    <a href="#security--privacy">Security</a> ·
    <a href="#building-from-source">Development</a>
  </p>

  <br />

  <a href="https://zequen.github.io/Halcyon/">
    <img src="./.github/assets/hero-showcase.png" alt="Halcyon — Overview Dashboard, Visual Routine Builder, and Unified Game Profiles" width="880" />
  </a>
  <p>
    <sub>
      Built with <strong>Tauri v2</strong>, <strong>Rust</strong>, and <strong>React 19</strong> ·
      <a href="https://github.com/zequen/Halcyon/releases/latest/download/Halcyon_0.2.1_x64-setup.exe">Download Setup (.exe)</a> ·
      <a href="https://zequen.github.io/Halcyon/">Explore interactive preview</a>
    </sub>
  </p>
</div>

---

## At a Glance

**Halcyon** unifies your community automation bots, live account telemetry, character build dossiers, pre-launch game settings, and Windows scheduling into one calm desktop app — with zero bundled Chromium and no cloud backend.

| Automate | Inspect | Tune & Launch | Monitor Anywhere |
| :--- | :--- | :--- | :--- |
| Chain **6 community bots** sequentially on a visual node canvas with live stamina conditions, per-routine overrides, and safe PC sleep. | View **7 unified game profiles**, Crit Value (CV) build scoring, monthly pull ledgers, **9 endgame timers**, and local 5★ pity. | Adjust display, FPS caps, DLSS/HDR, audio, and languages before launching, with automatic **playtime tracking** across all 7 games. | Control runs and peek your PC screen from your phone over private **Tailscale HTTPS**, or wake up to rich **Discord webhook** summaries. |

---

## Supported Games

Halcyon supports **7 games across 5 publishers** — 6 wired for daily bot automation and all 7 integrated with unified profiles, pre-launch settings, and automatic local playtime tracking.

| Game | Bot Engine | Telemetry & Profile | Endgame & Resets | Check-ins / Codes | Pity Counter |
| :--- | :--- | :--- | :--- | :--- | :--- |
| <img src="./docs/assets/icon-genshin.jpg" width="22" height="22" alt="" align="absmiddle" /> **Genshin Impact** | BetterGI | HoYoLAB *(+ Enka)* | Abyss · Theater · Stygian | Auto / 1-Click + Codes | Local WebCache |
| <img src="./docs/assets/icon-hsr.jpg" width="22" height="22" alt="" align="absmiddle" /> **Honkai: Star Rail** | March7thAssistant | HoYoLAB *(+ Enka)* | MoC · Pure Fiction · AS | Auto / 1-Click + Codes | Local WebCache |
| <img src="./docs/assets/icon-zzz.jpg" width="22" height="22" alt="" align="absmiddle" /> **Zenless Zone Zero** | OneDragon | HoYoLAB *(+ Enka)* | Shiyu · Deadly Assault | Auto / 1-Click + Codes | Local WebCache |
| <img src="./docs/assets/icon-endfield.jpg" width="22" height="22" alt="" align="absmiddle" /> **Arknights: Endfield** | MaaEnd | SKPort | Daily & Protocol Pass | Auto / 1-Click | — |
| <img src="./docs/assets/icon-arknights.jpg" width="22" height="22" alt="" align="absmiddle" /> **Arknights** | MAA | Yostar Passport | Weekly Annihilation | — | — |
| <img src="./docs/assets/icon-nikke.jpg" width="22" height="22" alt="" align="absmiddle" /> **Goddess of Victory: NIKKE** | NIKKEAutoScript | BlaBlaLink | Outpost · Campaign · Towers | — | — |
| <img src="./docs/assets/icon-morimens.jpg" width="22" height="22" alt="" align="absmiddle" /> **Morimens** | *Launcher & Profile* | Eremora *(UID)* | D-Zone · Phantasmal Dive | — | — |

> [!NOTE]
> **Coming soon:** <img src="./docs/assets/icon-wuwa.jpg" width="16" height="16" alt="" align="absmiddle" /> **Wuthering Waves** *(ok-wuthering-waves)* and <img src="./docs/assets/icon-fgo.jpg" width="16" height="16" alt="" align="absmiddle" /> **Fate/Grand Order** *(MaaFgo)* are scaffolded in-app for upcoming releases.

---

## Features

### Visual Routine Builder
Build multi-game daily and weekly schedules on an interactive node canvas without touching PowerShell or YAML:

<p align="center">
  <img src="./.github/assets/feature-routines.png" alt="Halcyon Visual Routine Builder chaining 6 games with per-node overrides and end actions" width="860" />
  <br />
  <sub><em>Chain 6 automation bots sequentially with per-node config overrides, live stamina branches, dry-run path testing, and automatic shutdown/close actions.</em></sub>
</p>

- **4 Node Types** — wire **Trigger** (`Manual`, `Schedule` by time & weekdays, or `At Windows sign-in`), **Condition** (local weekday, bot detected/ready, or live **Stamina / Sanity** across Genshin, Star Rail, ZZZ, Endfield, and Arknights), **Game**, and **End Action** (`Close all`, `Leave last open`, `Lock PC`, `Sleep PC`, or `Shut down PC` with a 30-second cancelable countdown that skips automatically on failure).
- **Per-Node Config Overrides** — temporarily override a game's domain, stage, or weekly tasks (e.g. Divergent Universe on Sundays) with crash-safe config snapshots and automatic recovery on startup if a run is interrupted.
- **Auto-Layout & Dry-Run** — organize graphs with one click, sync per-routine Windows Task Scheduler jobs (`HalcyonRoutine_<id>`), and simulate which branch would run right now without launching any game.
- **Searchable Stage Pickers** — configure BetterGI domains, all 6 March7thAssistant instance types, all 76 OneDragon ZZZ stages across 5 categories, MaaEnd presets, MAA stages, and NKAS routines directly from Halcyon.

### Unified Game Profiles & Build Inspector
Replace hopping between HoYoLAB, SKPort, BlaBlaLink, Enka, and Eremora with cohesive, native in-app dossiers across all 7 games:

<p align="center">
  <img src="./.github/assets/feature-profiles.png" alt="Halcyon Unified Game Profile Dossier with endgame cycles, monthly pull ledger, and character showcase" width="860" />
  <br />
  <sub><em>Unified profile dossiers combine HoYoLAB + Enka.Network stats, live endgame reset progress, monthly pull income breakdowns, and character showcases.</em></sub>
</p>

- **Automatic Crit Value (CV) Scoring** — inspects artifacts, relics, planar ornaments, and drive discs with per-piece and total substat CV tiers across Genshin, Star Rail, and ZZZ.
- **Monthly Pull Ledgers & Clear Logs** — review monthly currency income breakdowns alongside current and previous endgame clear histories.

<details>
<summary><strong>What's included in each game's Profile Dossier</strong></summary>

- **Genshin Impact, Star Rail & ZZZ (HoYoLAB + Enka):** Showcase & searchable roster, weapon/light cone/W-Engine & gear drawers with CV tiers, monthly pull income ledger, current + previous endgame stage logs, Genshin exploration/TCG/Serenitea Pot, HSR Simulated/Divergent Universe summary, and ZZZ Hollow Zero & Bangboo roster.
- **Arknights (Yostar Passport):** Doctor card, support units, filterable operator roster (E2, M3, modules, skins), live countdown timers for **Public Recruitment** (with Top/Senior Op highlights), **RIIC Base** morale & drones, and **Training Room** mastery, plus Depot, Medals, Integrated Strategies, SSS, Reclamation Algorithm, and Contingency Contract records.
- **Arknights: Endfield (SKPort):** Endministrator card, field squad & operator inspector (skills, weapons, Protocol gear), expandable Talos-II domains/zones/settlements, and Dijiang spaceship rooms with assigned crew.
- **Goddess of Victory: NIKKE (BlaBlaLink):** Commander file, Pinned & Top-5 Squad CP, searchable roster with on-demand Overload gear / cube / Favorite Item inspection, Tribe & Manufacturer Towers, Recycling Room, Sim Room Overclock, and currencies.
- **Morimens (Eremora UID):** Keeper profile, Awakener showcase & teams with Enlightenment pips, talents, and card slots, story progression, and D-Zone / Phantasmal Dive challenge cycle history.

</details>

### Live Telemetry, Endgame, Pity & Rewards

<p align="center">
  <img src="./.github/assets/feature-overview.png" alt="Halcyon customizable 6-column Overview dashboard with all 7 games, Quick routines, and Server resets" width="860" />
  <br />
  <sub><em>Drag-and-resize 6-column Overview grid featuring dithered Braille game cards, live stamina & check-in pills, quick routines, and server reset countdowns.</em></sub>
</p>

- **Customizable 6-Column Overview Grid** — drag and resize from **19 widgets** (all 7 game cards with dithered Braille art, Stamina/Resin/Sanity, Endgame & Resets, Daily Web Check-ins, Redeem Codes, Banner Pity, Quick Routines, Server Reset Odometers, Today's Completion, Bot Health, Latest Captures, Recent Runs, and Farming Checklist).
- **9 Live Endgame Trackers** — tracks clear progress and exact reset countdowns for *Spiral Abyss*, *Imaginarium Theater*, *Stygian Onslaught*, *Memory of Chaos*, *Pure Fiction*, *Apocalyptic Shadow*, *Shiyu Defense*, *Deadly Assault*, and *Arknights Weekly Annihilation*.
- **Auto & 1-Click Web Check-ins** — claim HoYoLAB and SKPort daily attendance automatically once per day or with one click.
- **1-Click Redeem Codes** — fetches active promo and livestream codes for Genshin, Star Rail, and ZZZ with rate-limited **Redeem all** plus a custom code input.
- **Local 5★ / S-Rank Pity Counter** — safely reads a temp copy of each HoYo game's local Chromium `webCaches` to compute 5★/4★ pity, 50/50 vs. Guaranteed status, average pity, and pull history cached locally for desktop and mobile.

### Pre-Launch Game Settings & Playtime Tracking

<p align="center">
  <img src="./.github/assets/feature-settings.png" alt="Halcyon Pre-Launch Game Settings reading and writing native Windows Registry graphics controls" width="860" />
  <br />
  <sub><em>Configure display mode, resolution, FPS caps, HDR, and per-engine graphics via native Windows Registry FFI before launching — with inline playtime tracking.</em></sub>
</p>

- **Native Windows Registry FFI & Config Sync** — edit display mode, resolution, FPS caps, audio mix, text/voice languages, custom CLI arguments, and per-engine graphics *before* opening a game via native Windows Registry FFI (and `z1_use.cfg` for Morimens), with JSON preset export/import and zero external process spawns:
  - *Genshin:* HDR, Gamma, Render Scale, Global Illumination, Volumetric Fog, 15 text / 4 audio languages
  - *Star Rail:* 120 FPS, NVIDIA DLSS, 11 graphics quality controls
  - *ZZZ:* Unlimited FPS & full graphics controls
  - *Endfield:* 120 FPS, Frame Generation, quality presets, controller motion aiming & adaptive triggers
  - *Arknights:* 120 FPS, Performance Rate, AA & Bloom
  - *Morimens:* Graphic quality (`z1_use.cfg`) & 15 text languages · *NIKKE:* Display & custom CLI args
- **Automatic Local Playtime Tracking** — tracks active session clock, today's time, 7-day history, total hours, and session count across all 7 games with 1-click **Play** and **Stop**.

### Discord Integrations, Setup & Reliability

<p align="center">
  <img src="./.github/assets/feature-discord.png" alt="Halcyon Discord Webhook Settings with Braille-masked SecretField and 1:1 Live Discord embed preview" width="760" />
  <br />
  <sub><em>1:1 Live Discord webhook preview across all 5 embed templates, Braille-masked secret fields, circular Halcyon avatar sync, and quiet-hours controls.</em></sub>
</p>

- **Discord Rich Presence** — local Discord IPC presence for all 7 games with optional per-game Discord Application IDs.
- **Redesigned Discord Webhooks** — 5 structured embeds (*Daily run*, *Routine timeline*, *Failure*, *Stamina watch/digest*, and *Reset radar*) with attached completion screenshots, circular Halcyon avatar sync, and a live 1:1 Settings preview.

<details>
<summary><strong>Anti-annoyance webhook controls, guided setup & maintenance tools</strong></summary>

- **Webhook Controls:** Configurable stamina repeat cooldown (`0` / `6` / `12` / `24h`), multi-game Stamina Digest batching, local quiet hours, `@silent` (`SUPPRESS_NOTIFICATIONS`), compact embed mode, per-game alert mutes, and optional failure user/role mentions.
- **Zero-Scroll Onboarding & Fresh-PC Setup:** Auto-detects installed games and bots across drives (`C:`–`F:`) and installs missing Windows prerequisites (`PowerShell 7`, `7-Zip`, `Git`, `Python 3`) and community bots in 1 click.
- **Elevated Windows Scheduling:** Clean UAC elevation for daily/sign-in schedules (`HalcyonGachaDailies`) and silent elevated autostart.
- **Silent Update Checks:** Monitors GitHub Releases for Halcyon and all 6 community bots with auto-translated English patch notes.
- **History Analytics & Secret-Free Backups:** Daily streak, 7-day pass rate, average run duration, structured JSON run log viewer, completion capture gallery with keyboard-navigable Lightbox, and `.json` backup export/import.

</details>

---

## Native Footprint

Built natively in Rust (`lto = true`, `strip = true`, `opt-level = 3`) using Windows' built-in Edge WebView2 instead of bundling Chromium:

| Metric | Halcyon (`v0.2.1`) | Typical Electron Hubs |
| :--- | :--- | :--- |
| **Installer / Binary** | **11.1 MB** NSIS `.exe` · **12.3 MB** MSI · **16.8 MB** `halcyon.exe` | ~180 – 350 MB installed |
| **Tray / Idle Memory** | **~33 MB** working set (~4.3 MB private) · **0 MB** when closed | ~150 – 350+ MB in tray |
| **Idle Background CPU** | **~0%** idle CPU · **0** background Windows services · **1 bot at a time** | Persistent Chromium/Node tray |

> Measurements cover Halcyon's own desktop hub footprint (excluding your games and whichever optional community bots you install). See **[docs/PERFORMANCE.md](./docs/PERFORMANCE.md)** for the full breakdown and methodology.

---

## Quick Start

1. Download **[`Halcyon_0.2.1_x64-setup.exe`](https://github.com/zequen/Halcyon/releases/latest/download/Halcyon_0.2.1_x64-setup.exe)** *(recommended, 11.1 MB)* or **[`Halcyon_0.2.1_x64_en-US.msi`](https://github.com/zequen/Halcyon/releases/latest/download/Halcyon_0.2.1_x64_en-US.msi)** *(12.3 MB)* from [GitHub Releases](https://github.com/zequen/Halcyon/releases/latest).
2. Run the installer and launch **Halcyon**.
3. Follow the **Onboarding Wizard** to pick your games, auto-detect existing installs or download missing bots in 1 click, and choose your daily schedule.
4. *(Optional)* Open **Settings → Game accounts** to link HoYoLAB, SKPort, Yostar Passport, BlaBlaLink, or your Morimens Eremora UID for live stamina, profiles, endgame timers, check-ins, and redeem codes.

> [!TIP]
> Enable **Settings → Behavior → Start Halcyon with Windows (elevated)** so bots requiring administrator input privileges and Windows Task Scheduler updates run cleanly without UAC prompts.

---

## Remote Access

Halcyon embeds a loopback-only HTTP + SSE bridge on `127.0.0.1:1422` serving the full UI, live run console, routine triggers, and **On-Demand Peek PC Screen** (monitor snapshot inside the Lightbox).

1. Install [Tailscale](https://tailscale.com) on your PC and phone/tablet.
2. In Halcyon, open **Settings → Remote access** and toggle **Tailscale HTTPS Serve** on *(or run `tailscale serve --bg http://127.0.0.1:1422`)*.
3. Open your private `https://<machine>.<tailnet>.ts.net` URL on your phone — optionally add it to your Home Screen as a PWA with cross-device layout and preference sync.

<details>
<summary><strong>Headless bridge CLI mode (optional)</strong></summary>

You can also run Halcyon's loopback bridge without opening the desktop window:

```powershell
.\halcyon.exe --headless-bridge
```

This binds `127.0.0.1:1422` using the exact same Rust core services and event stream as the desktop shell.

</details>

---

## Security & Privacy

- **100% Local Storage** — all cookies, tokens, webhook URLs, routines, playtime logs, and caches live strictly on your machine under `%APPDATA%\Halcyon\`. Halcyon has zero telemetry, analytics, or cloud servers.
- **No Game File Modification** — Halcyon never patches binaries, injects DLLs, or touches anti-cheat drivers; it launches independent community CV bots and reads official companion endpoints.
- **Safe Backups & Masked Secrets** — **Export backup** only exports routines, custom paths, widget layouts, and UI preferences (never cookies, tokens, or webhook URLs), and sensitive inputs are veiled in-app with a Braille cipher field.
- **Arknights Session Safety** — before contacting Yostar servers, Halcyon checks if `Arknights.exe` is running locally and projects Sanity / serves cached profiles while you play so it never kicks an active session.
- **Loopback-Only Bridge** — the web bridge binds exclusively to `127.0.0.1:1422` and is never exposed to your LAN or the public internet.

> See **[SECURITY.md](./SECURITY.md)** for supported versions and private vulnerability reporting.

---

## Building from Source

### Prerequisites
- **Windows 10 / 11 (x64)**
- [Node.js](https://nodejs.org/) (v20.19+ or v22+)
- [Rust toolchain](https://rustup.rs/) (`stable-x86_64-pc-windows-msvc`) + Visual Studio C++ Build Tools
- Microsoft Edge WebView2 Runtime *(preinstalled on Windows 11)*

### Commands

```powershell
# Install frontend dependencies
npm install

# Run in development mode (Vite HMR + Rust live rebuild)
npm run tauri dev

# Verify TypeScript + Vite production bundle
npm run build

# Run Rust unit tests
cargo test --manifest-path src-tauri/Cargo.toml

# Build standalone Windows release binary & NSIS/MSI installers
npm run tauri build
```

<details>
<summary><strong>Release artifact output paths</strong></summary>

- `src-tauri/target/release/halcyon.exe`
- `src-tauri/target/release/bundle/nsis/Halcyon_<version>_x64-setup.exe`
- `src-tauri/target/release/bundle/msi/Halcyon_<version>_x64_en-US.msi`

</details>

> Interested in contributing? See **[CONTRIBUTING.md](./CONTRIBUTING.md)** for project layout, PowerShell tips, and Cozy Dark guidelines.

---

## License & Acknowledgments

- **Halcyon** is free and open-source software licensed under the **[GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE)**.
- Community automation engine attributions, open-source library licenses, and full trademark disclaimers are listed in **[THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)**.

<p align="center">
  <sub>
    Halcyon is an independent, fan-made utility and is not affiliated with HoYoverse / COGNOSPHERE,
    Hypergryph / GRYPHLINE, Yostar, SHIFT UP / Level Infinite, or B.I.A.V. Studio.
  </sub>
</p>
