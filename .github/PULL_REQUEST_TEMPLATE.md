## Summary
<!-- Describe what changed and why. -->

Closes #

## Scope
- [ ] Frontend (`src/`)
- [ ] Rust backend (`src-tauri/`)
- [ ] Website / docs (`docs/`)
- [ ] Repo / configuration

## Verification
- [ ] `npm run verify:full` passes (sequentially runs `npm run verify`, Vite build without a second typecheck, and `cargo test --manifest-path src-tauri/Cargo.toml`)
- [ ] Verified both Cozy Dark and Light themes (if UI changed)
- [ ] Confirmed no cookies, tokens, Discord webhook URLs, or personal paths are included
