# Security Policy

## Supported Versions

Only the latest minor release line of Halcyon receives security fixes:

| Version | Supported |
| --- | --- |
| `0.2.x` (latest) | Yes |
| `< 0.2.0` | No |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities privately via GitHub's **Security → Advisories → Report a vulnerability** flow on this repository (or contact `@zequen` directly if private reporting is unavailable). Include:
- Affected Halcyon version and Windows version
- Clear reproduction steps or proof of concept
- Potential impact (e.g., credential exposure, privilege escalation, loopback bridge bypass)

## Security & Privacy Model

- **Local-only storage:** Game cookies, tokens, Discord webhook URLs, routines, and caches are stored exclusively on your PC under `%APPDATA%\Halcyon\`. Halcyon has no cloud backend or analytics telemetry.
- **Secret-free backups:** **Export backup** exports routines, custom paths, widget layouts, and UI preferences only — cookies, tokens, and Discord webhook URLs are excluded.
- **Loopback-only web bridge:** The embedded HTTP/SSE bridge binds strictly to `127.0.0.1:1422` and is designed to be reached remotely only over your private [Tailscale](https://tailscale.com) tailnet via `tailscale serve`. Do not forward or expose port `1422` directly to LAN or the public internet.
- **Local elevation & third-party bots:** Scheduled tasks (`HalcyonGachaDailies` / `HalcyonRoutine_*`) and optional elevated autostart run locally via Windows Task Scheduler. Community bots are downloaded directly from their official upstream GitHub repositories listed in [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
