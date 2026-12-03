# Halcyon Performance & Architecture Study

This document explains the architectural measurements and comparisons summarized on the [Halcyon website](https://halcyonhub.github.io/).

---

## Architecture Summary

**Halcyon** is built natively with **Tauri v2**, **Rust** (`lto = true`, `strip = true`, `opt-level = 3`), **React 19 + TypeScript**, and **Vite 8.3.8 (Rolldown)** on top of Windows' built-in Microsoft Edge WebView2 runtime:

- **No bundled browser or shell-spawn overhead:** Unlike Electron or QtWebEngine/CEF launchers, Halcyon reuses the OS-provided WebView2 component and runs pooled native Rust HTTP (`ureq` with `rustls` + gzip) plus direct Win32 FFI instead of spawning `curl.exe` or PowerShell subprocesses.
- **Zero-allocation `game_tracker` polling:** Background process and playtime detection reuses pre-allocated Win32 snapshot buffers with zero per-tick heap allocations, keeping idle CPU near **~0%**.
- **Fast native UI, canvas & rendering pipelines:**
  - **`Uint32Array` `ImageData` rendering:** Ambient Braille, Matrix, and Orbital canvas effects write packed 32-bit pixels directly into typed `Uint32Array` framebuffers instead of per-channel byte loops, and automatically pause when off-screen or tab-hidden.
  - **Shared 60fps Canvas LED ticker:** Canvas-backed `DotMatrixBar` and `DotMatrixScannerBar` components (powering the multi-segment LED Monthly Income Ledger) use whole-column `MATRIX_PITCH` LED snapping, truthful 90-pull pity trough fill, and a single shared 60fps `requestAnimationFrame` ticker with automatic `document.visibilityState` pause and a `prefers-reduced-motion` static fallback.
  - **Isolated live-clock leaf subscribers:** Live countdowns and regen timers (`GameHeroResetReadout`, `LiveArknightsEta`, `LiveSessionClock`, `LiveFgoResetValue` / `LiveFgoEventCountdown`—eliminating a root 1s clock that previously re-rendered 48+ FGO cards—and `WaveplatesCard`'s isolated 15s regen timer eliminating root WuWa re-renders) tick strictly at their leaf nodes with zero parent re-renders.
  - **Precomputed `Map` indices, `useDeferredValue` & `React.memo`:** Precomputed lookup indices (`indexedCatalog` + `React.memo(ServantIndexPortraitCard)` for 475 FGO Servants, `operatorMasteryMap` for `386+` Arknights Operators, HoYo Trio CV/SPD/build-cue `Map`s, and `React.memo(PortraitFrame)`) keep filtering and sorting responsive, while removing `208+` per-card Genshin `backdrop-blur` layers eliminates GPU compositor thrash.
  - **1:1 geometry-matched skeletons & zero-jank transitions:** `ProfileSkeleton`, standalone `LazySectionFallback`, and route-aware `ViewLoadingFallback` (`game` / `routines` / `settings` / `history` / `updates`) preserve exact card geometry across lazy loads, while `ProfileTabPanel` uses a pre-paint `useLayoutEffect` height-hold with a `280ms` ease-out scroll reclaim and endgame clear drawers apply `overflow-anchor: none` for lockstep glide.
  - **60fps virtualized 10k-line logs:** Live automation and activity log viewers render only the visible viewport window, maintaining constant DOM node counts and smooth 60fps scrolling even across 10,000+ lines.
  - **`< 0.3s` native Task Scheduler saves:** Routine schedule updates register Windows Task Scheduler jobs (`HalcyonGachaDailies`) natively in under **0.3 seconds** without cold-starting PowerShell.
- **Native multi-game updater & zero external prerequisites:** Pure-Rust chunk engines (HoYoPlay **Sophon** parallel zstd/MD5/delta/Pre-Download, **Kuro Chunk CDN**, **Gryphline CDN**, and **Steam** integration) plus parallel multi-stream bot downloads using Windows' built-in `tar.exe` and same-volume atomic staging eliminate any need for 7-Zip, PowerShell 7, Git, or Python 3. Halcyon launches cleanly in standard non-admin mode by default with optional Admin Mode opt-in.
- **Light tray footprint & zero closed overhead:** In headless/tray mode (for live playtime tracking, Discord RPC, or Tailscale Serve), Halcyon's native Rust process uses **~33 MB working set (~4.3 MB private bytes)** and **~0% idle CPU**. If you close Halcyon completely, Windows Task Scheduler (`HalcyonGachaDailies`) still wakes your scheduled morning runs with **0 MB RAM / 0% CPU**.
- **Sequential bot execution:** Halcyon orchestrates whichever open-source community bots you choose to enable, launching **one bot at a time** and cleaning up processes cleanly before moving to the next game.
- **No cloud telemetry:** All tokens, cookies, schedules, and screenshots stay strictly on your PC (`%APPDATA%\Halcyon`), and the optional remote phone bridge binds strictly to loopback (`127.0.0.1:1422`) behind your private Tailscale tailnet.

---

## Frontend Bundle, Code-Splitting & Build Verification

Halcyon's frontend is bundled with **Vite 8.3.8 (Rolldown)** + **React 19** + **TypeScript**. Across the 9-game overhaul and multi-wave performance audit, the synchronous boot bundle was cut by **61.2%** (`-515.50 kB` raw / `-123.20 kB` gzip) so every single chunk stays under `330 kB` with `0` chunk-size warnings, while routes, optional widgets, and all 9 game profiles load on demand with hover/focus and idle prefetching:

### Eager Entry Bundle & Stylesheet Progression

| Stage / Artifact | Raw Size | Gzip Size | Notes |
| :--- | :---: | :---: | :--- |
| **Pre-redesign `HEAD` (`5c55557`) `index.js`** | `657.15 kB` | `166.58 kB` | Baseline before flagship 9-game studios, Canvas LED income ledger, and 1:1 skeletons |
| **Pre-split overhaul peak `index.js`** | `842.18 kB` | `210.96 kB` | Peak synchronous startup JS after the 9-game overhaul |
| **Step 8A (`SettingsView` split) `index.js`** | `737.29 kB` | `182.10 kB` | Extracted `SettingsView` (`-104.89 kB` raw / `-28.86 kB` gzip vs. peak) |
| **Final post-audit `index.js` *(current)*** | **`326.68 kB`** | **`87.76 kB`** | **`-61.2%` vs. peak (`-515.50 kB` raw / `-123.20 kB` gzip)**; Wave-5 split extracted `GameDetailView` + lazy overview widgets, removing `HoyolabWidgets` (`57.04 kB`), `GameUpdaterPanel` (`53.12 kB`), and `ProfilePrimitives` (`51.60 kB`) from the synchronous boot graph |
| **Stylesheet `index.css` *(current)*** | **`200.55 kB`** | **`28.61 kB`** | `src/index.css` slimmed to `1,072` lines (13 dead CSS rule/keyframe blocks & 4 unused tokens pruned; `--text-subtle` lifted to `#89827b` for WCAG AA readability) |

### Lazy Route, Feature & Game Profile Chunks

All lazy chunks are hover/focus + idle prefetched and strictly under `330 kB`:

| Lazy Chunk | Raw Size | Gzip Size | Scope |
| :--- | :---: | :---: | :--- |
| `SettingsView` | `99.77 kB` | `26.56 kB` | App settings, game accounts, Discord webhooks, remote access |
| `RoutinesView` | `92.36 kB` | `22.61 kB` | Visual routine canvas & stage pickers |
| `NewOverviewWidgets` | `83.51 kB` | `20.04 kB` | Optional Hub overview widgets |
| `GameDetailView` | `74.27 kB` | `15.60 kB` | Extracted from `HubViews.tsx` (defers `HoyolabWidgets`, `GameUpdaterPanel`, `ProfilePrimitives`) |
| `RedeemAndPityCards` | `32.46 kB` | `8.56 kB` | Redeem code drawer & banner pity cards |
| `NotificationTray` | `17.22 kB` | `4.75 kB` | In-app notification tray |
| `WidgetConfigPopover` | `9.72 kB` | `3.39 kB` | Overview widget layout & preset configurator |
| **9 Game Profile chunks** | `62.30–130.27 kB` | On demand | `Endfield` (`62.30 kB`), `Star Rail` (`67.27 kB`), `NIKKE` (`73.13 kB`), `ZZZ` (`80.43 kB`), `Arknights` (`80.97 kB`), `WuWa` (`84.82 kB`), `Genshin` (`87.46 kB`), `Morimens` (`88.40 kB`), `FGO` (`130.27 kB`) |

### Codebase Architecture & Cleanup

- **`HubViews.tsx` decomposition (`-63.7%`):** Split from **`9,132` → `3,317` lines** into `HubViews.tsx` (`3,317`), `GameDetailView.tsx` (`3,200`), `SettingsView.tsx` (`2,813`), and standalone `LazySectionFallback.tsx` (`129`).
- **`ProfilePrimitives.tsx` pruning:** Removed ~535 lines of legacy dead components (`DossierHeaderShell`, `EndgameCycleGrid`, and legacy aliases) down to `2,822` lines and wrapped `PortraitFrame` in `React.memo`.
- **`src/index.css` pruning & contrast:** Slimmed to `1,072` lines after removing 13 dead CSS rule/keyframe blocks and 4 unused tokens, and lifted `--text-subtle` to `#89827b` for WCAG AA contrast.

### Build & Test Verification

| Check | Command | Measured Result |
| :--- | :--- | :--- |
| **Production frontend build** | `npm run build` (`tsc && vite build`) | **`1.96s`** clean build (Vite 8.3.8 / Rolldown · `6,902` modules · `0` TypeScript errors · `0` chunk-size warnings) |
| **Rust backend unit tests** | `cargo test --manifest-path src-tauri/Cargo.toml` | **`80 passed, 0 failed`** in **`1.27s`** (`0` warnings) |

---

## Side-by-Side Comparison

| Metric | Halcyon *(Tauri v2 + Rust)* | Electron Desktop Hubs *(Bundled Chromium)* | HoYoPlay *(Official HoYoverse Launcher)* |
| :--- | :--- | :--- | :--- |
| **Cold Startup Speed** | **Sub-second (`< 1s`)** native Rust shell + `87.76 kB` gzip eager UI entry (no Chromium/V8 cold boot) | **~2 to 4s** typical Chromium + V8 + Node cold boot | **~3 to 6s** typical QtWebEngine/CEF cold boot + banner/news feed load |
| **Tray & Idle Memory (RAM)** | **~33 MB** working set (~4.3 MB private) in tray/headless Rust mode; **0 MB** when closed (Task Scheduler wakes runs); shared WebView2 while window is open | **~150 to 350+ MB** typical idle in tray (bundled Chromium process stays resident) | Multi-process `HYP.exe` + `QtWebEngineProcess` (**~60 to 200+ MB** typical idle in tray) |
| **Idle Background CPU & Services** | **~0%** idle CPU in tray (lightweight process polls for playtime/RPC) · **0** Windows services · **0** cloud telemetry · launches **1 bot at a time** | Persistent Chromium/Node tray process required for background features | Minimizes to system tray by default (`HYP.exe` persists); animated `.webm` banners can add GPU/CPU load |
| **Native Runtime Architecture** | Single compiled Rust executable using Windows' built-in system WebView2 | Ships a **bundled Chromium + Node.js** runtime per app | Ships a **bundled QtWebEngine / CEF** browser runtime |
| **Daily Setup & Maintenance** | **1 hub**, searchable domain/stage pickers, visual routine builder, pre-launch game settings, crash-safe config backups, 1-click updates with auto-translated release notes | Often single-game or manually scripted | Manual game launches only; zero daily automation, scheduling, or bot management |
| **Game & Companion Coverage** | **9 games across 7 publishers** (7 automated including Fate/Grand Order Alpha + 9 with flagship full-bleed build studios, live Hero reset telemetry, playtime tracking, and launch settings) · unified CV inspector, Canvas LED monthly income ledger, live stamina & Waveplates, 9 endgame timers, local 5★ & Convene Forecast / Luck Percentile, MaaFgo Battle Skill Maker, auto web check-ins, 1-click redeem codes, Discord & Tailscale | Varies by tool | HoYoverse PC titles only · no live Resin/Power dashboard, pity counter, or check-ins |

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
- **Frontend chunk measurements:** Reported JavaScript and CSS bundle sizes (`index.js`, `index.css`, lazy route/feature chunks, and all 9 game profile chunks) and build duration (`1.96s`, `6,902` modules) are measured directly from Vite 8.3.8 / Rolldown production output (`npm run build`), separate from installer compression or optional bot downloads.
- **Open-window RAM & cold-start times** also vary across Windows systems depending on WebView2 version, installed graphics drivers, and SSD speed.
