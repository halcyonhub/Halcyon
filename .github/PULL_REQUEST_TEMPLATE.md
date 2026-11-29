## Summary
<!-- Describe what changed and why. -->

Closes #

## Scope
- [ ] Frontend (`src/`)
- [ ] Rust backend (`src-tauri/`)
- [ ] Website / docs (`docs/`)
- [ ] Repo / configuration

## Verification
- [ ] `npm run build` (`tsc && vite build`) passes
- [ ] `cargo check --manifest-path src-tauri/Cargo.toml` passes (and `cargo test --manifest-path src-tauri/Cargo.toml` if Rust logic changed)
- [ ] Verified both Cozy Dark and Light themes (if UI changed)
- [ ] Confirmed no cookies, tokens, Discord webhook URLs, or personal paths are included
