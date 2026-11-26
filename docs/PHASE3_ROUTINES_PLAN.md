# Phase 3 Plan — Visual Routines (Node-Based Script Builder)

> **Status:** Approved design spec (ready for implementation in a fresh session)  
> **Baseline commit:** `f8b2f2e` on `main` (Phase 2 + UI polish + silent Git/GitHub bot updates + per-game HoYoLAB account selector)

---

## 1. Locked Design Decisions

1. **Architecture order:** Build the **Visual Routines** engine *before* adding new games (WuWa, Arknights, Endfield, NIKKE, FGO) so future games plug into the same generic `gameId` step/node adapter.
2. **Per-step config customization:** **Per-step overrides** — each `Game` node inherits the game's saved Config tab settings and only overrides toggled fields for that run. Original bot configs are **automatically restored** when the step/routine finishes.
3. **Crash-safe override recovery:** Before applying any temporary override to a bot config file (`BetterGI/User/config.json`, `March7thAssistant/config.yaml`, `OneDragon/config/01/...`), Halcyon writes a raw-file backup snapshot to `%APPDATA%\Halcyon\active_override_backup.json`.
   - Restored in a `finally`/drop path after each game step.
   - Checked on **Halcyon startup** — if a backup file still exists from a crash/power loss, Halcyon auto-restores the original bot configs and shows a recovery toast.
4. **UI location:**
   - Dedicated **`Routines`** page in the sidebar (under Hub, alongside Overview / History / Schedule).
   - Quick **Routine picker** attached to the Overview page's primary `Run` button so the user can launch any saved routine in one click.
5. **Failure handling:**
   - Default behavior: if a `Game` node fails or times out, **continue to the next game** (or follow its explicit `On Failure` wire if connected).
   - **Safety rule:** If *any* game step failed during the routine, **skip `Sleep PC` / `Shut down PC`** at the end so the user sees what failed instead of waking up to a powered-off PC (unless overridden explicitly via a dedicated failure branch).
6. **Per-routine Windows Task Scheduler:**
   - Each routine can define its own schedule trigger (e.g., `Fast Dailies` Mon–Sat at `04:00`, `Sunday Weeklies` Sun at `04:00`, or Manual-only).
   - Registered as distinct Windows Task Scheduler entries (`HalcyonRoutine_<id>`) launching Halcyon / the routine runner headlessly with `--routine <id>`, using the same elevated `RunLevel Highest` + UAC fallback pattern from `bot_config.rs`.
7. **Post-routine actions (`Action` node):**
   - **Close all games & bots** *(default)*
   - **Leave last game open** (skips killing the final game's process so the user can keep playing)
   - **Lock PC** (`rundll32.exe user32.dll,LockWorkStation`)
   - **Sleep PC** (with a **30-second cancelable countdown** modal/notification in Halcyon)
   - **Shut down PC** (with a **30-second cancelable countdown** modal/notification in Halcyon)
8. **Visual Graph Editor:**
   - Built with **`@xyflow/react` (React Flow)**, styled strictly with Halcyon's CSS design tokens (`--bg-canvas`, `--bg-surface`, `--bg-elevated`, `--border-hairline`, `--text-primary`, game accent dots, dark + light mode support, and Low Performance Mode friendly).

---

## 2. Node Types (v1)

### 1. `Trigger` Node (1 per routine, entry point)
- **Modes:** `Manual only`, `Daily (time + weekday picker)`, `At Windows sign-in`
- **Outputs:** Single `out` handle

### 2. `Condition` Node (branching)
- **Types:**
  - **Day of week** (e.g., `Is Sunday`, `Mon–Sat`, custom weekday set)
  - **HoYoLAB Stamina threshold** (e.g., `Genshin Resin >= 160`, `HSR Trailblaze Power >= 180`, `ZZZ Battery >= 180` — uses existing `hoyolab.rs` live notes)
  - **Bot installed / ready** (checks `scan_environment`)
- **Outputs:** `True` (emerald handle) and `False` (amber/muted handle)

### 3. `Game` Node (Genshin Impact / Honkai: Star Rail / Zenless Zone Zero)
- **Header:** Game accent dot, game name, bot badge (`BetterGI` / `March7thAssistant` / `OneDragon`), override count badge (e.g. `2 overrides`)
- **Inline / Inspector Overrides** *(only modified keys are stored in `overrides`)*:
  - **Genshin (BetterGI):** Domain name override, Auto Domain on/off, Auto Daily / Expeditions, Condensed Resin
  - **HSR (March7thAssistant):** Instance type/name, Divergent Universe (weekly), Echo of War (weekly), Currency Wars / Endgame modes, Use Reserved Trailblaze Power
  - **ZZZ (OneDragon):** Hollow Zero / Weekly tasks toggle, Charge Plan loop, Restore Charge option
- **Per-step options:** Cleanup after step (`Close game & bot` default, or `Leave open` if final step)
- **Outputs:**
  - `Next` (or `On Success` + optional `On Failure` handle; if `On Failure` isn't wired, runner logs failure, marks `routine_had_failure = true`, and continues down `Next`)

### 4. `Action` Node (End-of-routine)
- **Actions:** `Close all games & bots`, `Leave last game open`, `Lock PC`, `Sleep PC (30s countdown)`, `Shut down PC (30s countdown)`
- **Safety toggle:** `Skip Sleep/Shutdown if any game failed` (default **ON**)
- **Inputs:** Single `in` handle (terminal node)

---

## 3. Data Model (`%APPDATA%\Halcyon\routines.json`)

```ts
export interface RoutineDocument {
  id: string;
  name: string;
  description?: string;
  isDefault?: boolean;
  updatedAt: string;
  nodes: RoutineNode[]; // React Flow Node[] with typed `data`
  edges: RoutineEdge[]; // React Flow Edge[] with sourceHandle ('out' | 'true' | 'false' | 'success' | 'failure')
}
```

### Seeded Built-in Templates (created on first launch)
1. **Fast Dailies** *(default)*: `Trigger (Manual / Mon–Sat 04:00)` → `Genshin` → `HSR` → `ZZZ` → `Action (Close all)`
2. **Sunday Weeklies**: `Trigger (Sun 04:00)` → `Genshin` → `HSR (+Divergent Universe, +Echo of War)` → `ZZZ (+Hollow Zero)` → `Action (Close all)`

---

## 4. Backend Architecture (Rust — `src-tauri/src/routines.rs`)

Create a dedicated `routines.rs` module registered in `src-tauri/src/lib.rs`:

1. **Storage commands:**
   - `list_routines() -> Vec<RoutineDocument>`
   - `save_routine(routine: RoutineDocument) -> RoutineDocument`
   - `delete_routine(id: String) -> ()`
   - `sync_routine_schedule(routine_id: String) -> ()` (creates/updates/removes `HalcyonRoutine_<id>` in Windows Task Scheduler with UAC fallback)
2. **Crash-safe Override Manager:**
   - `apply_game_overrides(game, overrides)` → backs up exact raw file contents to `%APPDATA%\Halcyon\active_override_backup.json` before mutating via existing `bot_config.rs` helpers.
   - `restore_game_overrides()` → restores exact original bytes and deletes backup file.
   - `recover_interrupted_overrides()` → called on app startup (`lib.rs` setup) and exposed as a command so UI can toast `"Restored bot configs after an interrupted run."`
3. **Graph Execution Engine (`run_routine(routine_id)`):**
   - Walks the graph starting at the `Trigger` node (with cycle protection + visited guard).
   - Evaluates `Condition` nodes live (system weekday or `hoyolab::fetch_notes_for_game`).
   - Emits real-time Tauri events (`routine:node_state` with `{ routineId, nodeId, status: "pending" | "running" | "success" | "failed" | "skipped", detail }`) so the React Flow canvas **animates live** while a routine runs (glowing active node + animated dashed edges!).
   - For each `Game` node:
     1. Apply overrides (if any) with crash-safe backup.
     2. Run `run_gacha_dailies.ps1 -Game <GameId>` (and pass `-SkipCleanup` if the final Action is `Leave last game open` and this is the last game).
     3. Always restore overrides immediately after the game finishes.
   - At `Action` node:
     - If `sleep` or `shutdown`: check `!had_failure || !skip_on_failure`, then emit `routine:power_countdown` (30s) so the UI shows a cancelable countdown modal before executing `rundll32.exe powrprof.dll,SetSuspendState 0,1,0` or `shutdown /s /t 0`.
4. **CLI flag support (for Task Scheduler):**
   - Support `halcyon.exe --run-routine <id>` so Windows Task Scheduler can execute a specific routine cleanly.

---

## 5. Frontend Architecture

1. **Install dependency:** `npm install @xyflow/react`
2. **New components:**
   - `src/components/RoutinesView.tsx`:
     - Left rail (collapsible): saved routines list, `+ New Routine`, template presets, duplicate/delete.
     - Center canvas: React Flow editor with subtle dot grid, custom obsidian node cards (`TriggerNode`, `ConditionNode`, `GameNode`, `ActionNode`), bottom floating toolbar (`+ Game`, `+ Condition`, `+ Action`, `Auto-layout`, `Run Routine`, `Save`).
     - Right inspector drawer (appears when a node is selected): clean controls for overrides, conditions, schedule, and post-run actions (reusing existing `HalcyonSelect`, `DomainPickerField`, and `SegmentedControl`).
   - `src/components/PowerCountdownModal.tsx`: 30-second cancelable countdown modal for Sleep / Shutdown with live progress bar and `Cancel` / `Run now` buttons.
3. **Integration points:**
   - `src/App.tsx`: Add `Routines` to sidebar nav (with gliding pill support), add routine quick-picker dropdown on Overview's `Run` button, listen to `routine:node_state` & `routine:power_countdown`, and call `recover_interrupted_overrides()` on startup.
   - `src/index.css`: Theme overrides for `@xyflow/react` controls, edges, handles, and selection rings in both Dark and Light mode.

---

## 6. Suggested Implementation Order (for the next session)

1. **Step 1 — Backend Foundation:** Add `src-tauri/src/routines.rs` (storage, crash-safe override backup/restore, graph walker, `run_routine`, `stop_routine`, `sync_routine_schedule`) + wire into `lib.rs` and `src/lib/tauri.ts`.
2. **Step 2 — Visual Graph UI:** Install `@xyflow/react`, build `RoutinesView.tsx` with the 4 custom Halcyon-styled node types, node inspector drawer, and default `Fast Dailies` / `Sunday Weeklies` templates.
3. **Step 3 — Live Execution & Overview Integration:** Wire live node highlighting (`routine:node_state`), Overview `Run` dropdown picker, `PowerCountdownModal` (30s cancelable Sleep/Shutdown), and startup crash recovery toast.
4. **Step 4 — Verification & Release Build:** `npm run build`, `cargo check`, end-to-end test with a dry/live routine, and `npm run tauri build`.
