/* ==========================================================================
   HALCYON WEBSITE — Interactive Shaders, Bayer Dithering & Live Mockups
   ========================================================================== */

(() => {
  const prefersReducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;

  // 8x8 Bayer ordered dithering matrix (0..63)
  const BAYER8 = [
    0, 32, 8, 40, 2, 34, 10, 42,
    48, 16, 56, 24, 50, 18, 58, 26,
    12, 44, 4, 36, 14, 46, 6, 38,
    60, 28, 52, 20, 62, 30, 54, 22,
    3, 35, 11, 43, 1, 33, 9, 41,
    51, 19, 59, 27, 49, 17, 57, 25,
    15, 47, 7, 39, 13, 45, 5, 37,
    63, 31, 55, 23, 61, 29, 53, 21,
  ];

  function hash2(x, y) {
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
    n = (n ^ (n >>> 13)) >>> 0;
    n = Math.imul(n, 1274126177) >>> 0;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  /* ========================================================================
     1. STICKY SMART NAVBAR + SCROLL REVEAL
     ======================================================================== */
  const nav = document.getElementById("site-nav");
  let lastScrollY = window.scrollY;
  const navLinks = Array.from(document.querySelectorAll(".nav-links a"));
  const sections = navLinks
    .map((a) => document.querySelector(a.getAttribute("href")))
    .filter(Boolean);

  function updateNav() {
    const y = window.scrollY;
    if (nav) {
      nav.classList.toggle("is-top", y < 28);
      if (y > 140 && y > lastScrollY + 6) {
        nav.classList.add("is-hidden");
      } else if (y < lastScrollY - 4 || y <= 140) {
        nav.classList.remove("is-hidden");
      }
    }
    lastScrollY = y;

    // Active section highlight
    let currentId = sections[0]?.id || "hub";
    for (const sec of sections) {
      const rect = sec.getBoundingClientRect();
      if (rect.top <= window.innerHeight * 0.36) {
        currentId = sec.id;
      }
    }
    navLinks.forEach((a) => {
      a.classList.toggle("is-current", a.getAttribute("href") === `#${currentId}`);
    });
  }
  window.addEventListener("scroll", updateNav, { passive: true });
  updateNav();

  // Reveal observer
  const revealEls = document.querySelectorAll(".reveal");
  if (!prefersReducedMotion && "IntersectionObserver" in window) {
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-in");
            io.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
    );
    revealEls.forEach((el) => io.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add("is-in"));
  }

  /* ========================================================================
     2. BAYER 8x8 ORDERED DITHER BACKDROP FIELDS
     ======================================================================== */
  function renderDitherField(canvas) {
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width));
    const height = Math.max(1, Math.floor(rect.height));
    const mode = canvas.dataset.ditherMode || "radial";
    const cell = mode === "falloff" ? 3 : 4;

    const gw = Math.max(1, Math.ceil(width / cell));
    const gh = Math.max(1, Math.ceil(height / cell));
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const buf = document.createElement("canvas");
    buf.width = gw;
    buf.height = gh;
    const bctx = buf.getContext("2d");
    if (!bctx) return;

    const img = bctx.createImageData(gw, gh);
    const data = img.data;

    for (let gy = 0; gy < gh; gy++) {
      const ny = gy / Math.max(1, gh - 1);
      const bRow = (gy & 7) << 3;
      for (let gx = 0; gx < gw; gx++) {
        const nx = gx / Math.max(1, gw - 1);
        const bayer = (BAYER8[bRow + (gx & 7)] + 0.5) / 64;

        let lum = 0;
        if (mode === "falloff") {
          const edge = 1 - Math.abs(nx - 0.5) * 1.15;
          lum = Math.max(0, (1 - ny) * 0.42 * edge);
        } else {
          const dx = (nx - 0.5) * 1.3;
          const dy = (ny - 0.46) * 1.3;
          const d = Math.hypot(dx, dy);
          lum = Math.max(0, 0.24 - d * 0.22) + (1 - ny) * 0.04;
        }

        const p = (gy * gw + gx) * 4;
        if (lum > bayer * 0.85) {
          data[p] = 236;
          data[p + 1] = 231;
          data[p + 2] = 223;
          data[p + 3] = mode === "falloff" ? 42 : 28;
        } else {
          data[p + 3] = 0;
        }
      }
    }

    bctx.putImageData(img, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(buf, 0, 0, gw, gh, 0, 0, gw * cell, gh * cell);
  }

  function renderAllDitherFields() {
    document.querySelectorAll("canvas.dither-field").forEach(renderDitherField);
  }

  /* ========================================================================
     3. BAYER-DITHERED DISPLAY TEXT ($0 & GIANT FOOTER "halcyon.")
     ======================================================================== */
  function renderDitheredWordmark(canvas, text, opts = {}) {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width));
    const height = Math.max(1, Math.floor(rect.height));
    const cell = opts.cell || 4;
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const gw = Math.max(1, Math.ceil(width / cell));
    const gh = Math.max(1, Math.ceil(height / cell));

    // Rasterize sharp mask onto small offscreen buffer
    const mask = document.createElement("canvas");
    mask.width = gw;
    mask.height = gh;
    const mctx = mask.getContext("2d");
    if (!mctx) return;

    const fontSize = Math.floor(gh * (opts.scale || 0.86));
    mctx.fillStyle = "#fff";
    mctx.font = `600 ${fontSize}px "Geist", -apple-system, sans-serif`;
    mctx.textAlign = opts.align || "center";
    mctx.textBaseline = "middle";
    const xPos = opts.align === "left" ? 2 : gw / 2;
    mctx.fillText(text, xPos, gh * (opts.yBias || 0.54));

    const src = mctx.getImageData(0, 0, gw, gh).data;
    const outImg = mctx.createImageData(gw, gh);
    const dst = outImg.data;

    for (let gy = 0; gy < gh; gy++) {
      const ny = gy / Math.max(1, gh - 1);
      const bRow = (gy & 7) << 3;
      for (let gx = 0; gx < gw; gx++) {
        const p = (gy * gw + gx) * 4;
        const alpha = src[p + 3] / 255;
        if (alpha < 0.08) continue;

        const bayer = (BAYER8[bRow + (gx & 7)] + 0.5) / 64;
        const grad = opts.fadeBottom
          ? Math.max(0.08, 1 - ny * 0.86)
          : Math.max(0.22, 1 - ny * 0.55);
        const density = alpha * grad;

        if (density > bayer) {
          dst[p] = 236;
          dst[p + 1] = 231;
          dst[p + 2] = 223;
          dst[p + 3] = opts.fadeBottom ? 235 : 245;
        }
      }
    }

    mctx.putImageData(outImg, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(mask, 0, 0, gw, gh, 0, 0, gw * cell, gh * cell);
  }

  function renderAllWordmarks() {
    renderDitheredWordmark(document.getElementById("dither-price-canvas"), "$0", {
      cell: 3,
      scale: 0.94,
      yBias: 0.55,
    });
    renderDitheredWordmark(
      document.getElementById("footer-wordmark-canvas"),
      "halcyon.",
      {
        cell: window.innerWidth < 768 ? 3 : 5,
        scale: window.innerWidth < 768 ? 0.68 : 0.96,
        yBias: 0.56,
        fadeBottom: true,
      }
    );
  }

  /* ========================================================================
     4. HERO INTERACTIVE DESKTOP HUB MOCKUP
     ======================================================================== */
  const heroPane = document.getElementById("hero-app-pane");
  const heroStatusPill = document.getElementById("hero-status-pill");
  const heroStatusText = document.getElementById("hero-status-text");
  const sbDoneCount = document.getElementById("sb-done-count");
  const sbDonePct = document.getElementById("sb-done-pct");
  const sbDoneBar = document.getElementById("sb-done-bar");

  let activeHeroTab = "overview";
  let simRunning = false;
  let simTimer = null;
  let simStep = 0;

  function formatResetClock() {
    const now = new Date();
    // Next 04:00 UTC+8 (Asia server reset)
    const asiaNow = new Date(now.getTime() + 8 * 3600 * 1000);
    const nextDaily = new Date(asiaNow);
    nextDaily.setUTCHours(4, 0, 0, 0);
    if (nextDaily.getTime() <= asiaNow.getTime()) {
      nextDaily.setUTCDate(nextDaily.getUTCDate() + 1);
    }
    const diff = Math.max(0, Math.floor((nextDaily.getTime() - asiaNow.getTime()) / 1000));
    const h = String(Math.floor(diff / 3600)).padStart(2, "0");
    const m = String(Math.floor((diff % 3600) / 60)).padStart(2, "0");
    const s = String(diff % 60).padStart(2, "0");
    return `${h}:${m}:${s}`;
  }

  const SIM_LOGS = [
    '<span class="act">▸ Starting Morning Sweep (Genshin → HSR → ZZZ)</span>',
    '<span class="act">▸ BetterGI:</span> Farming Whimsy domain · 4× Condensed Resin',
    '<span class="ok">✓ Genshin Impact completed (3m 42s)</span> · Starting March7th',
    '<span class="act">▸ March7th:</span> Cavern of Corrosion · 240/300 TB Power',
    '<span class="ok">✓ Star Rail completed (2m 58s)</span> · Starting OneDragon',
    '<span class="ok">✓ All dailies finished</span> · Discord summary &amp; captures saved',
  ];

  function renderHeroPane() {
    if (!heroPane) return;

    if (activeHeroTab === "overview") {
      const giRun = simRunning && simStep <= 1;
      const hsrRun = simRunning && (simStep === 2 || simStep === 3);
      const zzzRun = simRunning && simStep === 4;
      const allDone = !simRunning && simStep >= 5;

      heroPane.innerHTML = `
        <div class="app-view-pane">
          <div class="app-header">
            <div>
              <h2>Overview</h2>
              <p>6 games configured · live stamina, resets, and daily automation</p>
            </div>
            <button type="button" class="app-run-btn ${simRunning ? "is-stop" : ""}" id="hero-run-btn">
              ${
                simRunning
                  ? `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="4" width="16" height="16" rx="2"/></svg><span>Stop sweep</span>`
                  : `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" style="transform:translateX(0.5px)"><polygon points="6 3 20 12 6 21 6 3"/></svg><span>${allDone ? "Run sweep again" : "Run Morning Sweep"}</span>`
              }
            </button>
          </div>

          <div class="app-kpi-row" style="margin-top: 14px">
            <div class="mini-card ${giRun ? "is-running" : ""}">
              <div class="mini-card-head">
                <div>
                  <div class="mini-game-name"><span class="sb-dot" style="background:var(--gold)"></span>Genshin Impact</div>
                  <div class="mini-bot-tag">BetterGI · Online</div>
                </div>
                <span class="mini-status" style="color:${giRun ? "var(--gold)" : "var(--sage)"}">${giRun ? "● Running" : "✓ Done"}</span>
              </div>
              <div class="mini-stamina-row tabular">
                <span class="mini-stamina-val">148<span style="font-size:11.5px;color:var(--tertiary);font-weight:400"> / 200</span></span>
                <span style="color:var(--tertiary)">Original Resin</span>
              </div>
              <div class="mini-stamina-bar"><i style="width:74%;background:var(--gold)"></i></div>
            </div>

            <div class="mini-card ${hsrRun ? "is-running" : ""}">
              <div class="mini-card-head">
                <div>
                  <div class="mini-game-name"><span class="sb-dot" style="background:var(--violet)"></span>Honkai: Star Rail</div>
                  <div class="mini-bot-tag">March7th · Online</div>
                </div>
                <span class="mini-status" style="color:${hsrRun ? "var(--violet)" : "var(--sage)"}">${hsrRun ? "● Running" : "✓ Done"}</span>
              </div>
              <div class="mini-stamina-row tabular">
                <span class="mini-stamina-val">214<span style="font-size:11.5px;color:var(--tertiary);font-weight:400"> / 300</span></span>
                <span style="color:var(--tertiary)">Trailblaze Power</span>
              </div>
              <div class="mini-stamina-bar"><i style="width:71%;background:var(--violet)"></i></div>
            </div>

            <div class="mini-card ${zzzRun ? "is-running" : ""}">
              <div class="mini-card-head">
                <div>
                  <div class="mini-game-name"><span class="sb-dot" style="background:var(--sage)"></span>Zenless Zone Zero</div>
                  <div class="mini-bot-tag">OneDragon · Online</div>
                </div>
                <span class="mini-status" style="color:${zzzRun ? "var(--sage)" : "var(--sage)"}">${zzzRun ? "● Running" : "✓ Done"}</span>
              </div>
              <div class="mini-stamina-row tabular">
                <span class="mini-stamina-val">182<span style="font-size:11.5px;color:var(--tertiary);font-weight:400"> / 240</span></span>
                <span style="color:var(--tertiary)">Battery Charge</span>
              </div>
              <div class="mini-stamina-bar"><i style="width:76%;background:var(--sage)"></i></div>
            </div>
          </div>

          <div class="app-bottom-grid" style="margin-top: 12px">
            <div class="app-panel">
              <div class="app-panel-head">
                <span>Endgame &amp; Resets</span>
                <span class="app-panel-sub">9 modes live</span>
              </div>
              <div class="endgame-list">
                <div class="endgame-row">
                  <span class="endgame-name"><span class="sb-dot" style="background:var(--gold)"></span>Spiral Abyss</span>
                  <span class="endgame-score">36/36★ · 6d left</span>
                </div>
                <div class="endgame-row">
                  <span class="endgame-name"><span class="sb-dot" style="background:var(--violet)"></span>Memory of Chaos</span>
                  <span class="endgame-score is-warn">24/36★ · 3d left</span>
                </div>
                <div class="endgame-row">
                  <span class="endgame-name"><span class="sb-dot" style="background:var(--sage)"></span>Shiyu Defense</span>
                  <span class="endgame-score">7/7 S · 9d left</span>
                </div>
              </div>
            </div>

            <div class="app-panel">
              <div class="app-panel-head">
                <span>Server resets</span>
                <span class="app-panel-sub">Asia · 04:00</span>
              </div>
              <div class="reset-box">
                <div class="reset-tile">
                  <div class="reset-label">Daily reset</div>
                  <div class="reset-clock tabular" id="hero-reset-clock">${formatResetClock()}</div>
                </div>
                <div class="reset-tile">
                  <div class="reset-label">Web check-in</div>
                  <div class="reset-clock" style="font-size:14px;color:var(--sage);padding-top:3px">3/3 Claimed</div>
                </div>
              </div>
              <div class="live-log-strip" id="hero-log-strip">
                ${SIM_LOGS[Math.min(simStep, SIM_LOGS.length - 1)]}
              </div>
            </div>
          </div>
        </div>
      `;

      const runBtn = document.getElementById("hero-run-btn");
      if (runBtn) {
        runBtn.addEventListener("click", toggleSimRun);
      }
      return;
    }

    if (activeHeroTab === "routines") {
      heroPane.innerHTML = `
        <div class="app-view-pane">
          <div class="app-header">
            <div>
              <h2>Visual Routines</h2>
              <p>Morning Sweep · runs daily at 04:00 via Windows Task Scheduler</p>
            </div>
            <span class="chip">Dry-run verified</span>
          </div>
          <div class="mg-nodes" style="margin-top: 16px">
            <div class="mg-node is-pass">
              <div class="mg-node-head"><span style="color:var(--periwinkle)">Trigger</span><span class="mg-badge">04:00</span></div>
              <div class="mg-node-sub">Daily · Mon–Sun<br/>Task: HalcyonRoutine</div>
            </div>
            <div class="mg-node is-pass">
              <div class="mg-node-head"><span style="color:var(--gold)">Condition</span><span class="mg-badge is-gold">True</span></div>
              <div class="mg-node-sub">Genshin Resin ≥ 120<br/>Live: 148 / 200</div>
            </div>
            <div class="mg-node is-pass">
              <div class="mg-node-head"><span>End Action</span><span class="mg-badge">Safe</span></div>
              <div class="mg-node-sub">Close all &amp; Sleep PC<br/>Skips on failure</div>
            </div>
          </div>
          <div class="app-panel" style="margin-top: 14px">
            <div class="app-panel-head">
              <span>Execution queue</span>
              <span class="app-panel-sub">Crash-safe config snapshots</span>
            </div>
            <div class="endgame-list">
              <div class="endgame-row">
                <span class="endgame-name"><span class="sb-dot" style="background:var(--gold)"></span>1. Genshin Impact · Whimsy Domain</span>
                <span class="mono" style="font-size:11px;color:var(--tertiary)">BetterGI</span>
              </div>
              <div class="endgame-row">
                <span class="endgame-name"><span class="sb-dot" style="background:var(--violet)"></span>2. Honkai: Star Rail · Divergent Universe</span>
                <span class="mono" style="font-size:11px;color:var(--violet)">Sunday override</span>
              </div>
              <div class="endgame-row">
                <span class="endgame-name"><span class="sb-dot" style="background:var(--sage)"></span>3. Zenless Zone Zero · Routine Cleanup</span>
                <span class="mono" style="font-size:11px;color:var(--tertiary)">OneDragon</span>
              </div>
            </div>
          </div>
        </div>
      `;
      return;
    }

    const gameViews = {
      genshin: {
        name: "Genshin Impact",
        bot: "BetterGI",
        accent: "var(--gold)",
        staminaName: "Original Resin",
        staminaVal: "148 / 200",
        pct: 74,
        target: "Faded Theater · Fragment of Harmonic Whimsy",
        pity: "64 / 90 · Guaranteed",
        extra: "4/4 Commissions · 5/5 Expeditions",
      },
      hsr: {
        name: "Honkai: Star Rail",
        bot: "March7thAssistant",
        accent: "var(--violet)",
        staminaName: "Trailblaze Power",
        staminaVal: "214 / 300",
        pct: 71,
        target: "Cavern of Corrosion · Path of Uncertainty",
        pity: "41 / 90 · 50/50",
        extra: "500/500 Daily Training · Divergent 14,000/14,000",
      },
      zzz: {
        name: "Zenless Zone Zero",
        bot: "OneDragon",
        accent: "var(--sage)",
        staminaName: "Battery Charge",
        staminaVal: "182 / 240",
        pct: 76,
        target: "Routine Cleanup · Branch & Blade Song",
        pity: "72 / 90 · Soft pity",
        extra: "400/400 Engagement · Video Store Open",
      },
      endfield: {
        name: "Arknights: Endfield",
        bot: "MaaEnd",
        accent: "var(--periwinkle)",
        staminaName: "Sanity",
        staminaVal: "164 / 200",
        pct: 82,
        target: "Protocol Space · Auto Essence",
        pity: "SKPort Connected",
        extra: "Dijiang Ship · Credit Store · Daily Pass",
      },
    };

    const g = gameViews[activeHeroTab] || gameViews.genshin;
    heroPane.innerHTML = `
      <div class="app-view-pane">
        <div class="app-header">
          <div>
            <div style="display:inline-flex;align-items:center;gap:8px;margin-bottom:6px">
              <span class="chip"><span class="sb-dot" style="background:${g.accent};width:6px;height:6px"></span>${g.bot} · Online</span>
            </div>
            <h2>${g.name}</h2>
            <p>${g.extra}</p>
          </div>
          <span class="chip" style="color:${g.accent}">${g.pity}</span>
        </div>

        <div class="app-panel" style="margin-top: 16px">
          <div class="app-panel-head">
            <span>${g.staminaName}</span>
            <span class="mono tabular" style="color:var(--ink);font-size:13px">${g.staminaVal}</span>
          </div>
          <div class="mini-stamina-bar" style="height:7px"><i style="width:${g.pct}%;background:${g.accent}"></i></div>
          <div style="margin-top:12px;display:flex;justify-content:space-between;font-size:12px;color:var(--secondary)">
            <span>Target: <strong style="color:var(--ink);font-weight:500">${g.target}</strong></span>
            <span class="mono" style="font-size:11px;color:var(--tertiary)">Config ›</span>
          </div>
        </div>

        <div class="app-panel" style="margin-top: 12px">
          <div class="app-panel-head">
            <span>Recent completion</span>
            <span class="app-panel-sub" style="color:var(--sage)">Completed · Today 04:08</span>
          </div>
          <p style="margin:0;font-size:12.5px;color:var(--secondary);line-height:1.5">
            Completion capture archived locally and attached to Discord webhook summary.
            Game process closed cleanly with zero leftover windows.
          </p>
        </div>
      </div>
    `;
  }

  function toggleSimRun() {
    if (simRunning) {
      simRunning = false;
      window.clearInterval(simTimer);
      heroStatusPill?.classList.remove("is-running");
      if (heroStatusText) heroStatusText.textContent = "Run stopped · All 6 bots ready";
      renderHeroPane();
      return;
    }

    simRunning = true;
    simStep = 0;
    heroStatusPill?.classList.add("is-running");
    if (heroStatusText) heroStatusText.textContent = "Running Morning Sweep · Step 1 of 3";
    renderHeroPane();

    simTimer = window.setInterval(() => {
      simStep += 1;
      if (simStep === 2 && heroStatusText) {
        heroStatusText.textContent = "Running Morning Sweep · Honkai: Star Rail";
      } else if (simStep === 4 && heroStatusText) {
        heroStatusText.textContent = "Running Morning Sweep · Zenless Zone Zero";
      }
      if (sbDoneCount && sbDonePct && sbDoneBar) {
        const done = Math.min(6, 3 + Math.floor(simStep / 1.6));
        const pct = Math.round((done / 6) * 100);
        sbDoneCount.textContent = `${done}/6 completed today`;
        sbDonePct.textContent = `${pct}%`;
        sbDoneBar.style.width = `${pct}%`;
      }
      if (simStep >= SIM_LOGS.length - 1) {
        simRunning = false;
        window.clearInterval(simTimer);
        heroStatusPill?.classList.remove("is-running");
        if (heroStatusText) {
          heroStatusText.textContent = "Morning Sweep finished · Captures saved";
        }
      }
      renderHeroPane();
    }, 1350);
  }

  document.querySelectorAll("[data-hero-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeHeroTab = btn.dataset.heroTab;
      document
        .querySelectorAll("[data-hero-tab]")
        .forEach((b) => b.classList.toggle("is-active", b === btn));
      renderHeroPane();
    });
  });

  renderHeroPane();

  // Live 1-second Server Reset clock inside hero mockup
  window.setInterval(() => {
    const el = document.getElementById("hero-reset-clock");
    if (el) el.textContent = formatResetClock();
  }, 1000);

  /* ========================================================================
     5. INTERACTIVE "TEST PATH" DRY-RUN IN ROUTINES CARD
     ======================================================================== */
  const dryRunBtn = document.getElementById("dry-run-btn");
  const dryRunLabel = document.getElementById("dry-run-label");
  let dryActive = false;

  if (dryRunBtn) {
    dryRunBtn.addEventListener("click", () => {
      dryActive = !dryActive;
      const nodes = document.querySelectorAll("[data-dry-node]");
      nodes.forEach((n) => n.classList.toggle("is-pass", dryActive));
      if (dryRunLabel) dryRunLabel.textContent = dryActive ? "Clear preview" : "Test path";
      const condBadge = document.querySelector('[data-dry-badge="cond"]');
      if (condBadge) condBadge.textContent = dryActive ? "True · 148/200" : "Resin ≥ 160";
    });
  }

  /* ========================================================================
     6. INTERACTIVE TELEMETRY SWITCHER (CARD 4)
     ======================================================================== */
  const telemBody = document.getElementById("telem-card-body");
  const TELEM_HTML = {
    stamina: `
      <dl class="pb-rows">
        <div><dt>Genshin · Original Resin</dt><dd style="color:var(--gold)">148 / 200 · full 09:52</dd></div>
        <div><dt>Star Rail · Trailblaze Power</dt><dd style="color:var(--violet)">214 / 300 · 1,240 res.</dd></div>
        <div><dt>ZZZ · Battery Charge</dt><dd style="color:var(--sage)">182 / 240 · full 08:18</dd></div>
        <div><dt>Arknights · Sanity</dt><dd style="color:var(--rose)">112 / 135 · 2h 18m</dd></div>
      </dl>
    `,
    endgame: `
      <dl class="pb-rows">
        <div><dt>Spiral Abyss</dt><dd style="color:var(--sage)">36/36★ · resets in 6d</dd></div>
        <div><dt>Memory of Chaos</dt><dd style="color:var(--gold)">24/36★ · resets in 3d</dd></div>
        <div><dt>Shiyu Defense</dt><dd style="color:var(--sage)">7/7 S-Rank · 9d left</dd></div>
        <div><dt>Arknights Annihilation</dt><dd style="color:var(--sage)">1,800/1,800 · Mon 04:00</dd></div>
      </dl>
    `,
    pity: `
      <dl class="pb-rows">
        <div><dt>Genshin Character Event</dt><dd style="color:var(--gold)">64 / 90 · Guaranteed</dd></div>
        <div><dt>Star Rail Character Warp</dt><dd style="color:var(--violet)">41 / 90 · 50/50</dd></div>
        <div><dt>ZZZ Exclusive Channel</dt><dd style="color:var(--sage)">72 / 90 · Soft pity</dd></div>
        <div><dt>Source</dt><dd>Local game webCache</dd></div>
      </dl>
    `,
  };

  function setTelemTab(key) {
    if (telemBody) telemBody.innerHTML = TELEM_HTML[key] || TELEM_HTML.stamina;
    document.querySelectorAll("[data-telem-tab]").forEach((b) => {
      b.classList.toggle("is-on", b.dataset.telemTab === key);
    });
  }
  document.querySelectorAll("[data-telem-tab]").forEach((btn) => {
    btn.addEventListener("click", () => setTelemTab(btn.dataset.telemTab));
  });
  setTelemTab("stamina");

  /* ========================================================================
     7. INTERACTIVE "MAKE IT YOURS" CUSTOMIZER
     ======================================================================== */
  const custDot = document.getElementById("cust-dot");
  const custLabel = document.getElementById("cust-label");
  const custBar = document.getElementById("cust-bar");
  const custDither = document.getElementById("customizer-dither");

  document.querySelectorAll("[data-swatch]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const hex = btn.dataset.swatch;
      const name = btn.dataset.swatchName;
      document
        .querySelectorAll("[data-swatch]")
        .forEach((b) => b.classList.toggle("is-on", b === btn));
      if (custDot) custDot.style.background = hex;
      if (custBar) custBar.style.background = hex;
      if (custLabel) custLabel.textContent = name;
    });
  });

  const toggleDither = document.getElementById("toggle-dither");
  if (toggleDither && custDither) {
    toggleDither.addEventListener("click", () => {
      const next = toggleDither.getAttribute("aria-checked") !== "true";
      toggleDither.setAttribute("aria-checked", String(next));
      custDither.style.opacity = next ? "0.72" : "0";
    });
  }

  const toggleLowPerf = document.getElementById("toggle-lowperf");
  if (toggleLowPerf) {
    toggleLowPerf.addEventListener("click", () => {
      const next = toggleLowPerf.getAttribute("aria-checked") !== "true";
      toggleLowPerf.setAttribute("aria-checked", String(next));
    });
  }

  /* ========================================================================
     8. INTERACTIVE FAQ CHAT THREAD
     ======================================================================== */
  const FAQ_ITEMS = [
    {
      q: "Does Halcyon modify game files or inject memory?",
      a: `<strong>No.</strong> Halcyon is a desktop orchestrator and launcher — it never patches game binaries, injects DLLs, or touches anti-cheat services. It invokes your installed open-source computer-vision bots (BetterGI, March7thAssistant, OneDragon, MaaEnd, MAA, NKAS), manages their configs safely, and reads optional web APIs for stamina and endgame timers.`,
    },
    {
      q: "How does remote phone access stay private?",
      a: `Halcyon's local web bridge binds strictly to loopback (<code>127.0.0.1:1422</code>) and pairs with <strong>Tailscale Serve</strong> over your private WireGuard tailnet. Nothing is ever exposed to the public internet, no port forwarding is required, and no third-party relay ever sees your traffic.`,
    },
    {
      q: "What happens if a bot crashes during a routine?",
      a: `Before applying any per-node routine override, Halcyon writes a crash-safe backup manifest in <code>%APPDATA%\\Halcyon</code>. If a bot crashes or Windows restarts mid-run, Halcyon automatically restores your original bot config on next launch — and skips any Sleep or Shutdown end action so you can inspect the failure.`,
    },
    {
      q: "Where are my HoYoLAB, SKPort, and Yostar tokens stored?",
      a: `Everything stays <strong>100% local on your PC</strong> under <code>%APPDATA%\\Halcyon</code>. Halcyon has no backend server, no user accounts, and no analytics. Even the JSON Backup &amp; Restore export automatically excludes all cookies, tokens, and webhook URLs so exported layouts are safe to share.`,
    },
    {
      q: "Why is Halcyon licensed under AGPL-3.0?",
      a: `Halcyon is built on open-source work from the gacha automation community (including AGPL-3.0 and GPL-3.0 projects). Licensing Halcyon under <strong>AGPL-3.0-only</strong> keeps the entire hub — including its web bridge — genuinely open source forever, with full attributions in <code>THIRD_PARTY_NOTICES.md</code>.`,
    },
  ];

  const faqPane = document.getElementById("faq-answer-pane");
  function renderFaq(index) {
    const item = FAQ_ITEMS[index] || FAQ_ITEMS[0];
    if (!faqPane) return;
    faqPane.style.animation = "none";
    void faqPane.offsetWidth;
    faqPane.style.animation = "";
    faqPane.innerHTML = `
      <div class="faq-user-bubble">${item.q}</div>
      <div class="faq-reply">${item.a}</div>
    `;
    document.querySelectorAll("[data-faq]").forEach((b) => {
      b.classList.toggle("is-on", Number(b.dataset.faq) === index);
    });
  }
  document.querySelectorAll("[data-faq]").forEach((btn) => {
    btn.addEventListener("click", () => renderFaq(Number(btn.dataset.faq)));
  });
  renderFaq(0);

  /* ========================================================================
     9. HALCYON BAYER 8x8 RISING RINGED PLANET (Ported from AsciiHorizon.tsx)
     ======================================================================== */
  const horizonCanvas = document.getElementById("horizon-canvas");
  if (horizonCanvas) {
    const ctx = horizonCanvas.getContext("2d", { alpha: true });
    const buffer = document.createElement("canvas");
    const bctx = buffer.getContext("2d", { alpha: true });

    const PALETTE = [
      [0, 0, 0, 0],
      [44, 48, 64, 170],
      [98, 108, 134, 220],
      [176, 184, 208, 244],
      [236, 231, 223, 255],
    ];
    const PIXEL = 3;

    let width = 0;
    let height = 0;
    let gw = 1;
    let gh = 1;
    let imgData = null;
    let data = null;
    let rafId = 0;
    let inView = false;
    let lastFrame = 0;
    const mouse = { nx: 0, ny: 0, active: false, sx: 0, sy: 0 };

    function cloudField(lon, lat, t) {
      const wx = Math.sin(lat * 4.2 + lon * 2.1 + t * 0.08) * 0.45;
      const wy = Math.cos(lon * 3.1 - lat * 2.6 - t * 0.06) * 0.35;
      const u = lon + wx;
      const v = lat + wy;
      const n1 = Math.sin(u * 3.4 + v * 2.2) * Math.cos(v * 4.8 - u * 1.9);
      const n2 = Math.sin(u * 7.2 - v * 5.6 + 1.3) * Math.cos(u * 4.1 + v * 8.4);
      const n3 = Math.sin(u * 13.5 + v * 11.2 - t * 0.12) * 0.5 + 0.5;
      return Math.max(0, Math.min(1, 0.52 + 0.32 * n1 + 0.18 * n2 + 0.14 * (n3 - 0.5)));
    }

    function resizeHorizon() {
      const rect = horizonCanvas.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      horizonCanvas.width = width;
      horizonCanvas.height = height;
      gw = Math.max(1, Math.ceil(width / PIXEL));
      gh = Math.max(1, Math.ceil(height / PIXEL));
      buffer.width = gw;
      buffer.height = gh;
      imgData = bctx.createImageData(gw, gh);
      data = imgData.data;
      drawHorizon(performance.now(), true);
    }

    function drawHorizon(now, forceOnce = false) {
      if (!imgData || !data || !ctx || !bctx) return;
      if (!forceOnce && (!inView || document.hidden)) {
        rafId = 0;
        return;
      }
      if (!forceOnce && !prefersReducedMotion && now - lastFrame < 36) {
        rafId = requestAnimationFrame((ts) => drawHorizon(ts, false));
        return;
      }
      lastFrame = now;

      const t = prefersReducedMotion ? 2.4 : now * 0.001;
      mouse.sx += ((mouse.active ? mouse.nx : 0) - mouse.sx) * 0.05;
      mouse.sy += ((mouse.active ? mouse.ny : 0) - mouse.sy) * 0.05;

      const orbR = Math.max(gw * 0.38, gh * 0.66);
      const invOrbR = 1 / orbR;
      const cx = gw * 0.51 + mouse.sx * 4.5;
      const cy = gh * 0.62 + orbR + mouse.sy * 3.0;

      const tiltRad = ((-17.5 + mouse.sx * 1.6) * Math.PI) / 180;
      const cosT = Math.cos(tiltRad);
      const sinT = Math.sin(tiltRad);
      const invFlatten = 1 / (0.2 + mouse.sy * 0.01);

      const lLen = Math.hypot(-0.34, -0.84, 0.42);
      const lx0 = -0.34 / lLen;
      const ly0 = -0.84 / lLen;
      const lz0 = 0.42 / lLen;

      const maxStop = PALETTE.length - 1;
      let pIdx = 0;

      for (let gy = 0; gy < gh; gy++) {
        const dy = gy - cy;
        const ny = gy / gh;
        const bRow = (gy & 7) << 3;
        for (let gx = 0; gx < gw; gx++, pIdx += 4) {
          const dx = gx - cx;
          const bayer = (BAYER8[bRow + (gx & 7)] + 0.5) / 64;
          const dist = Math.hypot(dx, dy);
          const rn = dist * invOrbR;

          const rlx = dx * cosT + dy * sinT;
          const rly = -dx * sinT + dy * cosT;
          const ringY = rly * invFlatten;
          const ringR = Math.hypot(rlx, ringY) * invOrbR;
          const ringPhi = Math.atan2(ringY, rlx);
          const isFrontRing = rly <= 0;

          let skyLum = 0;
          if (rn > 0.995) {
            const starSeed = hash2(gx, gy);
            if (starSeed > 0.9938) {
              const tw = Math.pow(
                0.5 + 0.5 * Math.sin(t * (1.0 + (starSeed - 0.99) * 320) + starSeed * 800),
                2
              );
              skyLum = 0.34 + tw * 0.64;
            } else if (starSeed > 0.986 && ny < 0.72) {
              skyLum = 0.14;
            }
          }

          let atmoLum = 0;
          if (rn > 0.985 && rn < 1.36) {
            const sunAlign = Math.max(0, (dx / Math.max(1, dist)) * lx0 + (dy / Math.max(1, dist)) * ly0 + 0.25);
            atmoLum =
              (Math.exp(-Math.pow((rn - 1) / 0.042, 2)) * 0.9 +
                Math.exp(-Math.pow((rn - 1) / 0.15, 2)) * 0.32) *
              Math.pow(sunAlign, 0.85);
          }

          let ringLum = 0;
          let ringMask = 0;
          if (ringR > 1.08 && ringR < 2.3) {
            const flow = ringPhi - t * (0.38 / Math.pow(Math.max(1, ringR), 0.72));
            const mainBand = Math.exp(-Math.pow((ringR - 1.38) / 0.14, 2));
            const cassini = 1 - 0.72 * Math.exp(-Math.pow((ringR - 1.56) / 0.045, 2));
            const outer = Math.exp(-Math.pow((ringR - 1.76) / 0.24, 2)) * 0.6;
            const grooves = 0.65 + 0.35 * Math.sin(ringR * 32 - t * 0.4 + Math.sin(flow * 3));
            ringLum = Math.min(1, (mainBand + outer * grooves) * cassini * (isFrontRing ? 0.92 : 0.52));
            ringMask = Math.min(1, mainBand * 1.15 + outer * 0.7);
          }

          let lum = Math.max(skyLum, atmoLum);
          let solid = false;
          if (!isFrontRing) lum = Math.max(lum, ringLum * 0.9);

          if (rn <= 1) {
            solid = true;
            const nxS = dx * invOrbR;
            const nyS = dy * invOrbR;
            const nzS = Math.sqrt(Math.max(0, 1 - rn * rn));
            const lon = Math.atan2(nxS, nzS) - t * 0.045;
            const lat = Math.asin(Math.max(-1, Math.min(1, nyS)));
            const clouds = cloudField(lon, lat, t);
            const ndl = nxS * lx0 + nyS * ly0 + nzS * lz0;
            const crescent = Math.pow(Math.max(0, (ndl - 0.12) / 0.88), 1.35);
            const fresnel = Math.pow(1 - nzS, 2.6) * Math.pow(Math.max(0, (ndl + 0.18) / 1.18), 1.1) * 1.1;
            const rim = Math.exp(-Math.pow((rn - 0.992) / 0.015, 2)) * 0.45;
            lum = Math.min(1, crescent * (0.28 + 0.9 * Math.pow(clouds, 1.2)) + fresnel + rim);
          }

          if (isFrontRing && ringR > 1.06 && (ringMask > 0.16 || ringLum > 0.12)) {
            if (solid) {
              lum = Math.max(lum * (1 - Math.min(1, ringMask * 1.35)), ringLum);
              if (ringLum > 0.12) solid = false;
            } else {
              lum = Math.max(lum, ringLum);
            }
          }

          const scaled = Math.max(0, Math.min(0.999, lum)) * maxStop;
          const lo = Math.floor(scaled);
          const idx = lo + (scaled - lo > bayer ? 1 : 0);
          const col = PALETTE[idx];

          if (solid && idx === 0) {
            data[pIdx] = 14;
            data[pIdx + 1] = 13;
            data[pIdx + 2] = 16;
            data[pIdx + 3] = 242;
          } else {
            data[pIdx] = col[0];
            data[pIdx + 1] = col[1];
            data[pIdx + 2] = col[2];
            data[pIdx + 3] = col[3];
          }
        }
      }

      bctx.putImageData(imgData, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(buffer, 0, 0, gw, gh, 0, 0, gw * PIXEL, gh * PIXEL);

      if (!forceOnce && !prefersReducedMotion) {
        rafId = requestAnimationFrame((ts) => drawHorizon(ts, false));
      }
    }

    if ("IntersectionObserver" in window) {
      const hio = new IntersectionObserver(
        (entries) => {
          inView = Boolean(entries[0]?.isIntersecting);
          if (inView && !prefersReducedMotion && !rafId) {
            rafId = requestAnimationFrame((ts) => drawHorizon(ts, false));
          }
        },
        { threshold: 0.02 }
      );
      hio.observe(horizonCanvas);
    } else {
      inView = true;
    }

    if (!prefersReducedMotion) {
      window.addEventListener(
        "pointermove",
        (e) => {
          const rect = horizonCanvas.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          mouse.nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
          mouse.ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
          mouse.active = true;
        },
        { passive: true }
      );
    }

    resizeHorizon();
    window.addEventListener("resize", resizeHorizon);
  }

  // Initial & resize render for static dither canvases
  let resizeTimer = null;
  function handleResize() {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      renderAllDitherFields();
      renderAllWordmarks();
    }, 90);
  }

  window.addEventListener("resize", handleResize);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      renderAllDitherFields();
      renderAllWordmarks();
    });
  } else {
    renderAllDitherFields();
    renderAllWordmarks();
  }
})();
