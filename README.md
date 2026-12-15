<div align="center">
  <a href="https://halcyonhub.github.io/">
    <img src="./.github/assets/hero-showcase.png" alt="Halcyon: native Windows hub for gacha dailies, visual routines, unified profiles, and live telemetry" width="900" />
  </a>

  <p>
    <a href="https://github.com/halcyonhub/Halcyon/releases/latest">
      <img src="https://img.shields.io/badge/release-v0.7.2-d7d0c5?style=flat-square&labelColor=1e1c22" alt="Release v0.7.2" />
    </a>
    <img src="https://img.shields.io/badge/Windows%2010%2F11-x64-7E97B8?style=flat-square&labelColor=1e1c22" alt="Windows 10/11 x64" />
    <a href="./docs/PERFORMANCE.md">
      <img src="https://img.shields.io/badge/installer-17.3%20MB-a696d6?style=flat-square&labelColor=1e1c22" alt="17.3 MB native installer" />
    </a>
    <a href="./LICENSE">
      <img src="https://img.shields.io/badge/license-AGPL--3.0-82be90?style=flat-square&labelColor=1e1c22" alt="AGPL-3.0 License" />
    </a>
  </p>

  <p>
    <strong>Wake up to finished gacha dailies.</strong><br />
    A native Windows hub built with Tauri v2, Rust, and React 19 that brings scheduled community bots, visual routines, unified 10-game launch &amp; profiles, pre-launch graphics settings, playtime tracking, and Discord alerts into one 17.3 MB app.
  </p>
</div>

---

## Quick start

<p align="center">
  <a href="https://github.com/halcyonhub/Halcyon/releases/latest/download/Halcyon_0.7.2_x64-setup.exe">
    <img src="./.github/assets/btn-download-exe.svg" alt="Download Setup (.exe) v0.7.2 for Windows x64 (17.3 MB)" />
  </a>
  &nbsp;
  <a href="https://github.com/halcyonhub/Halcyon/releases/latest/download/Halcyon_0.7.2_x64_en-US.msi">
    <img src="./.github/assets/btn-download-msi.svg" alt="MSI Installer (.msi) v0.7.2 for Windows x64 (8.7 MB)" />
  </a>
  &nbsp;
  <a href="https://halcyonhub.github.io/">
    <img src="./.github/assets/btn-website.svg" alt="Live Preview at halcyonhub.github.io" />
  </a>
</p>

1. Click **Download Setup (.exe)** above *(recommended for Windows 10/11)*, or view [all releases](https://github.com/halcyonhub/Halcyon/releases).
2. Run the installer and open **Halcyon**.
3. Follow the **Onboarding Wizard** to choose your games, auto-detect installed paths or download missing bots in one click, and pick a daily schedule.
4. *(Optional)* Open **Settings → Game accounts** to connect HoYoLAB, SKPort, and BlaBlaLink via 1-click WebView2 sign-in—plus Yostar Passport, Kuro Pass, Morimens Eremora UID, or your Fate/Grand Order Rayshift Friend Code—for live stamina, profiles, endgame timers, web check-ins, and redeem codes.

> [!TIP]
> Halcyon runs as Administrator so bots can send inputs to games and manage Windows schedules cleanly. Turn on **Settings → Behavior → Start Halcyon with Windows** to launch it automatically at sign-in via Task Scheduler with no UAC prompt.

---

## Supported games

Seven games are wired for daily bot automation (including **Fate/Grand Order** in Alpha with `MaaFgo`); all ten include launch controls and automatic local playtime tracking, with unified profiles across nine titles and official news &amp; event countdowns for **Silver Palace** (zero bot automation for Morimens, Wuthering Waves, and Silver Palace).

| Game | Bot engine | Telemetry &amp; profile | Endgame timers | Check-ins / codes | Pity counter |
| :--- | :--- | :--- | :--- | :--- | :--- |
| <img src="./docs/assets/icon-genshin.jpg" width="20" height="20" alt="" align="absmiddle" /> **Genshin Impact** | BetterGI | HoYoLAB + Enka | Abyss, Theater, Stygian | Auto / 1-click + codes | Local WebCache |
| <img src="./docs/assets/icon-hsr.jpg" width="20" height="20" alt="" align="absmiddle" /> **Honkai: Star Rail** | March7thAssistant | HoYoLAB + Enka | MoC, Pure Fiction, AS | Auto / 1-click + codes | Local WebCache |
| <img src="./docs/assets/icon-zzz.jpg" width="20" height="20" alt="" align="absmiddle" /> **Zenless Zone Zero** | OneDragon | HoYoLAB + Enka | Shiyu, Deadly Assault | Auto / 1-click + codes | Local WebCache |
| <img src="./docs/assets/icon-endfield.jpg" width="20" height="20" alt="" align="absmiddle" /> **Arknights: Endfield** | MaaEnd | SKPort | Daily &amp; Protocol Pass | Auto / 1-click | - |
| <img src="./docs/assets/icon-arknights.jpg" width="20" height="20" alt="" align="absmiddle" /> **Arknights** | MAA | Yostar Passport | Weekly Annihilation | - | - |
| <img src="./docs/assets/icon-nikke.jpg" width="20" height="20" alt="" align="absmiddle" /> **Goddess of Victory: NIKKE** | NIKKEAutoScript | BlaBlaLink | Outpost, Campaign, Towers | - | - |
| <img src="./docs/assets/icon-morimens.jpg" width="20" height="20" alt="" align="absmiddle" /> **Morimens** | *Launcher &amp; profile* | Eremora (UID) | D-Zone, Phantasmal Dive | - | - |
| <img src="./docs/assets/icon-wuwa.jpg" width="20" height="20" alt="" align="absmiddle" /> **Wuthering Waves** | *Launcher &amp; profile* | Kuro Pass + Wuthery | Waveplates, Activity, BP | - | Local `Client.log` |
| **Silver Palace** | *Official launcher* | Public news &amp; events API | Featured event countdowns | - | - |
| <img src="./docs/assets/icon-fgo.jpg" width="20" height="20" alt="" align="absmiddle" /> **Fate/Grand Order** *(Alpha)* | MaaFgo *(Alpha)* | Rayshift + Atlas Academy | Live NA/JP Events | - | - |

---

## Features

### Visual routine builder
Chain multi-game daily and weekly schedules on an interactive node canvas without editing PowerShell or YAML:

<p align="center">
  <img src="./.github/assets/feature-routines.png" alt="Halcyon Visual Routine Builder chaining 6 games with per-node overrides and end actions" width="860" />
</p>

- **4 node types:** Wire **Trigger** (Manual, Schedule by time/weekdays, or At Windows sign-in), **Condition** (weekday, bot ready, or live Stamina/Sanity across Genshin, Star Rail, ZZZ, Endfield, and Arknights), **Game**, and **End Action** (Close all, Leave last open, Lock, Sleep, or Shut down with a 30s cancelable countdown that skips on failure).
- **Per-node config overrides:** Temporarily swap a game's domain, stage, or weekly tasks (such as Divergent Universe on Sundays) with crash-safe config snapshots and automatic recovery on startup.
- **Auto-layout, dry-run & stage pickers:** Organize graphs in one click, sync per-routine Windows Task Scheduler jobs (`HalcyonRoutine_<id>`), simulate which branch runs right now, and pick stages directly for BetterGI, March7thAssistant, all 76 OneDragon ZZZ stages, MaaEnd, MAA, NKAS, and MaaFgo (complete with an in-app **Battle Plan / Skill Maker** for 3-turn FGO farming scripts).

### Flagship game profiles & full-bleed build studios
View cohesive in-app dossiers across all nine games without hopping between HoYoLAB, SKPort, BlaBlaLink, Kuro Pass, Rayshift, Atlas Academy, Enka, and Eremora:

<p align="center">
  <img src="./.github/assets/feature-profiles.png" alt="Halcyon Flagship Game Profile Dossier with endgame cycles, Canvas LED monthly pull ledger, and full-bleed character build studio" width="860" />
</p>

- **Full-bleed build studios & Crit Value (CV) scoring:** Inspect character builds on full-bleed art canvases with per-piece and total substat CV tiers on artifacts, relics, planar ornaments, and drive discs across Genshin, Star Rail, and ZZZ (including all Void Hunter special attributes & Wind), plus standing art, Saint Graph, and HD Artbook views across the rest of the 9-game roster.
- **Canvas-backed LED Monthly Income Ledger & clear logs:** Multi-segment dot-matrix LED currency breakdown with whole-column `MATRIX_PITCH` snapping, truthful 90-pull pity trough fill, and a shared 60fps canvas ticker (auto-paused when hidden, with a reduced-motion static fallback) alongside current and previous endgame clear drawers with lockstep scroll glide.
- **Game Detail Overview live Hero telemetry:** Each game's hero header pairs an isolated 1-second `Daily reset` countdown with hairline playtime and status telemetry that ticks in place with zero re-renders of surrounding panels or heavy rosters.

<details>
<summary><strong>What's included in each game's flagship profile studio</strong></summary>

- **Genshin Impact, Star Rail & ZZZ (HoYoLAB + Enka):** Full-bleed build studios and searchable rosters (`100+` Genshin characters), weapon/light cone/W-Engine and gear drawers with CV tiers, all ZZZ Void Hunter special attributes & Wind, Canvas LED monthly income ledger, current and previous endgame clear logs, Genshin exploration/TCG/Serenitea Pot, HSR Simulated/Divergent Universe summary, and ZZZ Hollow Zero and Bangboo roster.
- **Arknights (Yostar Passport):** Doctor card, support units, filterable `386+` operator roster (E2, M3, modules, skins) with an **HD Artbook Lightbox**, live isolated countdowns for Public Recruitment (with Top/Senior Op highlights), RIIC Base morale and drones, and Training Room mastery, plus Depot, Medals, Integrated Strategies, SSS, Reclamation Algorithm, and Contingency Contract records.
- **Arknights: Endfield (SKPort):** Endministrator card, field squad and full-bleed operator build studio (skills, weapons, Protocol gear), expandable Talos-II domains/zones/settlements, and Dijiang spaceship rooms with assigned crew.
- **Goddess of Victory: NIKKE (BlaBlaLink):** Commander file, Pinned and Top-5 Squad CP, searchable `160+` NIKKE roster with **full-height standing art**, a **2×2 Overload Gear matrix**, cube, and Favorite Item inspection, Tribe and Manufacturer Towers, Recycling Room, Sim Room Overclock, and currencies.
- **Morimens (Eremora UID):** Keeper profile, full-bleed Awakener showcase and teams with Enlightenment pips, talents, and card slots, story progression, and D-Zone / Phantasmal Dive challenge cycle history.
- **Wuthering Waves (Kuro Pass + `Client.log`):** Rover card, live Waveplates & Crystal Solvent overflow timers, Daily Activity and Pioneer Podcast progress, plus local `Client.log` Convene history with 5★/4★ pity, 50/50 tracking, **Convene Forecast**, and **Luck Percentile**.
- **Fate/Grand Order — Alpha (Rayshift + Atlas Academy):** **9-slot Support Lineup & Saint Graph Studio** (Servants, Skills, Append Skills, Noble Phantasms, Craft Essences, and Command Codes), searchable `475+` Servant Index with full Atlas Academy dossiers, live NA/JP event schedules, and a visual **MaaFgo Battle Plan / Skill Maker**.

</details>

### Overview dashboard, telemetry & rewards

<p align="center">
  <img src="./.github/assets/feature-overview.png" alt="Halcyon customizable 6-column Overview dashboard with game cards, Quick routines, and Server resets" width="860" />
</p>

- **6-column overview grid:** Drag and resize from 30 widgets (or switch between 3 one-click presets: *Balanced Hub*, *Daily Command*, *Compact Focus*), including all 10 dithered Braille game cards, Action Queue, Launch Dock, Playtime Pulse, Daily Radar, Currency Ledger, Arknights RIIC, Automation Ops, Live Screen, Stamina/Resin/Sanity, Endgame & Resets, Daily Web Check-ins, Redeem Codes, Banner Pity, Quick Routines, Server Reset Odometers, Bot Health, Latest Captures, Recent Runs, and Quick Notes.
- **9 live endgame trackers:** Clear progress and exact reset countdowns for Spiral Abyss, Imaginarium Theater, Stygian Onslaught, Memory of Chaos, Pure Fiction, Apocalyptic Shadow, Shiyu Defense, Deadly Assault, and Arknights Weekly Annihilation.
- **Auto web check-ins & redeem codes:** Claims HoYoLAB and SKPort daily attendance once per day and redeems active Genshin, Star Rail, and ZZZ codes with rate-limited **Redeem all**.
- **Local 5★ / S-Rank pity & Convene analytics:** Safely reads a temp copy of each HoYo game's local Chromium `webCaches`—and Wuthering Waves' local `Client.log`—to compute 5★/4★ pity, 50/50 vs. Guaranteed status, average pity, pull history, and Wuthering Waves **Convene Forecast & Luck Percentile**.

### Pre-launch settings, playtime & Discord alerts

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="./.github/assets/feature-settings.png" alt="Halcyon Pre-Launch Game Settings reading and writing native Windows Registry graphics controls" />
      <br />
      <sub><strong>Pre-launch game settings &amp; playtime:</strong> edit display, FPS caps, HDR/DLSS, and graphics via native Windows Registry FFI before launching.</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="./.github/assets/feature-discord.png" alt="Halcyon Discord Webhook Settings with Braille-masked SecretField and 1:1 Live Discord embed preview" />
      <br />
      <sub><strong>Discord webhooks &amp; live preview:</strong> 5 structured embeds, completion captures, Braille-masked secrets, and quiet hours.</sub>
    </td>
  </tr>
</table>

- **Pre-launch Registry FFI & config sync:** Tune display mode, resolution, FPS caps, audio mix, languages, CLI flags, and per-engine graphics before opening a game (with JSON preset export/import):
  - *Genshin:* HDR, Gamma, Render Scale, Global Illumination, Volumetric Fog, 15 text / 4 audio languages
  - *Star Rail & ZZZ:* 120 FPS and NVIDIA DLSS (HSR), Unlimited FPS (ZZZ), and full graphics controls
  - *Endfield & Arknights:* 120 FPS, Frame Generation, quality presets, controller haptics (Endfield), Performance Rate, AA, and Bloom (Arknights)
  - *Morimens & NIKKE:* Graphic quality (`z1_use.cfg`) and 15 text languages (Morimens), display and custom CLI args (NIKKE)
- **Automatic local playtime tracking:** Tracks active session clock, today's time, 7-day history, total hours, and session count across all 10 games with 1-click **Play** and **Stop**.
- **Discord Rich Presence & webhooks:** Local Discord IPC presence across all 10 games plus 5 structured webhook embeds (Daily run, Routine timeline, Failure, Stamina watch/digest, Reset radar) with completion screenshots, circular avatar sync, and a 1:1 Settings preview.

<details>
<summary><strong>Webhook controls, guided setup & maintenance tools</strong></summary>

- **Anti-annoyance webhook controls:** Stamina repeat cooldown (`0` / `6` / `12` / `24h`), multi-game Stamina Digest batching, local quiet hours, `@silent` delivery, compact mode, per-game alert mutes, and optional failure mentions.
- **1-click WebView2 account sign-in:** Connect HoYoLAB, SKPort, and BlaBlaLink inside a built-in Edge WebView2 sign-in window with automatic cookie extraction—no DevTools copy-pasting required.
- **Fresh-PC onboarding:** Auto-detects games and bots across drives (`C:`–`F:`) and installs missing prerequisites (`PowerShell 7`, `7-Zip`, `Git`, `Python 3`) and community bots in one click with live download progress.
- **Elevated Windows scheduling:** Runs elevated for reliable bot input and silent Task Scheduler sync (`HalcyonGachaDailies`, routines, and UAC-free sign-in autostart).
- **Silent update checks:** Monitors GitHub Releases for Halcyon and all 7 community bots with auto-translated English patch notes.
- **History & secret-free backups:** Daily streak, 7-day pass rate, average run duration, structured JSON run logs, capture gallery with keyboard-navigable Lightbox, and `.json` backup export/import.

</details>

---

## Native footprint

Compiled natively with **Tauri v2 + Rust** (`lto = true`, `strip = true`, `opt-level = 3`) and **React 19 + Vite 8.3.8 (Rolldown)** using Windows' built-in Edge WebView2 instead of bundling Chromium:

| Metric | Halcyon (`v0.7.2`) | Typical Electron hubs |
| :--- | :--- | :--- |
| **Installer &amp; binary** | **17.3 MB** (`17.33 MiB`) standalone setup `.exe` (`halcyon.exe`), **8.7 MB** MSI (`8.68 MiB`) | 180–350 MB installed |
| **Background &amp; active memory** | **`10.7 MiB`** working set (`2.0 MiB` private) headless Rust mode · **`~78 MiB`** active desktop host · **`0 MB`** when closed | 150–350+ MB in tray |
| **Background load** | **`< 0.1%`** (`~0.02–0.06%`) idle CPU · **0** background services · **0** open ports when bridge is off · `< 5ms` Win32 COM Task Scheduler queries · **1** bot at a time | Persistent Chromium/Node tray |
| **Frontend bundle &amp; builds** | **`335.82 kB`** (`91.17 kB` gzip) eager entry (`-60.1%` vs. peak) · **`244.81 kB`** (`34.93 kB` gzip) CSS · `-30.4%` slimmer lazy 9-game studio chunks (`23.77–100.40 kB`) · **`1.98s`** clean `tsc && vite build` (`6,932` modules, `0` TS errors) | Monolithic bundled renderer |
| **Automated verification** | **382 passed, 0 failed** (`345` Rust unit/proptest/Stateright/IPC/ts-rs + `37` Vitest `fast-check`, `0` warnings) | — |

> Measurements cover Halcyon's own desktop hub footprint (excluding games and optional community bots). See **[docs/PERFORMANCE.md](./docs/PERFORMANCE.md)** for the full architecture study, code-splitting progression (`842.18 kB → 737.29 kB → 326.68 kB → 335.82 kB`), `-30.4%` 9-game studio unification, Win32 COM / canvas optimizations, and methodology.

---

## Remote access

Halcyon embeds a loopback-only HTTP + SSE bridge on `127.0.0.1:1422` serving the full UI, live run console, routine triggers, and on-demand screen snapshots inside the Lightbox.

1. Install [Tailscale](https://tailscale.com) on your PC and phone/tablet.
2. In Halcyon, open **Settings → Remote access** and turn on **Tailscale HTTPS Serve** *(or run `tailscale serve --bg http://127.0.0.1:1422`)*.
3. Open your private `https://<machine>.<tailnet>.ts.net` URL on your phone, or add it to your Home Screen as a PWA.

<details>
<summary><strong>Headless bridge CLI mode (optional)</strong></summary>

Run the loopback bridge without opening the desktop window:

```powershell
.\halcyon.exe --headless-bridge
```

This binds `127.0.0.1:1422` using the same Rust core services and event stream as the desktop app.

</details>

---

## Security & privacy

- **Local storage only:** Cookies, tokens, webhook URLs, routines, playtime logs, and caches stay under `%APPDATA%\Halcyon\`. No telemetry, analytics, or cloud servers.
- **No game binary modification & honest automation note:** Halcyon never patches executables, injects DLLs, reads game memory, or touches anti-cheat drivers. Optional automation caters mainly to routine dailies via open-source computer-vision bots rather than cheats or rapid-fire combat macros (which, along with memory/DLL mods and blocked x86 emulators, drive most real ban waves). Because automated input still violates most publishers' ToS—especially on kernel anti-cheat titles like ACE (NIKKE, Endfield)—bot runs are optional per game and launcher-only titles like Morimens, Wuthering Waves, and Silver Palace stay strictly free of bot automation.
- **Safe backups & masked secrets:** **Export backup** exports routines, custom paths, widget layouts, and UI preferences only (never cookies, tokens, or webhook URLs), and sensitive inputs are veiled in-app behind a Braille cipher field.
- **Arknights session safety:** Before contacting Yostar servers, Halcyon checks if `Arknights.exe` is running locally and projects Sanity / serves cached profiles while you play so it never kicks an active session.
- **Loopback-only bridge:** The web bridge binds strictly to `127.0.0.1:1422` and is never exposed to your LAN or the public internet.

See **[SECURITY.md](./SECURITY.md)** for supported versions and private vulnerability reporting.

---

## Building from source

### Prerequisites
- Windows 10 / 11 (x64)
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

Interested in contributing? See **[CONTRIBUTING.md](./CONTRIBUTING.md)** for project layout, PowerShell tips, and Cozy Dark guidelines.

---

## Credits & thanks

Halcyon would not be possible without these community projects. Please check them out and support their maintainers too.

### Inspiration & community services
- **[Collapse Launcher](https://github.com/CollapseLauncher/Collapse)** ([@neon-nyan](https://github.com/neon-nyan) & contributors): daily launcher I used for years before starting Halcyon, and a direct inspiration for how a community gacha hub should feel.
- **[Enka.Network](https://enka.network)** ([EnkaNetwork/API-docs](https://github.com/EnkaNetwork/API-docs)): powers HoYo showcase enrichment, namecards, and build data across Genshin Impact, Honkai: Star Rail, and Zenless Zone Zero.
- **[Eremora](https://eremora.com)**: powers Morimens UID profiles, Awakener showcases, and D-Zone / Phantasmal Dive challenge history.
- **[Atlas Academy](https://atlasacademy.io)** & **[Rayshift.io](https://rayshift.io)**: power Fate/Grand Order Support Lists, Servant/Craft Essence/Command Code dossiers, and live NA/JP event schedules.
- **[hoyo-codes.seria.moe](https://hoyo-codes.seria.moe)** ([@seriaati](https://github.com/seriaati)): keeps active Genshin, Star Rail, and ZZZ redeem codes up to date for 1-click claiming.

### Automation engines
Halcyon does not bundle or redistribute bot source code; installing or updating a bot downloads official releases directly from each upstream repository:
- **[BetterGI](https://github.com/babalae/better-genshin-impact)**: Genshin Impact automation (`GPL-3.0`)
- **[March7thAssistant](https://github.com/moesnow/March7thAssistant)**: Honkai: Star Rail automation (`GPL-3.0`)
- **[OneDragon](https://github.com/OneDragon-Anything/ZenlessZoneZero-OneDragon)**: Zenless Zone Zero automation (`GPL-3.0`)
- **[MaaEnd](https://github.com/MaaEnd/MaaEnd)**: Arknights: Endfield automation (`AGPL-3.0`)
- **[MAA](https://github.com/MaaAssistantArknights/MaaAssistantArknights)**: Arknights automation (`AGPL-3.0`)
- **[NIKKEAutoScript](https://github.com/megumiss/NIKKEAutoScript)**: Goddess of Victory: NIKKE automation (`GPL-3.0`)
- **[MaaFgo](https://github.com/xlxyvergil/MaaFgo)**: Fate/Grand Order automation — Alpha (`AGPL-3.0`)
- **[MaaFramework](https://github.com/MaaXYZ/MaaFramework)**: core computer-vision framework powering the MAA ecosystem (`LGPL-3.0`)

### Data catalogs & stack
- **Arknights data & art:** [Kengxxiao/ArknightsGameData_YoStar](https://github.com/Kengxxiao/ArknightsGameData_YoStar), [yuanyan3060/ArknightsGameResource](https://github.com/yuanyan3060/ArknightsGameResource), and [fexli/ArknightsResource](https://github.com/fexli/ArknightsResource)
- **NIKKE data & sprites:** [NKAS BlaBlaLink Data](https://nkas.pages.dev), [nikke-db-legacy](https://nikke-db-legacy.pages.dev), and [DotGG NIKKE](https://dotgg.gg/nikke/)
- **Wuthering Waves & FGO catalogs:** [Wuthery](https://files.wuthery.com) *(Wuthering Waves metadata)*, [Atlas Academy](https://atlasacademy.io), and [Rayshift.io](https://rayshift.io)
- **Core stack:** [Tauri](https://github.com/tauri-apps/tauri), [React](https://github.com/facebook/react), [Vite](https://github.com/vitejs/vite), [Tailwind CSS](https://github.com/tailwindlabs/tailwindcss), [React Flow](https://github.com/xyflow/xyflow), [Hugeicons](https://hugeicons.com), [Sonner](https://github.com/emilkowal/sonner), [cmdk](https://github.com/pacocoursey/cmdk), and [Tailscale](https://tailscale.com)

---

## License

Halcyon is free and open-source software licensed under the **[GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE)**. Full library notices and trademark disclaimers live in **[THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)**.

<p align="center">
  <sub>
    Halcyon is an independent, fan-made utility and is not affiliated with HoYoverse / COGNOSPHERE,
    Hypergryph / GRYPHLINE, Yostar, SHIFT UP / Level Infinite, B.I.A.V. Studio, Kuro Games,
    TYPE-MOON / Aniplex / Lasengle, Elementa Games, or Discord Inc.
  </sub>
</p>
