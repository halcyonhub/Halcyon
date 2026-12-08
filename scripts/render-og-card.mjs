#!/usr/bin/env node
/**
 * Renders Halcyon's 1200x630 Discord / Open Graph embed card using Halcyon v2's
 * exact Obsidian-Midnight palette, rotated-FBM 20-glyph ASCII aurora, and
 * 3px HD Bayer 8x8 ringed planet with Cassini & Encke divisions.
 *
 * Usage:
 *   node scripts/render-og-card.mjs [--out path/to/og-card.png]
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const outFlagIdx = args.indexOf("--out");
const OUT_PATH =
  outFlagIdx >= 0 && args[outFlagIdx + 1]
    ? path.resolve(args[outFlagIdx + 1])
    : path.resolve(ROOT, "docs", "assets", "og-card.png");

const CHROME_CANDIDATES = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
];
const chromeExe = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!chromeExe) {
  console.error("FAIL: Could not locate Chrome or Edge executable.");
  process.exit(1);
}

const GAME_ICONS = [
  { id: "genshin", file: "icon-genshin.jpg", zoom: true },
  { id: "hsr", file: "icon-hsr.jpg", zoom: true },
  { id: "zzz", file: "icon-zzz.jpg", zoom: true },
  { id: "endfield", file: "icon-endfield.jpg", zoom: false },
  { id: "arknights", file: "icon-arknights.jpg", zoom: false },
  { id: "wuwa", file: "icon-wuwa.jpg", zoom: false },
  { id: "nikke", file: "icon-nikke.jpg", zoom: false },
  { id: "morimens", file: "icon-morimens.jpg", zoom: false },
  { id: "fgo", file: "icon-fgo.jpg", zoom: false },
].map((item) => {
  const full = path.resolve(ROOT, "docs", "assets", item.file);
  const b64 = fs.readFileSync(full).toString("base64");
  return { ...item, dataUri: `data:image/jpeg;base64,${b64}` };
});

const HALCYON_MARK_DIM_PATH =
  "M40 6h1v1h-1zM42 6h1v1h-1zM44 6h1v1h-1zM46 6h1v1h-1zM32 8h1v1h-1zM34 8h1v1h-1zM36 8h3v1h-3zM40 8h1v1h-1zM42 8h1v1h-1zM44 8h1v1h-1zM46 8h1v1h-1zM10 9h1v1h-1zM36 9h1v1h-1zM38 9h1v1h-1zM28 10h1v1h-1zM30 10h1v1h-1zM32 10h1v1h-1zM37 10h2v1h-2zM40 10h1v1h-1zM42 10h1v1h-1zM35 11h1v1h-1zM39 11h1v1h-1zM43 11h1v1h-1zM30 12h1v1h-1zM32 12h1v1h-1zM34 12h1v1h-1zM36 12h1v1h-1zM38 12h1v1h-1zM40 12h1v1h-1zM42 12h1v1h-1zM44 12h1v1h-1zM31 13h1v1h-1zM33 13h1v1h-1zM39 13h1v1h-1zM41 13h1v1h-1zM34 18h1v1h-1zM8 20h1v1h-1zM6 22h1v1h-1zM4 24h1v1h-1zM7 25h1v1h-1zM0 26h1v1h-1zM2 26h1v1h-1zM6 26h1v1h-1zM39 27h1v1h-1zM0 28h1v1h-1zM4 28h1v1h-1zM3 29h1v1h-1zM5 29h1v1h-1zM2 30h1v1h-1zM4 30h1v1h-1zM3 31h1v1h-1zM33 31h1v1h-1zM0 32h1v1h-1zM2 32h1v1h-1zM34 32h1v1h-1zM1 33h1v1h-1zM3 33h1v1h-1zM0 34h1v1h-1zM2 34h1v1h-1zM32 34h1v1h-1zM25 35h1v1h-1zM30 36h1v1h-1zM38 37h1v1h-1zM24 38h1v1h-1zM26 38h1v1h-1zM17 39h1v1h-1zM11 41h1v1h-1zM1 43h1v1h-1zM5 43h1v1h-1z";

const HALCYON_MARK_LIT_PATH =
  "M37 9h1v1h-1zM18 11h6v1h-6zM25 11h1v1h-1zM27 11h1v1h-1zM15 12h15v1h-15zM45 12h2v1h-2zM14 13h12v1h-12zM27 13h3v1h-3zM43 13h3v1h-3zM13 14h19v1h-19zM41 14h6v1h-6zM12 15h12v1h-12zM25 15h1v1h-1zM27 15h1v1h-1zM29 15h1v1h-1zM31 15h1v1h-1zM42 15h4v1h-4zM11 16h16v1h-16zM28 16h1v1h-1zM30 16h1v1h-1zM32 16h1v1h-1zM42 16h4v1h-4zM10 17h16v1h-16zM27 17h1v1h-1zM29 17h1v1h-1zM41 17h5v1h-5zM47 17h1v1h-1zM10 18h19v1h-19zM30 18h1v1h-1zM32 18h1v1h-1zM41 18h4v1h-4zM46 18h2v1h-2zM9 19h11v1h-11zM21 19h3v1h-3zM25 19h1v1h-1zM27 19h1v1h-1zM41 19h3v1h-3zM47 19h1v1h-1zM9 20h18v1h-18zM28 20h1v1h-1zM30 20h1v1h-1zM32 20h1v1h-1zM40 20h3v1h-3zM45 20h2v1h-2zM9 21h13v1h-13zM23 21h1v1h-1zM25 21h1v1h-1zM27 21h1v1h-1zM29 21h1v1h-1zM39 21h3v1h-3zM45 21h1v1h-1zM8 22h17v1h-17zM26 22h1v1h-1zM28 22h1v1h-1zM30 22h1v1h-1zM38 22h3v1h-3zM43 22h2v1h-2zM46 22h1v1h-1zM9 23h11v1h-11zM21 23h1v1h-1zM23 23h1v1h-1zM25 23h1v1h-1zM27 23h1v1h-1zM37 23h3v1h-3zM41 23h1v1h-1zM43 23h1v1h-1zM8 24h15v1h-15zM24 24h1v1h-1zM26 24h1v1h-1zM28 24h1v1h-1zM30 24h1v1h-1zM32 24h1v1h-1zM36 24h3v1h-3zM40 24h3v1h-3zM44 24h1v1h-1zM8 25h10v1h-10zM19 25h1v1h-1zM21 25h1v1h-1zM23 25h1v1h-1zM25 25h1v1h-1zM35 25h3v1h-3zM39 25h1v1h-1zM41 25h1v1h-1zM8 26h13v1h-13zM22 26h1v1h-1zM24 26h1v1h-1zM26 26h1v1h-1zM28 26h1v1h-1zM30 26h1v1h-1zM33 26h3v1h-3zM38 26h1v1h-1zM40 26h1v1h-1zM9 27h1v1h-1zM11 27h1v1h-1zM13 27h1v1h-1zM15 27h1v1h-1zM17 27h1v1h-1zM19 27h1v1h-1zM21 27h1v1h-1zM23 27h1v1h-1zM32 27h3v1h-3zM37 27h1v1h-1zM9 28h10v1h-10zM20 28h1v1h-1zM22 28h1v1h-1zM24 28h1v1h-1zM26 28h1v1h-1zM28 28h1v1h-1zM30 28h4v1h-4zM35 28h2v1h-2zM38 28h1v1h-1zM9 29h1v1h-1zM11 29h1v1h-1zM13 29h1v1h-1zM15 29h1v1h-1zM17 29h1v1h-1zM19 29h1v1h-1zM21 29h1v1h-1zM29 29h3v1h-3zM33 29h1v1h-1zM35 29h1v1h-1zM9 30h4v1h-4zM14 30h3v1h-3zM18 30h1v1h-1zM20 30h1v1h-1zM22 30h1v1h-1zM24 30h1v1h-1zM27 30h3v1h-3zM32 30h1v1h-1zM34 30h1v1h-1zM11 31h1v1h-1zM13 31h1v1h-1zM15 31h1v1h-1zM17 31h1v1h-1zM19 31h1v1h-1zM25 31h3v1h-3zM31 31h1v1h-1zM10 32h3v1h-3zM14 32h1v1h-1zM16 32h1v1h-1zM18 32h1v1h-1zM20 32h1v1h-1zM23 32h4v1h-4zM28 32h3v1h-3zM32 32h1v1h-1zM11 33h3v1h-3zM17 33h1v1h-1zM21 33h4v1h-4zM27 33h1v1h-1zM29 33h1v1h-1zM12 34h3v1h-3zM18 34h5v1h-5zM26 34h1v1h-1zM28 34h1v1h-1zM2 35h2v1h-2zM15 35h5v1h-5zM23 35h1v1h-1zM0 36h6v1h-6zM10 36h8v1h-8zM20 36h3v1h-3zM24 36h1v1h-1zM0 37h16v1h-16zM19 37h1v1h-1zM21 37h1v1h-1zM0 38h12v1h-12zM15 38h2v1h-2zM18 38h1v1h-1zM20 38h1v1h-1zM1 39h1v1h-1zM3 39h1v1h-1zM5 39h1v1h-1zM7 39h1v1h-1zM13 39h1v1h-1zM15 39h1v1h-1zM8 40h3v1h-3zM12 40h1v1h-1zM14 40h1v1h-1zM16 40h1v1h-1zM1 41h1v1h-1zM3 41h1v1h-1zM5 41h1v1h-1zM7 41h1v1h-1zM9 41h1v1h-1zM0 42h1v1h-1zM2 42h1v1h-1zM4 42h1v1h-1zM6 42h1v1h-1zM8 42h1v1h-1zM10 42h1v1h-1zM3 43h1v1h-1zM0 44h1v1h-1z";

const iconsHtml = GAME_ICONS.map(
  (g) => `
    <span class="icon-tile">
      <img src="${g.dataUri}" alt="${g.id}" class="${g.zoom ? "zoom-hoyo" : ""}" />
    </span>`
).join("");

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=cabinet-grotesk@500,700,800&display=swap" />
  <link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=satoshi@400,500,700&display=swap" />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&display=swap" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 1200px;
      height: 630px;
      overflow: hidden;
      background: #090b10;
      color: #eef4fb;
      font-family: "Satoshi", "Segoe UI", sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .stage {
      position: relative;
      width: 1200px;
      height: 630px;
      overflow: hidden;
      background:
        radial-gradient(ellipse 68% 72% at 24% 26%, rgba(44, 92, 206, 0.14) 0%, transparent 66%),
        radial-gradient(ellipse 60% 70% at 88% 72%, rgba(59, 107, 224, 0.18) 0%, transparent 64%),
        #090b10;
    }
    canvas.bg-layer {
      position: absolute;
      inset: 0;
      width: 1200px;
      height: 630px;
      display: block;
    }
    canvas#planet {
      image-rendering: pixelated;
    }
    .reading-veil {
      position: absolute;
      inset: 0;
      background:
        radial-gradient(ellipse 56% 84% at 24% 52%, rgba(9, 11, 16, 0.84) 0%, rgba(9, 11, 16, 0.46) 52%, transparent 84%),
        linear-gradient(90deg, rgba(9, 11, 16, 0.74) 0%, rgba(9, 11, 16, 0.34) 40%, transparent 60%);
      pointer-events: none;
    }
    .content {
      position: relative;
      z-index: 10;
      width: 1200px;
      height: 630px;
      padding: 54px 66px 52px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 13px;
      font-family: "Cabinet Grotesk", "Satoshi", sans-serif;
      font-size: 27px;
      font-weight: 700;
      letter-spacing: -0.03em;
      color: #eef4fb;
      text-shadow: 0 2px 12px rgba(7, 8, 12, 0.9);
    }
    .hero-copy {
      max-width: 640px;
      margin-top: -8px;
    }
    h1 {
      font-family: "Cabinet Grotesk", "Satoshi", sans-serif;
      font-size: 76px;
      font-weight: 700;
      line-height: 0.96;
      letter-spacing: -0.048em;
      color: #eef4fb;
      text-shadow: 0 2px 16px rgba(7, 8, 12, 0.85);
    }
    h1 .dim {
      color: #9ab0cc;
    }
    .subtitle {
      margin-top: 22px;
      max-width: 470px;
      font-size: 22.5px;
      font-weight: 400;
      line-height: 1.48;
      letter-spacing: -0.01em;
      color: #c5d2e3;
      text-shadow: 0 2px 10px rgba(7, 8, 12, 0.9);
    }
    .footer-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 24px;
    }
    .icons {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .icon-tile {
      width: 42px;
      height: 42px;
      border-radius: 11px;
      overflow: hidden;
      background: #12141b;
      box-shadow:
        0 8px 20px -6px rgba(2, 4, 10, 0.78),
        0 0 0 1px rgba(238, 244, 251, 0.16);
      display: inline-block;
      flex-shrink: 0;
    }
    .icon-tile img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .icon-tile img.zoom-hoyo {
      transform: scale(1.26);
      object-position: 50% 20%;
    }
    .frame-hairline {
      position: absolute;
      inset: 0;
      border: 1px solid rgba(186, 214, 245, 0.1);
      pointer-events: none;
      z-index: 20;
    }
  </style>
</head>
<body>
  <div class="stage">
    <canvas id="aurora" class="bg-layer" width="1200" height="630"></canvas>
    <div class="reading-veil"></div>
    <canvas id="planet" class="bg-layer"></canvas>

    <div class="content">
      <div class="brand">
        <svg width="34" height="34" viewBox="0 0 48 48" fill="none" shape-rendering="crispEdges">
          <path fill="#eef4fb" opacity="0.45" d="${HALCYON_MARK_DIM_PATH}" />
          <path fill="#eef4fb" opacity="1" d="${HALCYON_MARK_LIT_PATH}" />
        </svg>
        <span>halcyon</span>
      </div>

      <div class="hero-copy">
        <h1>
          Rest easy.<br />
          Your dailies are<br />
          <span class="dim">handled.</span>
        </h1>
        <p class="subtitle">
          Overnight daily bots, pre-launch graphics, and live stamina across nine worlds.
        </p>
      </div>

      <div class="footer-row">
        <div class="icons">${iconsHtml}</div>
      </div>
    </div>

    <div class="frame-hairline"></div>
  </div>

  <script>
    const BAYER8 = new Uint8Array([
      0, 32, 8, 40, 2, 34, 10, 42,
      48, 16, 56, 24, 50, 18, 58, 26,
      12, 44, 4, 36, 14, 46, 6, 38,
      60, 28, 52, 20, 62, 30, 54, 22,
      3, 35, 11, 43, 1, 33, 9, 41,
      51, 19, 59, 27, 49, 17, 57, 25,
      15, 47, 7, 39, 13, 45, 5, 37,
      63, 31, 55, 23, 61, 29, 53, 21,
    ]);

    function packRgba(r, g, b, a) {
      return (((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)) >>> 0;
    }

    function hash21(x, y) {
      const fx = Math.abs(Math.sin(x * 127.1 + y * 311.7) * 43758.5453);
      return fx - Math.floor(fx);
    }

    function vnoise(x, y) {
      const ix = Math.floor(x), iy = Math.floor(y);
      const fx = x - ix, fy = y - iy;
      const ux = fx * fx * (3 - 2 * fx);
      const uy = fy * fy * (3 - 2 * fy);
      const a = hash21(ix, iy);
      const b = hash21(ix + 1, iy);
      const c = hash21(ix, iy + 1);
      const d = hash21(ix + 1, iy + 1);
      return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uy;
    }

    function fbm(x, y) {
      let val = 0, amp = 0.54;
      for (let i = 0; i < 3; i++) {
        val += amp * vnoise(x, y);
        const nx = (0.8 * x - 0.6 * y) * 2.03 + 17.1;
        const ny = (0.6 * x + 0.8 * y) * 2.03 + 31.7;
        x = nx; y = ny;
        amp *= 0.5;
      }
      return val;
    }

    function renderAuroraAndStars() {
      const canvas = document.getElementById("aurora");
      const ctx = canvas.getContext("2d");
      const W = 1200, H = 630;
      ctx.clearRect(0, 0, W, H);

      // 1. Soft starry sky + subtle constellation lines
      let seed = 42017;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      for (let i = 0; i < 115; i++) {
        const x = rand() * W;
        const y = rand() * H;
        const r = rand() < 0.14 ? 1.45 : 0.85;
        const a = 0.14 + rand() * 0.45;
        ctx.fillStyle = rand() < 0.35 ? \`rgba(164, 212, 255, \${a.toFixed(2)})\` : \`rgba(232, 243, 255, \${a.toFixed(2)})\`;
        ctx.fillRect(Math.round(x), Math.round(y), r, r);
      }

      // Subtle upper-mid constellation
      const cPts = [[482, 92], [534, 70], [588, 108], [642, 82], [620, 148]];
      ctx.strokeStyle = "rgba(143, 211, 255, 0.13)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cPts[0][0], cPts[0][1]);
      for (let i = 1; i < cPts.length; i++) ctx.lineTo(cPts[i][0], cPts[i][1]);
      ctx.stroke();
      for (const [cx, cy] of cPts) {
        ctx.fillStyle = "rgba(200, 235, 255, 0.65)";
        ctx.beginPath();
        ctx.arc(cx, cy, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Smooth continuous cerulean silk aurora drapery (zero cell fillRect banding)
      const silk1 = ctx.createRadialGradient(540, 290, 20, 560, 310, 560);
      silk1.addColorStop(0, "rgba(74, 146, 248, 0.28)");
      silk1.addColorStop(0.45, "rgba(44, 92, 208, 0.14)");
      silk1.addColorStop(1, "rgba(9, 11, 16, 0)");
      ctx.fillStyle = silk1;
      ctx.fillRect(0, 0, W, H);

      const silk2 = ctx.createRadialGradient(210, 175, 10, 240, 210, 420);
      silk2.addColorStop(0, "rgba(110, 182, 255, 0.16)");
      silk2.addColorStop(0.55, "rgba(40, 82, 192, 0.08)");
      silk2.addColorStop(1, "rgba(9, 11, 16, 0)");
      ctx.fillStyle = silk2;
      ctx.fillRect(0, 0, W, H);

      // 3. Rotated-FBM crisp 20-glyph IBM Plex Mono ASCII aurora field
      const GLYPHS = ["·", ".", "\`", "'", ",", "-", "~", ":", ";", "^", "/", "\\\\", "|", "+", "=", "x", "*", "%", "#", "@"];
      const cellW = 12, cellH = 15;
      ctx.font = '500 11.5px "IBM Plex Mono", monospace';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      for (let py = 0; py < H; py += cellH) {
        const uvY = (py + cellH * 0.5) / H;
        for (let px = 0; px < W; px += cellW) {
          const uvX = (px + cellW * 0.5) / W;
          const fx = uvX * 2.15, fy = uvY * 1.45;
          const qx = fbm(fx + 0.4, fy - 0.2);
          const qy = fbm(fx + 5.2, fy + 1.3);
          const rx = fbm(fx + 2.1 * qx + 1.7, fy + 2.1 * qy + 9.2);
          const ry = fbm(fx + 2.1 * qx + 8.3, fy + 2.1 * qy + 2.8);
          const silk = fbm(fx + 1.65 * rx, fy + 1.65 * ry);

          // Graceful diagonal aurora ribbon flowing from upper-left through mid-sky toward the planet
          const ribbonY = 0.36 + 0.13 * Math.sin(uvX * 3.0 - 0.35) + (uvX - 0.5) * 0.2 + (silk - 0.5) * 0.28;
          const d1 = Math.abs(uvY - ribbonY);
          const band1 = Math.exp(-(d1 * d1) / 0.036);

          const ribbonY2 = 0.68 - 0.1 * Math.cos(uvX * 2.4 + 0.5) + (rx - 0.5) * 0.22;
          const d2 = Math.abs(uvY - ribbonY2);
          const band2 = Math.exp(-(d2 * d2) / 0.044) * 0.45;

          const energy = Math.min(1, (band1 + band2) * (0.42 + silk * 0.86));
          if (energy < 0.13) continue;

          // Keep text area subtle, let mid-sky ribbon crest brightly in celestial ice-blue
          const centerLift = Math.exp(-Math.pow((uvX - 0.52) / 0.28, 2));
          const shaped = Math.pow(energy, 1.32);
          const gIdx = Math.min(GLYPHS.length - 1, Math.floor(shaped * (GLYPHS.length - 1)));
          const ch = GLYPHS[gIdx];
          const tCol = Math.min(1, energy * 1.15);
          const r = Math.round(92 + (206 - 92) * tCol);
          const g = Math.round(146 + (236 - 146) * tCol);
          const b = Math.round(230 + (255 - 230) * tCol);
          const a = Math.min(0.68, (0.08 + shaped * 0.54) * (0.68 + 0.52 * centerLift));
          ctx.fillStyle = \`rgba(\${r}, \${g}, \${b}, \${a.toFixed(3)})\`;
          ctx.fillText(ch, px + cellW * 0.5, py + cellH * 0.5);
        }
      }
    }

    function renderBayerPlanet() {
      const canvas = document.getElementById("planet");
      const cell = 4;
      const gw = Math.ceil(1200 / cell);
      const gh = Math.ceil(630 / cell);
      canvas.width = gw;
      canvas.height = gh;
      const ctx = canvas.getContext("2d");
      const imgData = ctx.createImageData(gw, gh);
      const data32 = new Uint32Array(imgData.data.buffer);

      // Bold 6-stop graphic Bayer palette: crisp tactile halftone crosshatching from deep midnight to pearl-ice
      const PALETTE = new Uint32Array([
        0,
        packRgba(24, 34, 62, 232),
        packRgba(56, 78, 124, 244),
        packRgba(106, 134, 182, 252),
        packRgba(170, 194, 228, 255),
        packRgba(234, 243, 255, 255),
      ]);
      const SOLID = packRgba(7, 9, 14, 255);
      const maxStop = PALETTE.length - 1;

      // Monumental ringed planet commanding the right half of 1200x630
      const cx = gw * 0.87;
      const cy = gh * 0.435;
      const orbR = gh * 0.555;
      const invOrbR = 1 / orbR;

      const tiltRad = (-27 * Math.PI) / 180;
      const cosT = Math.cos(tiltRad);
      const sinT = Math.sin(tiltRad);
      const ringFlatten = 3.05;

      // Sculptural 3/4 key light: sunlit dome bulges inside upper-left while ~42% falls into deep shadow
      const lLen = Math.hypot(-0.66, -0.5, 0.56);
      const lx = -0.66 / lLen;
      const ly = -0.5 / lLen;
      const lz = 0.56 / lLen;
      const sunAngle = Math.atan2(ly, lx);

      // Sun direction projected into the tilted ring plane (x = rlx, z = ringY) for physically exact planet shadow
      const sunRingX = lx * cosT + ly * sinT;
      const sunRingLen = Math.hypot(sunRingX, lz);
      const sux = sunRingX / sunRingLen;
      const suz = lz / sunRingLen;

      // Balanced 3-octave planetary cloud/surface texture: organic swirls & fine grain without breaking the 3D light dome
      const planetTexture = (lon, lat) => {
        const u = lon + Math.sin(lat * 4.2 + lon * 2.1 + 0.3) * 0.42;
        const v = lat + Math.cos(lon * 3.1 - lat * 2.6 - 0.25) * 0.32;
        const n1 = Math.sin(u * 3.4 + v * 2.2) * Math.cos(v * 4.8 - u * 1.9);
        const n2 = Math.sin(u * 7.2 - v * 5.6 + 1.3) * Math.cos(u * 4.1 + v * 8.4);
        const n3 = Math.sin(u * 13.5 + v * 11.2 - 0.4) * 0.5 + 0.5;
        const raw = 0.52 + 0.28 * n1 + 0.17 * n2 + 0.14 * (n3 - 0.5);
        return Math.max(0, Math.min(1, raw));
      };

      for (let gy = 0; gy < gh; gy++) {
        const bRow = (gy & 7) << 3;
        const dy = gy - cy;
        for (let gx = 0; gx < gw; gx++) {
          const dx = gx - cx;
          const r = Math.hypot(dx, dy);
          const rn = r * invOrbR;

          const rlx = dx * cosT + dy * sinT;
          const rly = -dx * sinT + dy * cosT;
          const ringY = rly * ringFlatten;
          const ringR = Math.hypot(rlx, ringY) * invOrbR;

          const inSphere = rn < 1.0;
          const inAtmo = rn >= 0.98 && rn < 1.16;
          const inRing = ringR > 1.14 && ringR < 2.22 && (!inSphere || rly >= 0);
          if (!inSphere && !inAtmo && !inRing) continue;

          let lum = 0;
          let solidDark = false;

          // Subtle exterior atmospheric stipple (never brighter than the sunlit planet dome)
          if (inAtmo) {
            const sun = Math.max(0, Math.cos(Math.atan2(dy, dx) - sunAngle) * 0.62 + 0.38);
            lum = Math.exp(-Math.pow((rn - 1) / 0.052, 2)) * 0.28 * Math.pow(sun, 1.35);
          }

          if (inSphere) {
            const nxS = dx * invOrbR;
            const nyS = dy * invOrbR;
            const nzS = Math.sqrt(Math.max(0, 1 - rn * rn));

            // Tilt-aligned spherical (lon, lat) + subtle atmospheric cloud relief
            const nxT = rlx * invOrbR;
            const nyT = rly * invOrbR;
            const lon = Math.atan2(nxT, nzS);
            const lat = Math.asin(Math.max(-1, Math.min(1, nyT)));
            const tex = planetTexture(lon, lat);
            const bxT = (planetTexture(lon + 0.05, lat) - tex) * 0.24;
            const byT = (planetTexture(lon, lat + 0.05) - tex) * 0.24;
            const bnx = nxS + (bxT * cosT - byT * sinT) * nzS;
            const bny = nyS + (bxT * sinT + byT * cosT) * nzS;
            const bInv = 1 / Math.hypot(bnx, bny, nzS);
            const ndl = (bnx * lx + bny * ly + nzS * lz) * bInv;
            const ndlBase = nxS * lx + nyS * ly + nzS * lz;

            // True 3D limb darkening keeps outer edge curved back while sunlit dome bulges forward
            const limbDark = 0.28 + 0.72 * Math.pow(nzS, 0.38);

            // Cohesive sunlit spherical shading with refined marbled planetary texture (sweet spot: 0.54..1.08)
            const lit = Math.max(0, (ndl + 0.06) / 1.06);
            const diffuse = Math.pow(lit, 1.32) * limbDark;
            const texturedSurface = diffuse * (0.54 + 0.54 * tex);

            // Crisp physical cast shadow of the front ring arcing across the planet's lower belly
            const shadowCenter = orbR * (0.14 + 0.095 * nzS);
            const shadowDist = (rly - shadowCenter) / (orbR * 0.082);
            const ringShadowBand =
              rly > 0 && nzS > 0.08
                ? 1 - 0.58 * Math.exp(-(shadowDist * shadowDist)) * Math.min(1, nzS * 2.2)
                : 1.0;

            // Delicate sunlit Fresnel limb + subtle dark-side edge bounce
            const litRim =
              Math.pow(1 - nzS, 3.5) * Math.pow(Math.max(0, (ndlBase + 0.25) / 1.25), 1.3) * 0.32;
            const darkEdgeBounce =
              Math.pow(1 - nzS, 3.8) * Math.max(0, 1 - Math.max(0, ndlBase) * 2.5) * 0.1;

            const raw = texturedSurface * ringShadowBand + litRim + darkEdgeBounce;
            const sphereLum = raw <= 0.88 ? raw : 0.88 + 0.12 * (1 - Math.exp(-(raw - 0.88) * 3.5));
            if (sphereLum > lum) lum = sphereLum;
            solidDark = true;
          }

          if (inRing) {
            const isFront = rly >= 0;
            const innerC = Math.exp(-Math.pow((ringR - 1.22) / 0.06, 2)) * 0.22;
            const mainBand = Math.exp(-Math.pow((ringR - 1.45) / 0.125, 2));
            const cassini = 1 - 0.96 * Math.exp(-Math.pow((ringR - 1.66) / 0.036, 2));
            const encke = 1 - 0.62 * Math.exp(-Math.pow((ringR - 2.0) / 0.015, 2));
            const outer = Math.exp(-Math.pow((ringR - 1.89) / 0.165, 2)) * 0.72 * encke;

            // 100% C-infinity smooth perspective gain around the ring ellipse (ZERO rly=0 seam!)
            const sinPhi = ringY / Math.max(1, Math.hypot(rlx, ringY));
            const sideGain = 0.76 + 0.22 * sinPhi;

            // Physically continuous 3D cylindrical planet shadow across the anti-solar rear-right rings
            const px = rlx * invOrbR;
            const pz = ringY * invOrbR;
            const along = -(px * sux + pz * suz);
            let shadowZone = 1.0;
            if (along > 0) {
              const perp = Math.abs(px * suz - pz * sux);
              const pen = Math.min(1, Math.max(0, (perp - 0.78) / 0.28));
              const umbraFade = pen * pen * (3 - 2 * pen);
              const entry = Math.min(1, along / 0.26);
              shadowZone = 1 - 0.62 * (1 - umbraFade) * entry;
            }

            const ringPhi = Math.atan2(ringY, rlx);
            const grooves = 0.72 + 0.28 * Math.sin(ringR * 34 + Math.sin(ringPhi * 3) * 1.4);
            const clump = 0.86 + 0.09 * Math.sin(ringPhi * 3 + ringR * 4.5) + 0.05 * Math.cos(ringPhi * 7);
            const ringMain = (mainBand * 0.98 + innerC) * cassini * sideGain * shadowZone;
            const ringOuter = outer * cassini * sideGain * shadowZone;
            const ringLum = Math.min(0.96, (ringMain + ringOuter * grooves) * clump);
            const ringMask = Math.min(1, (mainBand * 1.32 + outer * 0.92 + innerC * 0.42) * (0.14 + 0.86 * cassini));

            if (isFront && inSphere) {
              lum = lum * (1 - ringMask * 0.96) + ringLum;
            } else if (ringLum > lum) {
              lum = ringLum;
            }
          }

          const bayer = (BAYER8[bRow + (gx & 7)] + 0.5) / 64;
          const pIdx = gy * gw + gx;
          const clamped = lum <= 0 ? 0 : lum > 0.999 ? 0.999 : lum;
          const scaled = clamped * maxStop;
          const low = scaled | 0;
          const idx = low + (scaled - low > bayer ? 1 : 0);
          if (idx === 0) {
            if (solidDark) data32[pIdx] = SOLID;
          } else {
            data32[pIdx] = PALETTE[Math.min(maxStop, idx)];
          }
        }
      }

      ctx.putImageData(imgData, 0, 0);
    }

    (async () => {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
      renderAuroraAndStars();
      renderBayerPlanet();
      window.__ogReady = true;
    })();
  </script>
</body>
</html>`;

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "halcyon-og-"));
const htmlPath = path.join(tmpDir, "og-card.html");
fs.writeFileSync(htmlPath, html, "utf8");

const PORT = 9394;
const chrome = spawn(
  chromeExe,
  [
    "--headless=new",
    "--hide-scrollbars",
    "--disable-gpu-sandbox",
    "--allow-file-access-from-files",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${tmpDir}`,
    "about:blank",
  ],
  { stdio: "ignore" }
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  let wsUrl;
  for (let i = 0; i < 40; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === "page");
      if (page?.webSocketDebuggerUrl) {
        wsUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {}
    await sleep(150);
  }
  if (!wsUrl) throw new Error("Chrome DevTools endpoint failed to start.");

  const ws = new WebSocket(wsUrl);
  await new Promise((res) => (ws.onopen = res));

  let seq = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(msg.error.message));
      else res(msg.result);
    }
  };
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const id = ++seq;
      pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1200,
    height: 630,
    deviceScaleFactor: 1,
    mobile: false,
  });

  const fileUrl = `file:///${htmlPath.replace(/\\/g, "/")}`;
  await send("Page.navigate", { url: fileUrl });

  for (let i = 0; i < 50; i++) {
    const ready = await send("Runtime.evaluate", {
      expression: "window.__ogReady === true",
      returnByValue: true,
    });
    if (ready.result?.value === true) break;
    await sleep(120);
  }
  await sleep(200);

  const shot = await send("Page.captureScreenshot", {
    format: "png",
    clip: { x: 0, y: 0, width: 1200, height: 630, scale: 1 },
  });

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, Buffer.from(shot.data, "base64"));
  const sizeKb = (fs.statSync(OUT_PATH).size / 1024).toFixed(1);
  console.log(`Rendered 1200x630 OG card -> ${OUT_PATH} (${sizeKb} KB)`);
  ws.close();
}

try {
  await main();
} finally {
  chrome.kill();
  setTimeout(() => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }, 500);
}
