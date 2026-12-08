# Halcyon Performance & Architecture Study

This document explains the architectural measurements, optimization progression, and runtime comparisons summarized on the [Halcyon website](https://halcyonhub.github.io/) and in [README.md](../README.md).

**Measured release:** `v0.6.4` (`4d6d8a1`, measured December 8, 2026 on Windows x64) · **Stack:** Tauri v2, Rust (edition 2024, `lto = true`, `codegen-units = 1`, `opt-level = 3`, `panic = "abort"`, `strip = true`), React 19.3.1, TypeScript 6.0.3, and Vite 8.3.8 (Rolldown).

---

## Architecture Summary

**Halcyon** runs natively on Windows' built-in Microsoft Edge WebView2 runtime rather than bundling Chromium or QtWebEngine:

- **Native Win32 & COM fast paths (zero subprocess overhead):** `src-tauri/src/win32_native.rs` (`2,582` lines with RAII handle guards) eliminates hot-path PowerShell and CLI process spawns:
  - **`< 5ms` Win32 COM `ITaskService` scheduled-task queries:** Reads Windows Task Scheduler XML directly in-process via COM (with STA-safe `RPC_E_CHANGED_MODE` handling and `schtasks.exe` fallback), while routine schedule writes register `HalcyonGachaDailies` / `HalcyonRoutine_<id>` natively in **`< 0.3s`**.
  - **Event-driven bot window hider (`SetWinEventHook`):** Hooks `EVENT_OBJECT_SHOW` over `MsgWaitForMultipleObjectsEx` to hide bot descendant windows in `< 150ms` without polling loops or PowerShell helpers.
  - **Native Win32 GDI screen peek & process cleanup:** Captures `1440px` live screen peeks via GDI `BitBlt` + Rust `JpegEncoder` and terminates bot process trees directly through Win32 FFI, alongside mtime-cached script queries.
  - **Pooled native HTTP:** Uses `ureq` (`rustls` + gzip) with hinted multi-stream downloads and SWR caching instead of shelling out to `curl.exe`.
- **Zero-allocation `game_tracker` polling & minimized backoff:** Background process and playtime detection reuses pre-allocated Win32 snapshot buffers with zero per-tick heap allocations and automatically relaxes polling cadence when the window is hidden or minimized to the system tray.
- **Fast native UI, canvas & state pipelines:**
  - **Fine-grained external stores (`src/lib/appStores.ts`):** `useSyncExternalStore` slices isolate transient UI state (notification tray, command palette, shortcuts modal, live run drawer, screen peek state, power countdown, lightbox, and log modal) from `App.tsx` root re-renders.
  - **Packed `Uint32Array` canvases + 48-entry LRU surface cache:** `DitherTexture` stamps Bayer-dithered dots directly into packed `Uint32Array` `ImageData` views and caches rendered offscreen surfaces (`DITHER_CACHE_MAX_ENTRIES = 48`) so repeated renders, resizes, and sidebar switches blit in **`< 1ms`**. Ambient Braille/Matrix/Orbital effects and `AboutHalcyonSection`'s 1024-entry trig-LUT planet shader also write packed 32-bit pixels directly and auto-pause when off-screen or tab-hidden.
  - **Shared 60fps Canvas LED ticker:** `DotMatrixBar` and `DotMatrixScannerBar` (powering the multi-segment LED Monthly Income Ledger) use whole-column `MATRIX_PITCH` snapping, truthful 90-pull pity trough fill, and a single shared `requestAnimationFrame` ticker with automatic `document.visibilityState` pause and a `prefers-reduced-motion` static fallback.
  - **Isolated live-clock leaf subscribers:** Live countdowns and regen timers (`GameHeroResetReadout`, `LiveArknightsEta`, `LiveSessionClock`, `LiveFgoResetValue` / `LiveFgoEventCountdown`, and `WaveplatesCard`) tick strictly at leaf nodes with zero parent re-renders.
  - **Precomputed `Map` indices, `useDeferredValue` & `React.memo`:** Precomputed lookup indices (`indexedCatalog` + `React.memo(ServantIndexPortraitCard)` for 475+ FGO Servants, `operatorMasteryMap` for `386+` Arknights Operators, HoYo Trio CV/SPD/build-cue `Map`s, and `React.memo(PortraitFrame)`) keep filtering and sorting smooth, while removing `208+` per-card Genshin `backdrop-blur` layers prevents GPU compositor thrash.
  - **1:1 geometry-matched skeletons & 60fps virtualized logs:** `ProfileSkeleton`, `LazySectionFallback`, and route-aware `ViewLoadingFallback` preserve exact card geometry across lazy loads, `ProfileTabPanel` holds pre-paint height via `useLayoutEffect` with `280ms` scroll reclaim, and log/domain viewers virtualize 10,000+ lines at constant DOM node counts.
- **Native multi-game updater & zero external prerequisites:** Pure-Rust chunk engines (HoYoPlay **Sophon** parallel zstd/MD5/delta/Pre-Download, **Kuro Chunk CDN**, **Gryphline CDN**, and **Steam** integration) plus Windows' built-in `tar.exe` and same-volume atomic staging eliminate any need for 7-Zip, PowerShell 7, Git, or Python 3. Halcyon launches cleanly in standard non-admin mode by default with optional Admin Mode opt-in.
- **Ultra-light headless footprint & zero closed overhead:**
  - **Headless bridge mode (`halcyon.exe --headless-bridge`):** **`10.7 MiB` working set (`2.0 MiB` private bytes)** and **`< 0.1%` system idle CPU** (`0.02%–0.06%` across 16 logical cores, `7` threads, zero WebView2 processes) — down **`-67.5%`** working set / **`-53.5%`** private bytes from the `v0.6.0` `~33 MB` / `~4.3 MB` baseline.
  - **Active desktop window (`Halcyon.exe` host process):** **`77.5 MiB` (`~78 MB`) working set (`35.7 MiB` private bytes)** plus OS-shared WebView2 pages while the dashboard window is open.
  - **Closed (Windows Task Scheduler mode):** **`0 MB` RAM / `0%` CPU** — scheduled runs (`HalcyonGachaDailies` / `HalcyonRoutine_<id>`) wake directly from Windows Task Scheduler without keeping Halcyon resident.
- **Sequential bot execution & opt-in local bridge:** Halcyon runs **one community bot at a time** under an RAII-guarded `AutomationSlot` with clean process teardown. All secrets are sealed with Windows DPAPI (with optional PBKDF2-HMAC-SHA256 `200k` + AES-256-GCM passphrase-encrypted portable backups), and the loopback HTTP/SSE bridge (`127.0.0.1:1422`) is opt-in on desktop — opening **zero local ports** when Remote Access is disabled.

---

## Binary, Installer & Live Runtime Footprint (`v0.6.4`)

| Metric | Measured (`v0.6.4`) | Exact Bytes / Notes |
| :--- | :---: | :--- |
| **Standalone binary & self-installer (`halcyon.exe` / `Halcyon_0.6.4_x64-setup.exe`)** | **`15.8 MB`** (`15.76 MiB`) | `16,524,288 B` · Single compiled Rust binary doubles as the Cozy Dark self-installer (no separate NSIS wrapper) |
| **Windows MSI installer (`Halcyon_0.6.4_x64_en-US.msi`)** | **`7.9 MB`** (`7.93 MiB`) | `8,314,880 B` · Matches GitHub Release `v0.6.4` artifact byte-for-byte |
| **Headless bridge idle (`halcyon.exe --headless-bridge`, pre-request)** | **`10.68 MiB` WS / `1.94 MiB` private** | `11,198,464 B` WS · `2,035,712 B` private · `0.0156s` CPU over `5.02s` (`0.019%` system across 16 logical cores) |
| **Headless bridge settled (after HTTP `200 OK` on `127.0.0.1:1422`)** | **`10.71 MiB` WS / `2.01 MiB` private** | `11,235,328 B` WS · `2,105,344 B` private · `7` threads · `147` handles · `0.0469s` CPU over `5.02s` (`0.058%` system) |
| **Desktop host process (dashboard window active)** | **`77.50 MiB` WS / `35.67 MiB` private** | `81,264,640 B` WS · `37,404,672 B` private (plus OS-shared WebView2 pages while window is open) |
| **Closed (Windows Task Scheduler mode)** | **`0 MB` RAM / `0%` CPU** | Native Windows Task Scheduler wakes scheduled runs with zero resident Halcyon process |

---

## Frontend Bundle, Code-Splitting & Build Verification

Halcyon's frontend is bundled with **Vite 8.3.8 (Rolldown)** + **React 19.3.1** + **TypeScript 6.0.3** with explicit Rolldown `codeSplitting.groups` (`vite.config.ts`) separating `vendor-react`, `vendor-motion`, `vendor-xyflow` (lazy), `vendor-ui`, `vendor-icons`, and `vendor-tauri` for long-term cache reuse. Across the 9-game overhaul, multi-wave performance audit, and Wave-4 studio unification, the synchronous entry chunk stays **60.1% below peak** (`-506.36 kB` raw / `-119.79 kB` gzip) and all 9 game profile studios shrank by a combined **30.4%** (`-229.55 kB` raw across per-game chunks), with every chunk under `340 kB` and `0` chunk-size warnings:

### Eager Entry Bundle & Stylesheet Progression

| Stage / Artifact | Raw Size | Gzip Size | Notes |
| :--- | :---: | :---: | :--- |
| **Pre-redesign `HEAD` (`5c55557`) `index.js`** | `657.15 kB` | `166.58 kB` | Baseline before flagship 9-game studios, Canvas LED income ledger, and 1:1 skeletons |
| **Pre-split overhaul peak `index.js`** | `842.18 kB` | `210.96 kB` | Peak synchronous startup JS after the 9-game overhaul |
| **Step 8A (`SettingsView` split) `index.js`** | `737.29 kB` | `182.10 kB` | Extracted `SettingsView` (`-104.89 kB` raw / `-28.86 kB` gzip vs. peak) |
| **`v0.6.0` Wave-5 split `index.js`** | `326.68 kB` | `87.76 kB` | Extracted `GameDetailView` + lazy overview widgets (`-61.2%` vs. peak) |
| **`v0.6.4` post-unification `index.js` *(current)*** | **`335.82 kB`** | **`91.17 kB`** | **`-60.1%` vs. peak (`-506.36 kB` raw / `-119.79 kB` gzip)** even after adding encrypted backups, QR bridge pairing, local bridge controls, and `appStores.ts`; `19` eager modulepreload chunks (`1,259.61 kB` raw) vs. `41` lazy on-demand chunks (`1,970.10 kB` raw) |
| **Main stylesheet `index.css` *(current)*** | **`244.81 kB`** | **`34.93 kB`** | `src/index.css` (`1,072` lines, WCAG AA `--text-subtle: #89827b`); `vendor-xyflow.css` (`15.99 kB` / `2.70 kB` gzip) loads lazily with `RoutinesView` |

### Vendor & Lazy Route / Feature Chunks (`v0.6.4`)

All `41` lazy chunks are hover/focus + idle prefetched (`60` total JS chunks, `3,229.70 kB` total raw, `0` chunk-size warnings):

| Chunk | Raw Size | Gzip Size | Load Strategy / Scope |
| :--- | :---: | :---: | :--- |
| `vendor-ui` | `292.09 kB` | `92.00 kB` | Eager vendor split (`@base-ui`, `@dnd-kit`, `@number-flow`, `@tanstack/react-virtual`, `cmdk`, `sonner`) |
| `vendor-xyflow` | `247.83 kB` | `85.23 kB` | **Lazy** — loaded on demand only when opening `RoutinesView` |
| `vendor-react` | `218.75 kB` | `68.27 kB` | Eager vendor split (`react`, `react-dom`, `scheduler`) |
| `vendor-motion` | `161.81 kB` | `54.63 kB` | Eager vendor split (`motion`) |
| `vendor-icons` | `100.35 kB` | `26.74 kB` | Eager vendor split (`@hugeicons`) |
| `vendor-tauri` | `15.64 kB` | `3.97 kB` | Eager vendor split (`@tauri-apps`) |
| `SettingsView` | `110.08 kB` | `28.70 kB` | **Lazy** — App settings, encrypted backups, remote access toggle |
| `IntegrationsCards` | `103.42 kB` | `24.54 kB` | **Lazy** — Discord webhooks, QR pairing modal, Remote Access cards |
| `RoutinesView` | `92.36 kB` | `22.61 kB` | **Lazy** — Visual routine canvas & stage pickers |
| `GameSettingsTab` | `80.61 kB` | `22.47 kB` | **Lazy** — Per-game bot & automation settings tab |
| `NewOverviewWidgets` | `80.18 kB` | `19.32 kB` | **Lazy** — Optional Hub overview widgets |
| `GameDetailView` | `74.36 kB` | `15.61 kB` | **Lazy** — Defers `HoyolabWidgets` (`52.10 kB`), `GameUpdaterPanel` (`53.12 kB`), `ProfilePrimitives` (`51.60 kB`) |
| `HoyoProfileStudio` | `71.20 kB` | `17.52 kB` | **Lazy** — Shared studio shell powering Genshin, Star Rail, and ZZZ |
| `Onboarding` | `66.09 kB` | `17.26 kB` | **Lazy** — Fresh-PC wizard & auto-detection |
| `SystemViews` | `47.31 kB` | `11.67 kB` | **Lazy** — Run History, Capture Gallery, Updates & About |
| `RedeemAndPityCards` | `31.68 kB` | `8.73 kB` | **Lazy** — Redeem code drawer & banner pity cards |
| `ProfileStudioShell` | `19.81 kB` | `6.03 kB` | **Lazy** — Shared studio shell powering all 6 non-HoYo games |
| `NotificationTray` | `17.22 kB` | `4.75 kB` | **Lazy** — In-app notification tray |
| `WidgetConfigPopover` | `9.72 kB` | `3.39 kB` | **Lazy** — Overview widget layout & preset configurator |

### 9 Game Profile Studio Chunk Reduction (`v0.6.0` → `v0.6.4`)

Unifying the HoYo Trio onto `HoyoProfileStudio.tsx` (`2,715` lines) and the 6 non-HoYo games onto `ProfileStudioShell.tsx` (`1,303` lines) plus lossless FGO/Morimens cleanup cut combined per-game studio bundle size from **`755.05 kB` → `525.50 kB`** (**`-229.55 kB` / `-30.4%`**; net **`-138.54 kB`** even when counting both shared lazy shells):

| Game Profile Chunk | `v0.6.0` Raw | `v0.6.4` Raw | `v0.6.4` Gzip | Delta vs. `v0.6.0` |
| :--- | :---: | :---: | :---: | :---: |
| `StarRailProfileView` | `67.27 kB` | **`23.77 kB`** | `7.72 kB` | **`-64.7%`** (`-43.50 kB`) |
| `ZzzProfileView` | `80.43 kB` | **`34.68 kB`** | `10.16 kB` | **`-56.9%`** (`-45.75 kB`) |
| `GenshinProfileView` | `87.46 kB` | **`42.30 kB`** | `10.86 kB` | **`-51.6%`** (`-45.16 kB`) |
| `EndfieldProfileView` | `62.30 kB` | **`50.22 kB`** | `11.83 kB` | **`-19.4%`** (`-12.08 kB`) |
| `NikkeProfileView` | `73.13 kB` | **`60.54 kB`** | `13.97 kB` | **`-17.2%`** (`-12.59 kB`) |
| `ArknightsProfileView` | `80.97 kB` | **`66.67 kB`** | `15.66 kB` | **`-17.7%`** (`-14.30 kB`) |
| `MorimensProfileView` | `88.40 kB` | **`71.38 kB`** | `19.02 kB` | **`-19.3%`** (`-17.02 kB`) |
| `WuwaProfileView` | `84.82 kB` | **`75.54 kB`** | `17.96 kB` | **`-10.9%`** (`-9.28 kB`) |
| `FgoProfileView` | `130.27 kB` | **`100.40 kB`** | `26.72 kB` | **`-22.9%`** (`-29.87 kB`) |
| **Combined 9 Profile Chunks** | **`755.05 kB`** | **`525.50 kB`** | **`133.90 kB`** | **`-30.4%` (`-229.55 kB`)** |

### Codebase Architecture & Lossless Slimming

- **Wave-4 lossless unification (`-11,439` net LOC across 46 files in `2930f70` + `-526` LOC in `07c06de`):**
  - Unified GI / HSR / ZZZ onto `HoyoProfileStudio.tsx` (`2,715` lines, **`-6,537` net LOC**) and all 6 non-HoYo profiles onto `ProfileStudioShell.tsx` (`1,303` lines, **`-1,515` net LOC**), plus lossless cleanup of `FgoProfileView.tsx` (`-357` LOC) and `MorimensProfileView.tsx` (`-169` LOC).
  - Consolidated 9 Rust API modules onto `api_common.rs` (`957` lines) + `game_meta.rs` (`284` lines), slimmed `commands.rs` (`blocking_cmd!`) and `web_bridge.rs`, and eliminated all hardcoded `C:\Automation` fallback literals (`0` ratchet baselines remaining).
  - **`ts-rs` Rust → TypeScript DTO codegen (`src/lib/generated/ipc_types.ts`, `201` lines):** Generates 60 shared IPC DTOs, replacing 57/57 hand-maintained duplicates in `src/lib/tauri.ts` under an automated CI drift guard.
- **Earlier `v0.6.0` decompositions preserved:** `HubViews.tsx` remains split from `9,132` → `3,304` lines alongside `GameDetailView.tsx` (`3,201`), `SettingsView.tsx` (`3,266`), `ProfilePrimitives.tsx` (`2,822`), and `src/index.css` (`1,072`).

### Build & Automated Verification (`v0.6.4`)

Test coverage expanded **4.8×** from `80` Rust tests in `v0.6.0` to **`382` automated tests** across unit, property-based (`proptest` + `fast-check`), exhaustive state-space model checks (Stateright), IPC parity, and `ts-rs` DTO codegen drift guards:

| Check | Command | Measured Result (`v0.6.4`) |
| :--- | :--- | :--- |
| **Production frontend build** | `npm run build` (`tsc && vite build`) | **`1.98s`** Vite 8.3.8 / Rolldown build (`6,932` modules · `60` JS chunks · `0` TS errors · `0` chunk-size warnings) |
| **Frontend property tests** | `npm run test` (`vitest run`) | **`37 passed, 0 failed`** (`5` `fast-check` property suites in **`3.03s`**) |
| **Rust backend & formal suites** | `cargo test --manifest-path src-tauri/Cargo.toml` | **`345 passed, 0 failed`** (`274` unit + `55` `proptest` + `10` Stateright model checks + `5` IPC parity + `1` `ts-rs` drift check; `12` ignored live-network/helper probes; `21.02s`) |
| **Total automated verification** | `npm run verify` | **`382 passed, 0 failed`** + repo invariants, `oxlint`, `tsc` (app + site), and `cargo clippy` (`0` warnings) |

---

## Side-by-Side Comparison

| Metric | Halcyon `v0.6.4` *(Tauri v2 + Rust)* | Electron Desktop Hubs *(Bundled Chromium)* | HoYoPlay *(Official HoYoverse Launcher)* |
| :--- | :--- | :--- | :--- |
| **Standalone App / Installer Size** | **`15.8 MB`** (`15.76 MiB`) standalone `.exe` / self-installer · **`7.9 MB`** (`7.93 MiB`) MSI | **~180 to 350 MB** typical installed footprint (bundled Chromium + Node) | **~250 to 450+ MB** typical installed footprint (QtWebEngine / CEF runtime) |
| **Cold Startup Speed** | **Sub-second (`< 1s`)** native Rust shell + `91.17 kB` gzip eager UI entry (no Chromium/V8 cold boot) | **~2 to 4s** typical Chromium + V8 + Node cold boot | **~3 to 6s** typical QtWebEngine/CEF cold boot + banner/news feed load |
| **Background & Idle Memory (RAM)** | **`10.7 MiB`** WS (**`2.0 MiB`** private) in headless Rust mode; **`~78 MiB`** active desktop host (+ shared WebView2 while open); **`0 MB`** when closed (Task Scheduler wakes runs) | **~150 to 350+ MB** typical idle in tray (bundled Chromium process stays resident) | Multi-process `HYP.exe` + `QtWebEngineProcess` (**~60 to 200+ MB** typical idle in tray) |
| **Idle Background CPU & Services** | **`< 0.1%`** (`~0.02%–0.06%`) system idle CPU · **`0`** Windows services · **`0`** cloud telemetry · **`0`** open local ports when bridge is off · launches **1 bot at a time** | Persistent Chromium/Node tray process required for background features | Minimizes to system tray by default (`HYP.exe` persists); animated `.webm` banners can add GPU/CPU load |
| **Native Runtime Architecture** | Single compiled Rust executable using Windows' built-in system WebView2 + Win32 COM/GDI FFI | Ships a **bundled Chromium + Node.js** runtime per app | Ships a **bundled QtWebEngine / CEF** browser runtime |
| **Daily Setup & Maintenance** | **1 hub**, searchable domain/stage pickers, visual routine builder, pre-launch game settings, DPAPI + AES-256-GCM encrypted backups, 1-click updates with auto-translated release notes | Often single-game or manually scripted | Manual game launches only; zero daily automation, scheduling, or bot management |
| **Game & Companion Coverage** | **9 games across 7 publishers** (7 automated including Fate/Grand Order Alpha + 9 with unified full-bleed build studios, live Hero reset telemetry, playtime tracking, and launch settings) · unified CV inspector, Canvas LED monthly income ledger, live stamina & Waveplates, 9 endgame timers, local 5★ & Convene Forecast / Luck Percentile, MaaFgo Battle Skill Maker, auto web check-ins, 1-click redeem codes, Discord & Tailscale QR pairing | Varies by tool | HoYoverse PC titles only · no live Resin/Power dashboard, pity counter, or check-ins |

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

## Methodology & Transparency

- **Scope of measurements:** All installer, binary, memory, CPU, and bundle numbers measure **Halcyon's own desktop hub footprint** (excluding games, game launchers, and optional community bots you choose to install). Total workspace disk usage varies strictly by which optional bots, OCR models, and game files you keep on disk.
- **Live RAM & CPU measurement (`v0.6.4`):** Measured directly via PowerShell `Get-Process` (`WorkingSet64`, `PrivateMemorySize64`, `TotalProcessorTime`) against the compiled release binary `src-tauri/target/release/halcyon.exe` (`16,524,288` bytes, matching GitHub Release `v0.6.4`) running `halcyon.exe --headless-bridge` on `127.0.0.1:1422` after 5s settle and 5s idle sampling windows (both pre-request and post-HTTP `200 OK` warmup), alongside a live running desktop `C:\Halcyon\Halcyon.exe` process.
- **Frontend bundle measurements:** Reported JavaScript and CSS bundle sizes (`index.js`, `index.css`, `6` vendor groups, `41` lazy chunks, and all `9` game profile chunks) and Vite build duration (`1.98s`, `6,932` modules) are measured directly from `npm run build` (`tsc && vite build`, Vite 8.3.8 / Rolldown).
- **System variance:** Active-window RAM (including shared OS WebView2 processes) and cold-start times vary across Windows 10/11 machines depending on WebView2 runtime version, GPU drivers, display scaling, and SSD speed.
