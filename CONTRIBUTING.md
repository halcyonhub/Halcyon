# Contributing to Halcyon

Thanks for your interest in contributing to **Halcyon**. All contributions are licensed under the [GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE).

## Development Setup

### Prerequisites
- **Windows 10 / 11 (x64)**
- [Node.js](https://nodejs.org/) (v20.19+ or v22+)
- [Rust toolchain](https://rustup.rs/) (`stable-x86_64-pc-windows-msvc`) + Visual Studio C++ Build Tools
- Microsoft Edge WebView2 Runtime (preinstalled on Windows 11)

### Project Layout
- `src/` — React 19 + TypeScript + Tailwind CSS v4 + Vite frontend (`src/index.css` is the single source of truth for Cozy Dark palette tokens, typography, and motion curves)
- `src-tauri/` — Tauri v2 + Rust desktop backend (bot runner, visual routines, game APIs, Windows Registry FFI, Discord RPC/webhooks, loopback web bridge)
- `docs/` — GitHub Pages landing site and `PERFORMANCE.md`

### Common Commands (PowerShell)

```powershell
# Install frontend dependencies
npm install

# Start desktop dev mode (Vite HMR + Rust live rebuild)
npm run tauri dev

# Frontend typecheck + production bundle
npm run build

# Rust backend check & unit tests
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml

# Full sequential verification (invariants, lint, tests, typecheck, clippy, Vite build, cargo test)
npm run verify:full
```

> **Windows PowerShell 5.1 tip:** Chain commands with `;` or `; if ($LASTEXITCODE -eq 0) { ... }` rather than `&&`.

**Parallel work and verification:** Focused commands during development are fine, but Cargo invocations in the same worktree share the target directory and can contend on Cargo's package/build locks, causing stalls. After parallel focused work, designate one integration owner per worktree/target directory and have that owner run `npm run verify:full` once while others avoid competing Cargo invocations. Do not assume cross-process locking prevents duplicate work or conflicts.

## Guidelines

- **Design system:** Reuse the Cozy Dark design tokens in `src/index.css` and verify changes remain legible in Light mode as well.
- **Privacy & safety:** Never commit cookies, auth tokens, Discord webhook URLs, personal game paths, or local `.archive/` / agent scratch files.
- **Attributions:** If you add a new crate, frontend package, community bot, or external data feed, update [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) in the same PR.
- **Upstream bot issues:** Bugs inside community automation bots (`BetterGI`, `March7thAssistant`, `OneDragon`, `MaaEnd`, `MAA`, `NIKKEAutoScript`, `MaaFgo`) belong on each project's upstream repository.

## Optional Rust cache for trusted Windows worktrees

With [sccache](https://github.com/mozilla/sccache/releases/latest) (`x86_64-pc-windows-msvc` ZIP, `sccache.exe` on `PATH`), run these commands from each worktree root. `--config` applies only to that invocation.

```powershell
cargo --config "build.rustc-wrapper='sccache'" check --manifest-path src-tauri/Cargo.toml
cargo --config "build.rustc-wrapper='sccache'" test --manifest-path src-tauri/Cargo.toml
sccache --show-stats
```

Use the same toolchain and Cargo home with sccache's default local settings. The first build populates the cache; compare **Rust cache hits** before and after a second fresh worktree. Registry libraries can hit while Halcyon's incremental builds and executable links stay local. Keep both `target-dir` and `build-dir` separate: even the latter contains application state. Don't enable [path normalization](https://github.com/mozilla/sccache/blob/main/docs/Rust.md) or incremental caching; a reused crate could otherwise embed another checkout's paths.
