#!/usr/bin/env node
// Halcyon repo invariants: mechanical rules that used to live as prose in
// `.agents/rules/`. Runs in well under a second, no dependencies.
//
//   node scripts/check-invariants.mjs            check this repo
//   node scripts/check-invariants.mjs --root DIR check another checkout (used to self-test)
//
// Exit 1 on any violation. Every exception lives in ALLOW or BASELINE below and must
// carry a reason. Do not add entries to get a change through: fix the code instead,
// or ask the owner first.

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, relative, sep, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const started = performance.now();
const rootArg = process.argv.indexOf("--root");
const ROOT = rootArg > -1
  ? resolve(process.argv[rootArg + 1])
  : resolve(dirname(fileURLToPath(import.meta.url)), "..");

/* ---------------------------------------------------------------------------------
   Exceptions. `contains` narrows an entry to lines holding that text; `fn` narrows a
   Rust entry to one function. An entry that no longer matches anything fails too, so
   this list can only shrink.
--------------------------------------------------------------------------------- */
const ALLOW = [
  { rule: "no-sparkle", file: "src/components/AboutHalcyonSection.tsx",
    why: "Canvas starfield glyph set (·, ∘, +, ✦), not UI chrome" },
  { rule: "no-sparkle", file: "src/components/HubViews.tsx",
    why: "ASCII starfield backdrop block" },
  { rule: "no-sparkle", file: "src/components/NotificationTray.tsx",
    why: "\"All quiet\" ASCII horizon backdrop" },
  { rule: "no-sparkle", file: "src/lib/utils.ts",
    why: "Per-game ASCII ornament strings (glyph art, not chrome)" },
  { rule: "stark-color", file: "src/components/BrailleArtCanvas.tsx", contains: "rgba(0, 0, 0, 1)",
    why: "Canvas alpha-mask gradient stop (never painted as a colour)" },
  { rule: "stark-color", file: "src/lib/routineIcons.tsx", contains: "linear-gradient(to top, #000",
    why: "HSV colour picker needs true black/white value and saturation gradients" },
  { rule: "stark-color", file: "src/components/IntegrationsCards.tsx", contains: "bg-[#5865f2]",
    why: "Discord message preview reproduces Discord's own APP badge" },
];

// Ratchet: today's count of hardcoded `C:\Automation` per file. A file may go down,
// never up; files not listed allow zero. Lower a number when you remove one.
const WORKSPACE_ROOT_FREE = new Set([
  "src-tauri/src/setup_manager.rs", // defines LEGACY_WORKSPACE_ROOT and the legacy detection
  "src-tauri/src/installer.rs",     // legacy workspace migration
]);
const BASELINE = {
  "workspace-root": {},
};

/* ---------------------------------------------------------------------------------
   Rules
--------------------------------------------------------------------------------- */
const RULES = {
  "secret-field": {
    hint: "Use <SecretField> (src/components/SecretField.tsx) for webhook URLs, cookies and tokens, never a bare password input.",
  },
  "stark-color": {
    hint: "Use Cozy Dark tokens from src/index.css (var(--text-primary), var(--bg-canvas), ...). Translucent overlays like bg-white/[0.06] are fine.",
  },
  "no-sparkle": {
    hint: "No sparkle glyphs (✦ ✧ ✨) in UI. Use quiet sentence case or a drawn icon.",
  },
  "flex-centering": {
    hint: "Never combine my-auto with negative top margins (-mt-*); balance with bottom padding (pb-*) instead.",
  },
  "no-chrono": {
    hint: "Keep chrono out of src-tauri/Cargo.toml: pure-std civil-date math for RFC-3339, kernel32 GetLocalTime for local time.",
  },
  "workspace-root": {
    hint: "Resolve the workspace with setup_manager::workspace_root() (or LEGACY_WORKSPACE_ROOT for legacy detection), never a literal C:\\Automation.",
  },
  "elevated-schtasks": {
    hint: "Run Register-/Unregister-ScheduledTask through crate::bot_config::run_elevated_powershell so non-admin runs get a UAC prompt instead of 0x80070005.",
  },
  "site-no-mojibake": {
    hint: "Fix double-encoded UTF-8 mojibake or BOM in site/ or site-v2/ (never write UTF-8 files with PowerShell 5.1 Get-Content/Set-Content).",
  },
  "site-assets-exist": {
    hint: "Every ./assets/... image path referenced in site/ or site-v2/ must exist in docs/assets/.",
  },
  "site-no-slop": {
    hint: "Keep site/ and site-v2/ free of transition-all, LampStage aura wrappers, .orbit-cta-wrap, SparklesIcon/sparkle glyphs, and hardcoded Discord dark hexes outside CSS tokens.",
  },
  "site-no-filler": {
    hint: "Remove useless filler text from site/ and site-v2/ (no '0 MB closed', 'INTERACTIVE PREVIEW', HUD '//' earmarks, instructional meta-copy, raw hex codes in UI text, or redundant filler eyebrows).",
  },
  "site-no-gimmicks": {
    hint: "Keep site/ and site-v2/ free of rejected gimmicks (PullCord / data-pull-cord, ObservatoryWorld3D, Three.js 3D planet imports).",
  },
  "site-footer-wordmark-peek": {
    hint: "Keep the Bayer halcyon wordmark at the very bottom edge of the footer (pb-0), placed AFTER the Back-to-top colophon with data-wordmark-peek=\"true\" so it stays intentionally half cut off / peeking.",
  },
  "site-required-elements": {
    hint: "Keep site-v2/ wired with GlobalAsciiAurora (>=16 ASCII symbols), moving 9-game GamesShowcase, 5 separate feature chapters (routines/pity/updates/discord/graphics) without 4am clocks or section borders, above-the-fold HeroAppShowcase, and high-res Bayer ringed planet (data-planet-style=\"bayer-hd\").",
  },
};

const PASSWORD_INPUT = /\btype\s*[=:]\s*\{?\s*["'`]password["'`]/;
const STARK_HEX = /#(?:fff|ffffff|000|000000)(?![0-9a-f])/i;
const STARK_RGB = /rgba?\(\s*(?:255\s*,\s*255\s*,\s*255|0\s*,\s*0\s*,\s*0)\s*(?:,\s*1(?:\.0+)?\s*)?\)/i;
const STARK_TW = /(?<![\w-])(?:[\w-]+:)*(?:bg|text|border(?:-[trblxy])?|ring|fill|stroke|from|via|to|outline|divide|decoration|caret|accent|shadow)-(?:white|black)(?![\w/-])/;
const SPARKLE = /[✦✧✨]/u;
const MY_AUTO = /(?<![\w-])my-auto(?![\w-])/;
const NEG_MT = /(?<![\w-])(?:[\w-]+:)*-mt-/;
const AUTOMATION = /C:(?:\\\\|\\|\/)+Automation\b/i;
const SCHTASK = /\b(?:Un)?[Rr]egister-ScheduledTask\b/;
const RUST_FN = /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:const\s+)?(?:async\s+)?(?:unsafe\s+)?(?:extern\s+"[^"]*"\s+)?fn\s+([A-Za-z_]\w*)/;

/* ---------------------------------------------------------------------------------
   Plumbing
--------------------------------------------------------------------------------- */
const SKIP_DIRS = new Set(["node_modules", "target", "dist", ".git", "gen"]);

function walk(dir, exts, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, exts, out);
    else if (exts.some((e) => entry.name.endsWith(e))) out.push(full);
  }
  return out;
}

const rel = (abs) => relative(ROOT, abs).split(sep).join("/");
const read = (abs) => readFileSync(abs, "utf8").split(/\r?\n/);

// Blank out comments so prose that mentions a forbidden thing doesn't trip a rule.
// Rough but deterministic: handles //, /* */ and // inside "https://" style strings.
function codeLines(lines) {
  let inBlock = false;
  return lines.map((line) => {
    let out = "";
    let i = 0;
    while (i < line.length) {
      if (inBlock) {
        const end = line.indexOf("*/", i);
        if (end === -1) { i = line.length; break; }
        inBlock = false; i = end + 2; continue;
      }
      const lc = line.indexOf("//", i);
      const bc = line.indexOf("/*", i);
      const lineComment = lc !== -1 && line[lc - 1] !== ":" ? lc : -1;
      const next = [lineComment, bc].filter((n) => n !== -1).sort((a, b) => a - b)[0];
      if (next === undefined) { out += line.slice(i); break; }
      out += line.slice(i, next);
      if (next === lineComment) break;
      inBlock = true; i = next + 2;
    }
    return out;
  });
}

const violations = [];
const allowHits = new Set();

function allowed(rule, file, text, fn) {
  const idx = ALLOW.findIndex((a) =>
    a.rule === rule && a.file === file &&
    (!a.contains || text.includes(a.contains)) &&
    (!a.fn || a.fn === fn));
  if (idx > -1) allowHits.add(idx);
  return idx > -1;
}

function report(rule, file, line, text, fn) {
  if (allowed(rule, file, text, fn)) return;
  violations.push({ rule, file, line, text: text.trim().slice(0, 140) });
}

/* ---------------------------------------------------------------------------------
   Frontend (src/)
--------------------------------------------------------------------------------- */
for (const abs of walk(join(ROOT, "src"), [".ts", ".tsx", ".js", ".jsx", ".css"])) {
  const file = rel(abs);
  const raw = read(abs);
  const code = codeLines(raw);
  const isCss = file.endsWith(".css");
  code.forEach((line, i) => {
    const n = i + 1;
    if (!isCss && file !== "src/components/SecretField.tsx" && PASSWORD_INPUT.test(line))
      report("secret-field", file, n, raw[i]);
    if (STARK_HEX.test(line) || STARK_RGB.test(line) || (!isCss && STARK_TW.test(line)))
      report("stark-color", file, n, raw[i]);
    if (SPARKLE.test(line)) report("no-sparkle", file, n, raw[i]);
    if (MY_AUTO.test(line) && NEG_MT.test(line)) report("flex-centering", file, n, raw[i]);
  });
}

/* ---------------------------------------------------------------------------------
   Websites (site/ and site-v2/)
--------------------------------------------------------------------------------- */
const SITE_MOJIBAKE = /\u00C3[\u0080-\u00BF]|\u00C2[\u0080-\u00BF]|\u00E2[\u0080-\u00BF]{2}/;
const SITE_ASSET_REF = /\.\/assets\/([A-Za-z0-9._-]+)/g;
const SITE_TRANSITION_ALL = /\btransition-all\b|transition\s*:\s*all\b/;
const SITE_SLOP = /\b(?:LampStage|orbit-cta-wrap|SparklesIcon)\b/;
const SITE_DISCORD_DARK_HEX = /#(?:1e1f22|2b2d31)\b/i;
const SITE_FILLER =
  /\b0\s*MB\s*closed\b|\bINTERACTIVE PREVIEW\b|\bLIVE PREVIEW\b|["'`][^"'`\n]*\b(?:\d{2}(?::\d{2})?|DAWN)\s*\/\/\s*[A-Z]{3,}|Local-first Windows automation hub|Overnight schedule|\bLive telemetry\b|\bLive features\b|\bHardware footprint\b|\bRuntime memory profile\b|Pick any world to inspect|Inspect the live desktop interface|Hover any card/i;
const SITE_RAW_HEX_UI = />\s*\{[^}\n]*\.accent\s*\}\s*</;
const SITE_GIMMICKS =
  /\bPullCord\w*\b|data-pull-cord|pull-cord-handle|Pull cord for|\bObservatoryWorld3D\b|from\s+["']three["']/i;

for (const siteRoot of ["site", "site-v2"]) {
  const srcDir = join(ROOT, siteRoot, "src");
  const htmlPath = join(ROOT, siteRoot, "index.html");
  const siteFiles = [
    ...walk(srcDir, [".ts", ".tsx", ".js", ".jsx", ".css"]),
    ...(existsSync(htmlPath) ? [htmlPath] : []),
  ];
  for (const abs of siteFiles) {
    const file = rel(abs);
    if (file.endsWith("RoutineSlice.legacy.tsx")) continue;
    const rawStr = readFileSync(abs, "utf8");
    if (rawStr.startsWith("\uFEFF")) {
      report("site-no-mojibake", file, 1, "UTF-8 BOM detected at start of file");
    }
    const raw = rawStr.split(/\r?\n/);
    const code = file.endsWith(".html") ? raw : codeLines(raw);
    const isCss = file.endsWith(".css");
    code.forEach((line, i) => {
      const n = i + 1;
      if (SITE_MOJIBAKE.test(raw[i])) report("site-no-mojibake", file, n, raw[i]);
      if (SITE_TRANSITION_ALL.test(line) || SITE_SLOP.test(line) || SPARKLE.test(line)) {
        report("site-no-slop", file, n, raw[i]);
      }
      if (!isCss && SITE_DISCORD_DARK_HEX.test(line)) {
        report("site-no-slop", file, n, raw[i]);
      }
      if (!isCss && (SITE_FILLER.test(line) || SITE_RAW_HEX_UI.test(line))) {
        report("site-no-filler", file, n, raw[i]);
      }
      if (SITE_GIMMICKS.test(line)) {
        report("site-no-gimmicks", file, n, raw[i]);
      }
      for (const m of line.matchAll(SITE_ASSET_REF)) {
        const assetPath = join(ROOT, "docs", "assets", m[1]);
        if (!existsSync(assetPath)) {
          report("site-assets-exist", file, n, `Missing docs/assets/${m[1]}`);
        }
      }
    });
  }
}

// Structural regressions for site-v2: bottom-peeking wordmark + moving 9-game carousel + Hero app showcase
const v2FooterPath = join(ROOT, "site-v2", "src", "components", "DownloadFinale.tsx");
if (existsSync(v2FooterPath)) {
  const footerSrc = readFileSync(v2FooterPath, "utf8");
  const colophonIdx = footerSrc.indexOf('data-footer-colophon="true"');
  const peekIdx = footerSrc.indexOf('data-wordmark-peek="true"');
  const canvasIdx = footerSrc.indexOf('id="v2-footer-wordmark-canvas"');
  const hasFlushFloor = /<footer[^>]*\bpb-0\b/.test(footerSrc);
  if (colophonIdx === -1 || peekIdx === -1 || canvasIdx === -1 || peekIdx < colophonIdx || !hasFlushFloor) {
    report(
      "site-footer-wordmark-peek",
      "site-v2/src/components/DownloadFinale.tsx",
      1,
      "Footer wordmark must sit AFTER data-footer-colophon inside a pb-0 footer with data-wordmark-peek=\"true\""
    );
  }
  if (!footerSrc.includes('data-planet-style="bayer-hd"')) {
    report(
      "site-required-elements",
      "site-v2/src/components/DownloadFinale.tsx",
      1,
      "Rising planet canvas must render high-resolution Bayer 8x8 dither (data-planet-style=\"bayer-hd\")"
    );
  }
}

const v2AppPath = join(ROOT, "site-v2", "src", "AppV2.tsx");
if (existsSync(v2AppPath)) {
  const appSrc = readFileSync(v2AppPath, "utf8");
  if (!appSrc.includes("GamesShowcase")) {
    report(
      "site-required-elements",
      "site-v2/src/AppV2.tsx",
      1,
      "site-v2/src/AppV2.tsx must render GamesShowcase (moving 9-game marquee)"
    );
  }
  if (!appSrc.includes("GlobalAsciiAurora")) {
    report(
      "site-required-elements",
      "site-v2/src/AppV2.tsx",
      1,
      "site-v2/src/AppV2.tsx must render GlobalAsciiAurora across the entire site"
    );
  }
  if (!appSrc.includes("OvernightChapters")) {
    report(
      "site-required-elements",
      "site-v2/src/AppV2.tsx",
      1,
      "site-v2/src/AppV2.tsx must render separate OvernightChapters sections"
    );
  }
}

const v2HeroPath = join(ROOT, "site-v2", "src", "components", "ObservatoryHero.tsx");
if (existsSync(v2HeroPath)) {
  const heroSrc = readFileSync(v2HeroPath, "utf8");
  if (!heroSrc.includes("HeroAppShowcase")) {
    report(
      "site-required-elements",
      "site-v2/src/components/ObservatoryHero.tsx",
      1,
      "site-v2/src/components/ObservatoryHero.tsx must render HeroAppShowcase above the fold"
    );
  }
}

// Keep all 5 separate feature sections, zero 4am section clocks, and zero horizontal section divider borders in site-v2
const v2ChaptersPath = join(ROOT, "site-v2", "src", "components", "OvernightChapters.tsx");
if (existsSync(v2ChaptersPath)) {
  const chSrc = readFileSync(v2ChaptersPath, "utf8");
  for (const id of ["routines", "pity", "updates", "discord", "graphics"]) {
    if (!chSrc.includes(`id="${id}"`)) {
      report(
        "site-required-elements",
        "site-v2/src/components/OvernightChapters.tsx",
        1,
        `Missing separate feature section id="${id}" in OvernightChapters.tsx`
      );
    }
  }
  if (/4:00\s*AM|>\s*04:(?:00|04|08|12)\s*</i.test(chSrc)) {
    report(
      "site-no-filler",
      "site-v2/src/components/OvernightChapters.tsx",
      1,
      "Removed 4:00 AM / 04:00 clock headings must not reappear in OvernightChapters.tsx"
    );
  }
}

for (const v2SecFile of [
  "site-v2/src/components/ObservatoryHero.tsx",
  "site-v2/src/components/OvernightChapters.tsx",
  "site-v2/src/components/HubAndLedgerChapter.tsx",
  "site-v2/src/components/DownloadFinale.tsx",
]) {
  const absSec = join(ROOT, v2SecFile);
  if (!existsSync(absSec)) continue;
  const src = readFileSync(absSec, "utf8");
  if (/<section\b[^>]*\bborder-(?:t|b|y)\b/.test(src)) {
    report(
      "site-required-elements",
      v2SecFile,
      1,
      "Section-level horizontal divider borders (<section className=\"...border-t/b/y...\">) are disallowed; let the aurora flow cleanly"
    );
  }
}

const v2AuroraPath = join(ROOT, "site-v2", "src", "components", "GlobalAsciiAurora.tsx");
if (existsSync(v2AuroraPath)) {
  const auroraSrc = readFileSync(v2AuroraPath, "utf8");
  const glyphMatch = auroraSrc.match(/const\s+GLYPHS\s*=\s*\[([\s\S]*?)\]\s*as\s+const/);
  const glyphCount = glyphMatch ? (glyphMatch[1].match(/"[^"]+"/g) || []).length : 0;
  if (glyphCount < 16) {
    report(
      "site-required-elements",
      "site-v2/src/components/GlobalAsciiAurora.tsx",
      1,
      `GlobalAsciiAurora GLYPHS ramp must have >= 16 variable ASCII symbols (found ${glyphCount})`
    );
  }
  if (/preserveDrawingBuffer\s*:\s*true/.test(auroraSrc)) {
    report(
      "site-no-slop",
      "site-v2/src/components/GlobalAsciiAurora.tsx",
      1,
      "Do not enable preserveDrawingBuffer: true on the fixed WebGL2 aurora (forces full framebuffer copies every frame)"
    );
  }
}

const scrollRevealPath = join(ROOT, "site", "src", "components", "ui", "ScrollReveal.tsx");
if (existsSync(scrollRevealPath)) {
  const srSrc = readFileSync(scrollRevealPath, "utf8");
  if (/filter\s*:\s*["']blur\(/.test(srSrc)) {
    report(
      "site-no-slop",
      "site/src/components/ui/ScrollReveal.tsx",
      1,
      "Do not animate CSS filter: blur() in ScrollReveal (causes multi-million-pixel GPU raster hitches during scroll)"
    );
  }
}

/* ---------------------------------------------------------------------------------
   Backend (src-tauri/)
--------------------------------------------------------------------------------- */
const cargoToml = join(ROOT, "src-tauri", "Cargo.toml");
if (existsSync(cargoToml)) {
  read(cargoToml).forEach((line, i) => {
    const t = line.replace(/#.*/, "");
    if (/^\s*chrono\s*=/.test(t) || /\[(?:[^\]]*\.)?dependencies\.chrono\]/.test(t) || /package\s*=\s*"chrono"/.test(t))
      report("no-chrono", "src-tauri/Cargo.toml", i + 1, line);
  });
}

const automationCounts = {};
for (const abs of walk(join(ROOT, "src-tauri", "src"), [".rs"])) {
  const file = rel(abs);
  const raw = read(abs);
  const code = codeLines(raw);
  let currentFn = null;
  const fnStarts = [];
  code.forEach((line, i) => {
    const m = RUST_FN.exec(line);
    if (m) { currentFn = m[1]; fnStarts.push(i); }
    if (!WORKSPACE_ROOT_FREE.has(file) && AUTOMATION.test(line)) {
      automationCounts[file] ??= [];
      automationCounts[file].push({ line: i + 1, text: raw[i] });
    }
    if (SCHTASK.test(line)) {
      // The enclosing function (up to the next fn) must hand the script to the helper.
      const start = fnStarts.at(-1) ?? 0;
      let end = code.findIndex((l, j) => j > i && RUST_FN.test(l));
      if (end === -1) end = code.length;
      const body = code.slice(start, end).join("\n");
      if (!body.includes("run_elevated_powershell"))
        report("elevated-schtasks", file, i + 1, raw[i], currentFn);
    }
  });
}

for (const [file, hits] of Object.entries(automationCounts)) {
  const limit = BASELINE["workspace-root"][file] ?? 0;
  if (hits.length > limit) {
    for (const h of hits) violations.push({
      rule: "workspace-root", file, line: h.line,
      text: `${h.text.trim().slice(0, 110)}   (${hits.length} in file, baseline ${limit})`,
    });
  }
}

/* ---------------------------------------------------------------------------------
   Stale exceptions fail too, so allowances get removed with the code they covered.
--------------------------------------------------------------------------------- */
const stale = [];
ALLOW.forEach((a, i) => { if (!allowHits.has(i)) stale.push(`ALLOW ${a.rule} ${a.file}${a.fn ? `::${a.fn}` : ""}${a.contains ? ` ("${a.contains}")` : ""}`); });
for (const [file, limit] of Object.entries(BASELINE["workspace-root"])) {
  const now = automationCounts[file]?.length ?? 0;
  if (now < limit) stale.push(`BASELINE workspace-root ${file}: ${limit} -> lower it to ${now}`);
}

/* ---------------------------------------------------------------------------------
   Output
--------------------------------------------------------------------------------- */
const ms = Math.round(performance.now() - started);
if (violations.length === 0 && stale.length === 0) {
  console.log(`invariants: ${Object.keys(RULES).length} rules passed (${ms} ms)`);
  process.exit(0);
}

const byRule = {};
for (const v of violations) (byRule[v.rule] ??= []).push(v);
for (const [rule, list] of Object.entries(byRule)) {
  console.error(`\n✗ ${rule} (${list.length})\n  ${RULES[rule].hint}`);
  for (const v of list) console.error(`  ${v.file}:${v.line}  ${v.text}`);
}
if (stale.length) {
  console.error(`\n✗ stale exceptions in scripts/check-invariants.mjs (${stale.length}): remove or tighten them`);
  for (const s of stale) console.error(`  ${s}`);
}
console.error(`\ninvariants: ${violations.length} violation(s), ${stale.length} stale exception(s) (${ms} ms)`);
process.exit(1);
