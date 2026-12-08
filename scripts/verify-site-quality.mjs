#!/usr/bin/env node
/**
 * Halcyon Automated Site Craft, Anti-Filler, Marquee, Peeking-Wordmark & Visual Quality Gate
 *
 * Ensures the site never regresses into useless filler text, duplicate bot labels,
 * missing moving 9-game marquee, tacky gimmicks (pull-cord / 3D sphere), un-cropped
 * footer wordmarks moved above the colophon, nested card-in-card slop, broken Tailwind
 * @source utilities, clipped mobile/iPad chrome, mojibake, or shaded pill mismatches.
 *
 * Usage:
 *   node scripts/verify-site-quality.mjs [--url http://127.0.0.1:4174/] [--out <dir>] [--v2]
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

function argVal(flag, fallback) {
  const i = process.argv.indexOf(flag);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const TARGET_URL = argVal("--url", "http://127.0.0.1:4174/");
const OUT_DIR = argVal("--out", "");
const EXPECT_V2 = process.argv.includes("--v2") || TARGET_URL.includes(":4174");
const CDP_PORT = 9374;

const CHROME_CANDIDATES = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
];

const chromeExe = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!chromeExe) {
  console.error("FAIL: Could not locate Chrome or Edge executable for browser verification.");
  process.exit(1);
}

if (OUT_DIR) fs.mkdirSync(OUT_DIR, { recursive: true });
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "halcyon-site-qa-"));

const chrome = spawn(
  chromeExe,
  [
    "--headless=new",
    "--hide-scrollbars",
    "--enable-webgl",
    "--ignore-gpu-blocklist",
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${userDataDir}`,
    "about:blank",
  ],
  { stdio: "ignore" }
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const assert = (cond, msg) => {
  if (!cond) failures.push(msg);
};

async function main() {
  let wsUrl;
  for (let i = 0; i < 45; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
      const page = list.find((t) => t.type === "page");
      if (page?.webSocketDebuggerUrl) {
        wsUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {}
    await sleep(150);
  }
  if (!wsUrl) throw new Error("CDP browser did not start in time");

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });

  let seq = 0;
  const pending = new Map();
  const consoleErrors = [];

  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.method === "Runtime.exceptionThrown") {
      consoleErrors.push(msg.params?.exceptionDetails?.text || "Runtime exception");
    }
    if (msg.method === "Log.entryAdded" && msg.params?.entry?.level === "error") {
      consoleErrors.push(msg.params.entry.text);
    }
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) {
        p.reject(new Error(msg.error.message));
      } else {
        p.resolve(msg.result);
      }
    }
  };

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  const evalJs = async (expression) => {
    const r = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    }
    return r.result?.value;
  };

  const setViewport = async (width, height, mobile = false) => {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: mobile ? 2 : 1.5,
      mobile,
    });
    await sleep(250);
  };

  const shot = async (name) => {
    if (!OUT_DIR) return;
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(OUT_DIR, name), Buffer.from(data, "base64"));
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");

  const report = { url: TARGET_URL, mode: EXPECT_V2 ? "v2-architectural" : "standard" };

  // ==================== 1. DESKTOP 1440x900 (DARK) ====================
  await setViewport(1440, 900, false);
  await send("Page.navigate", { url: TARGET_URL });
  await sleep(2200);
  await evalJs("document.fonts.ready");
  await sleep(500);

  const d1440 = await evalJs(`(() => {
    const loadedFonts = [];
    for (const f of document.fonts) {
      if (f.status === "loaded" && !loadedFonts.includes(f.family)) loadedFonts.push(f.family);
    }
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    const brokenImgs = Array.from(document.querySelectorAll("img"))
      .filter((i) => i.complete && i.naturalWidth === 0)
      .map((i) => i.src);
    const bodyText = document.body.innerText || "";
    const mojibakeHits = bodyText.match(/[\\u00C3][\\u0080-\\u00BF]|[\\u00C2][\\u0080-\\u00BF]|[\\u00E2][\\u0080-\\u00BF]{2}/g) || [];

    // Anti-filler copy audit across live rendered text
    const fillerPatterns = [
      /\\b0\\s*MB\\s*closed\\b/i,
      /\\bINTERACTIVE PREVIEW\\b/i,
      /\\bLIVE PREVIEW\\b/i,
      /\\b(?:\\d{2}(?::\\d{2})?|DAWN)\\s*\\/\\/\\s*[A-Z]{3,}/,
      /#[0-9A-Fa-f]{6}\\b/,
      /Local-first Windows automation hub/i,
      /Overnight schedule/i,
      /\\bLive telemetry\\b/i,
      /\\bLive features\\b/i,
      /\\bHardware footprint\\b/i,
      /\\bRuntime memory profile\\b/i,
      /Pick any world to inspect/i,
      /Inspect the live desktop interface/i,
      /Hover any card/i,
      /Pull cord for/i,
    ];
    const fillerHits = [];
    for (const rx of fillerPatterns) {
      const m = bodyText.match(rx);
      if (m) fillerHits.push(m[0]);
    }

    // Check zero tacky gimmicks (no pull-cord)
    const pullCordCount = document.querySelectorAll('[data-pull-cord], .pull-cord-handle').length;

    // Check segmented pills have zero inset gloss bevels
    const segPills = Array.from(document.querySelectorAll('[role="tablist"] span.absolute, [role="radiogroup"] span.absolute'));
    const shadedPills = segPills.filter((el) => {
      const bs = getComputedStyle(el).boxShadow;
      return bs && bs !== "none" && bs.includes("inset");
    }).length;

    // Check zero nested outer card-in-card wrappers around interactive slices in separate feature sections
    const chapterSlices = Array.from(document.querySelectorAll("#routines .app-slice, #pity .app-slice, #updates .app-slice, #discord .app-slice, #graphics .app-slice"));
    const nestedSliceBoxes = chapterSlices.filter((slice) => {
      let cur = slice.parentElement;
      while (cur && !["routines", "pity", "updates", "discord", "graphics"].includes(cur.id)) {
        const cs = getComputedStyle(cur);
        const bw = parseFloat(cs.borderTopWidth) + parseFloat(cs.borderRightWidth) + parseFloat(cs.borderBottomWidth) + parseFloat(cs.borderLeftWidth);
        const rad = parseFloat(cs.borderTopLeftRadius);
        if (bw >= 3.5 && rad >= 8) return true;
        cur = cur.parentElement;
      }
      return false;
    }).length;

    // Check zero horizontal section divider lines on sections (keep only footer's top seam)
    const sectionDividerHits = ["top", "games", "routines", "pity", "updates", "discord", "graphics", "specs", "faq", "download"]
      .filter((id) => {
        const el = document.getElementById(id);
        if (!el) return false;
        const cs = getComputedStyle(el);
        return (parseFloat(cs.borderTopWidth) || 0) > 0 || (parseFloat(cs.borderBottomWidth) || 0) > 0;
      });

    // Check zero 4am / 04:00 page title, marketing headings, FAQ questions, nav items, or footer explore links
    const headingAndChromeText = [
      document.title || "",
      ...Array.from(document.querySelectorAll("header, footer, h1, h2, h3, #faq button")).map(
        (el) => el.innerText || ""
      ),
    ].join(" ");
    const fourAmHits = headingAndChromeText.match(/\\b(?:4:00\\s*AM|04:(?:00|04|08|12))\\b/gi) || [];

    // Check moving 9-game marquee cards have zero image overlay badges & zero duplicate bot names
    const firstMarqueeSet = document.querySelector("#games .marquee-gallery > div > div:first-child");
    const marqueeCards = firstMarqueeSet ? Array.from(firstMarqueeSet.querySelectorAll("a")) : [];
    const marqueeImageOverlayCount = marqueeCards.reduce((sum, card) => {
      const artFrame = card.querySelector("img")?.parentElement;
      return sum + (artFrame ? artFrame.querySelectorAll("span").length : 0);
    }, 0);
    const botNames = ["BetterGI", "March 7th Assistant", "March7thAssistant", "OneDragon", "MaaEnd", "NIKKEAutoScript", "MaaFgo"];
    const duplicateBotCards = [];
    for (const card of marqueeCards) {
      const txt = card.innerText || "";
      for (const bot of botNames) {
        const escaped = bot.replace(/[.*+?^$()|[\\]\\\\]/g, "\\\\$&");
        const count = (txt.match(new RegExp("\\\\b" + escaped + "\\\\b", "gi")) || []).length;
        if (count > 1) duplicateBotCards.push(bot + " x" + count);
      }
    }

    // Reworked architectural layout + full-site global ASCII aurora telemetry
    const mainEl = document.querySelector("main[data-v2-layout]");
    const globalAurora = document.querySelector('[data-global-aurora="true"]');
    const auroraCanvases = globalAurora ? Array.from(globalAurora.querySelectorAll("canvas")) : [];
    const auroraRect = globalAurora ? globalAurora.getBoundingClientRect() : null;
    const auroraPosition = globalAurora ? getComputedStyle(globalAurora).position : null;
    const heroShowcase = document.querySelector("#top .app-slice");
    const initialChapter = mainEl?.getAttribute("data-scene-chapter") || null;
    const initialProgress = Number(mainEl?.getAttribute("data-scene-progress") || "0");

    // Verify all 5 separate feature sections exist distinctly
    const chapterIds = ["routines", "pity", "updates", "discord", "graphics"];
    const separateChapters = chapterIds.map((id) => {
      const el = document.getElementById(id);
      return { id, present: Boolean(el), height: el ? Math.round(el.getBoundingClientRect().height) : 0 };
    });

    // Anti-regression guard for missing Tailwind @source scanning shared @site/* components
    const hubText = document.querySelector("#hub")?.innerText || "";
    const duplicatedWidgetLabels = /(GenshinGenshin|BetterGIBetterGI|ZZZZZZ|HSRStar Rail|March 7thMarch7th)/.test(hubText);
    const primaryCta = document.querySelector('#top a[href*="releases"], #top a[href*="setup"]');
    const primaryCtaPadRight = primaryCta ? parseFloat(getComputedStyle(primaryCta).paddingRight) || 0 : 0;

    return {
      loadedFonts,
      overflow,
      brokenImgs,
      mojibakeCount: mojibakeHits.length,
      fillerHits,
      pullCordCount,
      shadedPills,
      nestedSliceBoxes,
      sectionDividerHits,
      fourAmHits,
      marqueeCardCount: marqueeCards.length,
      marqueeImageOverlayCount,
      duplicateBotCards,
      hasHeroShowcase: Boolean(heroShowcase),
      scrollHeight: document.documentElement.scrollHeight,
      layoutMode: mainEl?.getAttribute("data-v2-layout") || null,
      globalAurora: auroraRect ? { w: Math.round(auroraRect.width), h: Math.round(auroraRect.height), position: auroraPosition, canvases: auroraCanvases.length } : null,
      initialChapter,
      initialProgress,
      separateChapters,
      duplicatedWidgetLabels,
      primaryCtaPadRight: Math.round(primaryCtaPadRight * 10) / 10,
    };
  })()`);

  report.desktop1440 = d1440;

  assert(d1440.overflow <= 0, `Desktop 1440px horizontal overflow: ${d1440.overflow}px`);
  assert(d1440.brokenImgs.length === 0, `Broken images found: ${d1440.brokenImgs.join(", ")}`);
  assert(d1440.mojibakeCount === 0, `UTF-8 mojibake detected in rendered text (${d1440.mojibakeCount} hits)`);
  assert(d1440.fillerHits.length === 0, `Useless filler text found in rendered page: ${d1440.fillerHits.join(", ")}`);
  assert(d1440.pullCordCount === 0, `Rejected pull-cord gimmick found (${d1440.pullCordCount})`);
  assert(d1440.shadedPills === 0, `Found ${d1440.shadedPills} segmented pills with inset shading`);
  assert(d1440.nestedSliceBoxes === 0, `Found ${d1440.nestedSliceBoxes} nested card wrappers around feature slices`);
  assert(d1440.sectionDividerHits.length === 0, `Section horizontal dividers found on: ${d1440.sectionDividerHits.join(", ")}`);
  assert(d1440.fourAmHits.length === 0, `Removed 4am / 04:00 headings found in chrome/headings: ${d1440.fourAmHits.join(", ")}`);
  assert(d1440.marqueeCardCount === 9, `Expected 9 worlds in moving marquee carousel, got ${d1440.marqueeCardCount}`);
  assert(d1440.marqueeImageOverlayCount === 0, `Expected 0 number/bot badges on Nine Worlds card images, found ${d1440.marqueeImageOverlayCount}`);
  assert(d1440.duplicateBotCards.length === 0, `Duplicate bot names inside game cards: ${d1440.duplicateBotCards.join(", ")}`);
  assert(d1440.hasHeroShowcase, "Real Halcyon app showcase (.app-slice) missing from #top hero");
  assert(!d1440.duplicatedWidgetLabels, "Duplicated responsive labels detected in #hub (likely missing Tailwind @source for @site)");
  assert(d1440.primaryCtaPadRight >= 12, `Hero primary CTA right padding too small (${d1440.primaryCtaPadRight}px)`);
  assert(d1440.loadedFonts.includes("Cabinet Grotesk"), "Fontshare Cabinet Grotesk failed to load");
  assert(d1440.loadedFonts.includes("Satoshi"), "Fontshare Satoshi failed to load");
  assert(d1440.loadedFonts.includes("IBM Plex Mono"), "IBM Plex Mono failed to load");

  await shot("v2_d1440_01_hero.png");

  // Capture close-up crop of the entire 4-row Stamina, resin & sanity card to inspect real-app liquid bars directly
  if (OUT_DIR) {
    const staminaRect = await evalJs(`(() => {
      const spans = Array.from(document.querySelectorAll("#hub span"));
      const label = spans.find((s) => (s.textContent || "").includes("Stamina, resin"));
      const card = label?.closest(".rounded-\\\\[10px\\\\]");
      if (!card) return null;
      const r = card.getBoundingClientRect();
      return { x: Math.max(0, r.left - 10), y: Math.max(0, r.top + window.scrollY - 10), width: r.width + 20, height: r.height + 20 };
    })()`);
    if (staminaRect && staminaRect.width > 40 && staminaRect.height > 40) {
      const { data } = await send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: true,
        clip: { ...staminaRect, scale: 2 },
      });
      fs.writeFileSync(path.join(OUT_DIR, "v2_d1440_01b_stamina_closeup.png"), Buffer.from(data, "base64"));
    }
  }

  if (EXPECT_V2) {
    assert(d1440.layoutMode === "architectural", `Expected data-v2-layout="architectural", got "${d1440.layoutMode}"`);
    assert(
      d1440.globalAurora && d1440.globalAurora.position === "fixed" && d1440.globalAurora.canvases === 1 && d1440.globalAurora.w >= 1200 && d1440.globalAurora.h >= 700,
      `Global single-pass GPU ASCII aurora missing or misconfigured: ${JSON.stringify(d1440.globalAurora)}`
    );
    for (const ch of d1440.separateChapters) {
      assert(ch.present && ch.height >= 320, `Expected separate feature section #${ch.id} (>=320px), got ${JSON.stringify(ch)}`);
    }

    // Live scroll & animation performance benchmark (measures rAF frame pacing + main-thread long tasks)
    const perfStats = await evalJs(`new Promise((resolve) => {
      const longTasks = [];
      let po = null;
      try {
        po = new PerformanceObserver((list) => {
          for (const e of list.getEntries()) longTasks.push(Math.round(e.duration));
        });
        po.observe({ type: "longtask", buffered: false });
      } catch {}

      const deltas = [];
      let last = performance.now();
      const start = last;
      const totalDist = Math.max(1000, document.documentElement.scrollHeight - window.innerHeight);

      function step(now) {
        const dt = now - last;
        if (deltas.length > 0 || dt < 150) deltas.push(dt);
        last = now;
        const elapsed = now - start;
        const frac = Math.min(1, elapsed / 1200);
        window.scrollTo({ top: Math.round(totalDist * frac), behavior: "instant" });
        if (elapsed < 1200) {
          requestAnimationFrame(step);
        } else {
          po?.disconnect();
          window.scrollTo({ top: 0, behavior: "instant" });
          const sorted = [...deltas].sort((a, b) => a - b);
          const avg = deltas.reduce((s, v) => s + v, 0) / Math.max(1, deltas.length);
          const median = sorted[Math.floor(sorted.length * 0.5)] || 0;
          const p90 = sorted[Math.floor(sorted.length * 0.9)] || 0;
          const maxTask = longTasks.length ? Math.max(...longTasks) : 0;
          resolve({
            frames: deltas.length,
            avgFrameMs: Math.round(avg * 10) / 10,
            medianFrameMs: Math.round(median * 10) / 10,
            p90FrameMs: Math.round(p90 * 10) / 10,
            estFps: Math.round((1000 / Math.max(1, median)) * 10) / 10,
            longTaskCount: longTasks.length,
            maxLongTaskMs: maxTask,
          });
        }
      }
      requestAnimationFrame(step);
    })`);
    report.scrollPerf = perfStats;
    assert(
      perfStats.frames >= 18 && perfStats.maxLongTaskMs <= 250,
      `Scroll performance degraded: ${JSON.stringify(perfStats)}`
    );

    // Verify moving 9-game marquee actually animates smoothly when scrolled into view
    await evalJs(`(() => {
      const el = document.querySelector("#games");
      if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 64, behavior: "instant" });
    })()`);
    await sleep(300);
    const txBefore = await evalJs(`getComputedStyle(document.querySelector("#games .marquee-gallery > div")).transform`);
    await sleep(600);
    const txAfter = await evalJs(`getComputedStyle(document.querySelector("#games .marquee-gallery > div")).transform`);
    report.marqueeMotion = { txBefore, txAfter, moved: txBefore !== txAfter };
    assert(txBefore !== txAfter, `Moving 9-game marquee did not advance (transform stayed ${txBefore})`);
    await shot("v2_d1440_02_games_marquee.png");

    // Walk through all 5 separate feature chapters + specs + faq + download & verify scroll progression
    const seenChapters = new Set([d1440.initialChapter, "games"].filter(Boolean));
    const scrollStops = [
      { id: "#routines", offset: -64, shot: "v2_d1440_03_routines.png" },
      { id: "#pity", offset: -64, shot: "v2_d1440_04_pity.png" },
      { id: "#updates", offset: -64, shot: "v2_d1440_05_updates.png" },
      { id: "#discord", offset: -64, shot: "v2_d1440_06_discord.png" },
      { id: "#graphics", offset: -64, shot: "v2_d1440_07_graphics.png" },
      { id: "#specs", offset: -64, shot: "v2_d1440_08_specs_ledger.png" },
      { id: "#faq", offset: -72, shot: "v2_d1440_09_faq.png" },
      { id: "#download", offset: -10, shot: "v2_d1440_10_bayer_planet.png" },
    ];

    for (const stop of scrollStops) {
      await evalJs(`(() => {
        const el = document.querySelector(${JSON.stringify(stop.id)});
        if (!el) return;
        const r = el.getBoundingClientRect();
        const absTop = r.top + window.scrollY;
        window.scrollTo({ top: Math.max(0, absTop + (${stop.offset ?? 0})), behavior: "instant" });
      })()`);
      await sleep(700);
      const ch = await evalJs(`document.querySelector("main[data-v2-layout]")?.getAttribute("data-scene-chapter")`);
      if (ch) seenChapters.add(ch);
      await shot(stop.shot);
    }

    // Scroll to bottom footer & verify ASCII planet + bottom-edge peeking wordmark geometry!
    await evalJs(`window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" })`);
    await sleep(750);
    const footerStats = await evalJs(`(() => {
      const m = document.querySelector("main[data-v2-layout]");
      const hc = document.querySelector("#v2-horizon-canvas");
      const wc = document.querySelector("#v2-footer-wordmark-canvas");
      const footer = document.querySelector("footer");
      const colophon = document.querySelector('[data-footer-colophon="true"]');
      const peekWrap = document.querySelector('[data-wordmark-peek="true"]');
      const fR = footer?.getBoundingClientRect();
      const cR = colophon?.getBoundingClientRect();
      const wR = peekWrap?.getBoundingClientRect();
      return {
        chapter: m?.getAttribute("data-scene-chapter"),
        progress: Number(m?.getAttribute("data-scene-progress") || "0"),
        themeBefore: document.documentElement.dataset.theme,
        horizonCanvasReady: Boolean(hc && hc.width > 20 && hc.height > 20),
        planetStyle: hc?.getAttribute("data-planet-style") || null,
        wordmarkCanvasReady: Boolean(wc && wc.width > 20 && wc.height > 20),
        wordmarkBelowColophon: Boolean(cR && wR && wR.top >= cR.bottom - 4),
        wordmarkFlushBottomPx: fR && wR ? Math.round(Math.abs(fR.bottom - wR.bottom) * 10) / 10 : null,
        wordmarkAspectRatio: wR && wR.width > 0 ? Math.round((wR.height / wR.width) * 1000) / 1000 : null,
      };
    })()`);
    if (footerStats.chapter) seenChapters.add(footerStats.chapter);
    await shot("v2_d1440_11_peeking_footer.png");

    assert(seenChapters.size >= 8, `Expected >=8 distinct scroll chapters, only observed: ${[...seenChapters].join(", ")}`);
    assert(footerStats.progress >= 0.85, `Expected scrollProgress >= 0.85 at footer, got ${footerStats.progress}`);
    assert(footerStats.horizonCanvasReady, "High-res Bayer rising planet horizon canvas (#v2-horizon-canvas) not rendered");
    assert(footerStats.planetStyle === "bayer-hd", `Expected data-planet-style="bayer-hd", got "${footerStats.planetStyle}"`);
    assert(footerStats.wordmarkCanvasReady, "Bayer 8x8 footer wordmark canvas (#v2-footer-wordmark-canvas) not rendered");
    assert(footerStats.wordmarkBelowColophon, "Footer Bayer wordmark moved above colophon — must sit BELOW colophon at the bottom edge");
    assert(
      footerStats.wordmarkFlushBottomPx !== null && footerStats.wordmarkFlushBottomPx <= 2,
      `Footer Bayer wordmark must sit flush at footer bottom edge (gap=${footerStats.wordmarkFlushBottomPx}px)`
    );
    assert(
      footerStats.wordmarkAspectRatio !== null && footerStats.wordmarkAspectRatio <= 0.16,
      `Footer Bayer wordmark height/width ratio too tall (${footerStats.wordmarkAspectRatio}) — must stay intentionally half cut off / peeking`
    );

    // Flip to Light Mode via clean navbar theme toggle & verify DOM + canvases
    const toggleClicked = await evalJs(`(() => {
      const btn = document.querySelector('header button[title*="Switch to light"]');
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    assert(toggleClicked, "Navbar light-mode theme toggle button not found");
    await sleep(950);
    const themeAfter = await evalJs(`document.documentElement.dataset.theme`);
    report.footerAndTheme = { ...footerStats, themeAfter, seenChapters: [...seenChapters] };
    assert(themeAfter === "light", `Navbar theme toggle failed to flip to light (got ${themeAfter})`);

    // Capture Light Mode key shots
    await shot("v2_l1440_04_peeking_footer.png");
    await evalJs(`(() => {
      const el = document.querySelector("#download");
      if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 20, behavior: "instant" });
    })()`);
    await sleep(650);
    await shot("v2_l1440_03_ascii_planet.png");
    await evalJs(`(() => {
      const el = document.querySelector("#specs");
      if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 64, behavior: "instant" });
    })()`);
    await sleep(650);
    await shot("v2_l1440_06_specs.png");
    await evalJs(`(() => {
      const el = document.querySelector("#games");
      if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 64, behavior: "instant" });
    })()`);
    await sleep(650);
    await shot("v2_l1440_02_games_marquee.png");
    await evalJs(`(() => {
      const el = document.querySelector("#routines");
      if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 64, behavior: "instant" });
    })()`);
    await sleep(650);
    await shot("v2_l1440_05_routines.png");
    await evalJs(`window.scrollTo({ top: 0, behavior: "instant" })`);
    await sleep(750);
    await shot("v2_l1440_01_hero.png");

    // Flip back to Dark via navbar toggle
    await evalJs(`document.querySelector('header button[title*="Switch to dark"]')?.click()`);
    await sleep(950);
  }

  // ==================== 2. IPAD LANDSCAPE 1024x768 (DARK) ====================
  await setViewport(1024, 768, false);
  await evalJs(`window.scrollTo({ top: 0, behavior: "instant" })`);
  await sleep(650);
  await shot("v2_ipad1024_01_hero.png");

  await evalJs(`(() => {
    const el = document.querySelector("#routines");
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 64, behavior: "instant" });
  })()`);
  await sleep(650);
  const ipadMetrics = await evalJs(`(() => {
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    const desktopHeader = Array.from(document.querySelectorAll("header")).find((h) => getComputedStyle(h).display !== "none");
    const navCta = desktopHeader?.querySelector('[data-nav-download="true"], a[href*="releases"], a[href*="setup"]');
    const pR = desktopHeader?.getBoundingClientRect();
    const cR = navCta?.getBoundingClientRect();
    return {
      overflow,
      ctaRightInset: pR && cR ? Math.round((pR.right - cR.right) * 10) / 10 : null,
      ctaTopInset: pR && cR ? Math.round((cR.top - pR.top) * 10) / 10 : null,
    };
  })()`);
  report.ipad1024 = ipadMetrics;
  assert(ipadMetrics.overflow <= 0, `iPad 1024px horizontal overflow: ${ipadMetrics.overflow}px`);
  assert(
    ipadMetrics.ctaRightInset !== null && ipadMetrics.ctaRightInset >= 6,
    `iPad 1024px navbar Download CTA right inset too tight/clipped: ${ipadMetrics.ctaRightInset}px`
  );
  await shot("v2_ipad1024_02_routines.png");

  await evalJs(`(() => {
    const el = document.querySelector("#games");
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 64, behavior: "instant" });
  })()`);
  await sleep(650);
  await shot("v2_ipad1024_03_games.png");

  await evalJs(`(() => {
    const el = document.querySelector("#download");
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 10, behavior: "instant" });
  })()`);
  await sleep(650);
  await shot("v2_ipad1024_04_download.png");

  // ==================== 3. MOBILE 390x844 (DARK) ====================
  await setViewport(390, 844, true);
  await evalJs(`window.scrollTo({ top: 0, behavior: "instant" })`);
  await sleep(700);
  await shot("v2_m390_01_hero.png");

  const mobileMetrics = await evalJs(`(() => {
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    return { overflow };
  })()`);
  report.mobile390 = mobileMetrics;
  assert(mobileMetrics.overflow <= 0, `Mobile 390px horizontal overflow: ${mobileMetrics.overflow}px`);

  await evalJs(`(() => {
    const el = document.querySelector("#games");
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 60, behavior: "instant" });
  })()`);
  await sleep(650);
  await shot("v2_m390_02_games.png");

  await evalJs(`(() => {
    const el = document.querySelector("#routines");
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 60, behavior: "instant" });
  })()`);
  await sleep(650);
  await shot("v2_m390_03_routines.png");

  await evalJs(`(() => {
    const el = document.querySelector("#download");
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 56, behavior: "instant" });
  })()`);
  await sleep(650);
  await shot("v2_m390_04_download.png");

  await evalJs(`window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" })`);
  await sleep(650);
  await shot("v2_m390_05_footer.png");

  assert(consoleErrors.length === 0, `Console/runtime errors: ${consoleErrors.join(" | ")}`);
  report.consoleErrors = consoleErrors;
  report.failures = failures;

  console.log(JSON.stringify(report, null, 2));

  ws.close();
  chrome.kill();
  await sleep(300);
  try {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  } catch {}

  if (failures.length > 0) {
    console.error(`\nverify-site-quality FAILED (${failures.length} failure(s)):`);
    for (const f of failures) console.error(`  ✗ ${f}`);
    process.exit(1);
  }
  console.log("\nverify-site-quality PASSED: all anti-filler, marquee, peeking-wordmark, layout, and contrast gates passed.");
}

main().catch((err) => {
  console.error(err);
  chrome.kill();
  process.exit(1);
});
