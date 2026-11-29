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
| **MaaFramework** *(underlying framework)* | Arknights / Endfield ecosystem | **LGPL-3.0** | [MaaXYZ/MaaFramework](https://github.com/MaaXYZ/MaaFramework) |
| **ok-wuthering-waves** *(roadmap)* | Wuthering Waves | **GPL-3.0** | [ok-oldking/ok-wuthering-waves](https://github.com/ok-oldking/ok-wuthering-waves) |

*(Note: **Morimens** is supported as a direct game launcher and profile companion only — no automation bot is integrated.)*

### Community Data Feeds & Asset Repositories
- **HoYoverse Profile Enrichment & Namecards:** [Enka.Network](https://enka.network) and [EnkaNetwork/API-docs](https://github.com/EnkaNetwork/API-docs) *(Genshin Impact, Honkai: Star Rail, and Zenless Zone Zero)*
- **HoYoverse Redeem Codes:** [hoyo-codes.seria.moe](https://hoyo-codes.seria.moe)
- **Morimens Profiles & Challenges:** [Eremora](https://eremora.com)
- **Arknights Catalog & Operator Art:** [Kengxxiao/ArknightsGameData_YoStar](https://github.com/Kengxxiao/ArknightsGameData_YoStar), [yuanyan3060/ArknightsGameResource](https://github.com/yuanyan3060/ArknightsGameResource), and [fexli/ArknightsResource](https://github.com/fexli/ArknightsResource)
- **NIKKE Catalog & Character Art:** [NKAS BlaBlaLink Data](https://nkas.pages.dev), [nikke-db-legacy](https://nikke-db-legacy.pages.dev), and [DotGG NIKKE](https://dotgg.gg/nikke/)

---

## Core Open-Source Libraries

### Desktop & Backend (Rust)
- **[Tauri v2](https://tauri.app)** (`tauri`, `tauri-build`, `tauri-plugin-opener`) — MIT / Apache-2.0
- **[Serde & serde_json](https://serde.rs)** — MIT / Apache-2.0
- **[base64](https://crates.io/crates/base64)** — MIT / Apache-2.0
- **[md5](https://crates.io/crates/md5)** — MIT / Apache-2.0
- **[open](https://crates.io/crates/open)** — MIT
- **Transitive MPL-2.0 crates** (via Tauri): `cssparser`, `cssparser-macros`, `selectors`, `dtoa-short`, `option-ext` — [MPL-2.0](https://www.mozilla.org/en-US/MPL/2.0/) (unmodified)

### Frontend (TypeScript / React)
- **[React 19](https://react.dev)** (`react`, `react-dom`) — MIT
- **[Vite](https://vite.dev)** — MIT
- **[Tauri JS API](https://tauri.app)** (`@tauri-apps/api`, `@tauri-apps/plugin-opener`) — MIT / Apache-2.0
- **[Tailwind CSS v4](https://tailwindcss.com)** (`tailwindcss`, `@tailwindcss/vite`) — MIT *(build-time CSS bundler uses `lightningcss`, MPL-2.0)*
- **[React Flow (`@xyflow/react`)](https://reactflow.dev)** — MIT
- **[Lucide Icons (`lucide-react`)](https://lucide.dev)** — ISC
- **[Tabler Icons (`@tabler/icons-react`)](https://tabler.io/icons)** — MIT
- **[Sonner](https://sonner.emilkowal.ski)** — MIT
- **[cmdk](https://cmdk.paco.me)** — MIT
- **[class-variance-authority](https://cva.style)** — Apache-2.0
- **[clsx](https://github.com/lukeed/clsx)** — MIT
- **[tailwind-merge](https://github.com/dcastil/tailwind-merge)** — MIT

---

## Trademarks & Non-Affiliation Disclaimer

Halcyon is an independent, fan-made desktop utility and is **not** affiliated with, endorsed by, sponsored by, or officially connected to:
- **COGNOSPHERE PTE. LTD. / HoYoverse** (*Genshin Impact*, *Honkai: Star Rail*, *Zenless Zone Zero*, *HoYoLAB*)
- **Hypergryph / GRYPHLINE** (*Arknights*, *Arknights: Endfield*, *SKPort*)
- **Yostar Limited** (*Arknights Global / JP / KR*, *Yostar Passport*)
- **SHIFT UP Corp. / Level Infinite** (*Goddess of Victory: NIKKE*, *BlaBlaLink*)
- **B.I.A.V. Studio** (*Morimens*)
- **Discord Inc.**

All game titles, characters, artwork, logos, and trademarks are the property of their respective owners. Use automation tools responsibly and at your own discretion in accordance with each game's Terms of Service.
