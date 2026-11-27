# Third-Party Notices & Attributions

Halcyon is licensed under the [GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE). It builds on open-source libraries and orchestrates independent community automation projects listed below.

---

## Community Automation Engines

Halcyon **does not** bundle or redistribute the source code of these automation bots. When you install or update a bot through Halcyon, it fetches official releases directly from each project's upstream repository. Each project remains governed by its own license:

| Project | Game | License | Repository |
| --- | --- | --- | --- |
| **BetterGI** (`better-genshin-impact`) | Genshin Impact | **GPL-3.0** | [babalae/better-genshin-impact](https://github.com/babalae/better-genshin-impact) |
| **March7thAssistant** | Honkai: Star Rail | **GPL-3.0** | [moesnow/March7thAssistant](https://github.com/moesnow/March7thAssistant) |
| **ZenlessZoneZero-OneDragon** | Zenless Zone Zero | **GPL-3.0** | [OneDragon-Anything/ZenlessZoneZero-OneDragon](https://github.com/OneDragon-Anything/ZenlessZoneZero-OneDragon) |
| **MaaEnd** | Arknights: Endfield | **AGPL-3.0** | [MaaEnd/MaaEnd](https://github.com/MaaEnd/MaaEnd) |
| **MAA** (`MaaAssistantArknights`) | Arknights | **AGPL-3.0** | [MaaAssistantArknights/MaaAssistantArknights](https://github.com/MaaAssistantArknights/MaaAssistantArknights) |
| **NIKKEAutoScript** (`NKAS`) | Goddess of Victory: NIKKE | **GPL-3.0** | [megumiss/NIKKEAutoScript](https://github.com/megumiss/NIKKEAutoScript) |

Active promo code lookups use the community feed provided by [hoyo-codes.seria.moe](https://hoyo-codes.seria.moe).

---

## Core Open-Source Libraries

### Desktop & Backend (Rust)
- **[Tauri v2](https://tauri.app)** (`tauri`, `tauri-plugin-opener`) — MIT / Apache-2.0
- **[Serde & serde_json](https://serde.rs)** — MIT / Apache-2.0
- **[base64](https://crates.io/crates/base64)** — MIT / Apache-2.0
- **[md5](https://crates.io/crates/md5)** — MIT / Apache-2.0
- **Transitive MPL-2.0 crates** (via Tauri): `cssparser`, `cssparser-macros`, `selectors`, `dtoa-short`, `option-ext` — [MPL-2.0](https://www.mozilla.org/en-US/MPL/2.0/) (unmodified)

### Frontend (TypeScript / React)
- **[React 19](https://react.dev)** — MIT
- **[Vite](https://vite.dev)** — MIT
- **[Tailwind CSS v4](https://tailwindcss.com)** — MIT *(build-time CSS bundler uses `lightningcss`, MPL-2.0)*
- **[React Flow (`@xyflow/react`)](https://reactflow.dev)** — MIT
- **[Lucide Icons](https://lucide.dev)** — ISC
- **[Tabler Icons](https://tabler.io/icons)** — MIT
- **[Sonner](https://sonner.emilkowal.ski)** — MIT
- **[cmdk](https://cmdk.paco.me)** — MIT
- **[class-variance-authority](https://cva.style)** — Apache-2.0

---

## Trademarks & Non-Affiliation Disclaimer

Halcyon is an independent, fan-made desktop utility and is **not** affiliated with, endorsed by, sponsored by, or officially connected to:
- **COGNOSPHERE PTE. LTD. / HoYoverse** (*Genshin Impact*, *Honkai: Star Rail*, *Zenless Zone Zero*, *HoYoLAB*)
- **Hypergryph / GRYPHLINE** (*Arknights*, *Arknights: Endfield*, *SKPort*)
- **Yostar Limited** (*Arknights Global / JP / KR*, *Yostar Passport*)
- **SHIFT UP Corp. / Level Infinite** (*Goddess of Victory: NIKKE*, *BlaBlaLink*)
- **Discord Inc.**

All game titles, characters, artwork, logos, and trademarks are the property of their respective owners. Use automation tools responsibly and at your own discretion in accordance with each game's Terms of Service.
