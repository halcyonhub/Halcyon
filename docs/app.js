/* ==========================================================================
   HALCYON WEBSITE — Interactive Shaders, Dossier Deck, Live Workbench & Mobile
   ========================================================================== */

(() => {
  const prefersReducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;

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
     1. STICKY SMART NAV + MOBILE DRAWER + SCROLL REVEAL
     ======================================================================== */
  const nav = document.getElementById("site-nav");
  const burger = document.getElementById("nav-burger");
  const drawer = document.getElementById("mobile-drawer");
  const navLinks = Array.from(document.querySelectorAll(".nav-links a"));
  const sections = navLinks
    .map((a) => document.querySelector(a.getAttribute("href")))
    .filter(Boolean);

  let lastScrollY = window.scrollY;

  function setMenuOpen(open) {
    if (!nav || !burger) return;
    nav.classList.toggle("is-menu-open", open);
    burger.setAttribute("aria-expanded", String(open));
  }

  if (burger) {
    burger.addEventListener("click", () => {
      setMenuOpen(!nav?.classList.contains("is-menu-open"));
    });
  }
  if (drawer) {
    drawer.querySelectorAll("a").forEach((a) => {
      a.addEventListener("click", () => setMenuOpen(false));
    });
  }
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") setMenuOpen(false);
  });

  function updateNav() {
    const y = window.scrollY;
    if (nav) {
      nav.classList.toggle("is-top", y < 24);
      if (y > 140 && y > lastScrollY + 6 && !nav.classList.contains("is-menu-open")) {
        nav.classList.add("is-hidden");
      } else if (y < lastScrollY - 4 || y <= 140) {
        nav.classList.remove("is-hidden");
      }
    }
    lastScrollY = y;

    let currentId = sections[0]?.id || "hub";
    for (const sec of sections) {
      if (sec.getBoundingClientRect().top <= window.innerHeight * 0.38) {
        currentId = sec.id;
      }
    }
    navLinks.forEach((a) => {
      a.classList.toggle("is-current", a.getAttribute("href") === `#${currentId}`);
    });
  }
  window.addEventListener("scroll", updateNav, { passive: true });
  updateNav();

  // Scroll reveal (generous rootMargin so headings are always crisp before entering center view)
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
      { threshold: 0.01, rootMargin: "120px 0px 80px 0px" }
    );
    revealEls.forEach((el) => io.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add("is-in"));
  }

  /* ========================================================================
     2. LIVE SERVER RESET CLOCK (HERO TELEMETRY RAIL)
     ======================================================================== */
  const REGIONS = {
    asia: { offset: 8, sub: "UTC+8 · Asia / SAR server" },
    na: { offset: -5, sub: "UTC-5 · America server" },
    eu: { offset: 1, sub: "UTC+1 · Europe server" },
  };
  let activeRegion = "asia";

  function computeResetClock(offsetHours) {
    const serverNow = new Date(Date.now() + offsetHours * 3600 * 1000);
    const next = new Date(serverNow);
    next.setUTCHours(4, 0, 0, 0);
    if (next.getTime() <= serverNow.getTime()) {
      next.setUTCDate(next.getUTCDate() + 1);
    }
    const diff = Math.max(0, Math.floor((next.getTime() - serverNow.getTime()) / 1000));
    const h = String(Math.floor(diff / 3600)).padStart(2, "0");
    const m = String(Math.floor((diff % 3600) / 60)).padStart(2, "0");
    const s = String(diff % 60).padStart(2, "0");
    return `${h}:${m}:${s}`;
  }

  function updateResetClocks() {
    const meta = REGIONS[activeRegion] || REGIONS.asia;
    const str = computeResetClock(meta.offset);
    const htClock = document.getElementById("ht-reset-clock");
    const htSub = document.getElementById("ht-region-sub");
    if (htClock) htClock.textContent = str;
    if (htSub) htSub.textContent = meta.sub;
    const heroClock = document.getElementById("hero-reset-clock");
    if (heroClock) heroClock.textContent = computeResetClock(8);
  }

  document.querySelectorAll("[data-region]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeRegion = btn.dataset.region;
      document
        .querySelectorAll("[data-region]")
        .forEach((b) => b.classList.toggle("is-on", b === btn));
      updateResetClocks();
    });
  });
  updateResetClocks();
  window.setInterval(updateResetClocks, 1000);

  /* ========================================================================
     3. BAYER 8x8 DITHER FIELDS + AUTO-FIT WORDMARKS
     ======================================================================== */
  let ditherEnabled = true;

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
          const edge = 1 - Math.abs(nx - 0.5) * 1.1;
          lum = Math.max(0, (1 - ny) * 0.42 * edge);
        } else {
          const d = Math.hypot((nx - 0.5) * 1.28, (ny - 0.46) * 1.28);
          lum = Math.max(0, 0.24 - d * 0.22) + (1 - ny) * 0.04;
        }

        const p = (gy * gw + gx) * 4;
        if (lum > bayer * 0.85) {
          data[p] = 236;
          data[p + 1] = 231;
          data[p + 2] = 223;
          data[p + 3] = mode === "falloff" ? 40 : 28;
        }
      }
    }

    bctx.putImageData(img, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(buf, 0, 0, gw, gh, 0, 0, gw * cell, gh * cell);
    canvas.style.opacity = ditherEnabled ? "" : "0";
  }

  function renderAllDitherFields() {
    document.querySelectorAll("canvas.dither-field").forEach(renderDitherField);
  }

  function renderDitheredText(canvas, text, opts = {}) {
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

    const mask = document.createElement("canvas");
    mask.width = gw;
    mask.height = gh;
    const mctx = mask.getContext("2d");
    if (!mctx) return;

    // Auto-fit font size so wordmark NEVER clips horizontally or vertically at any screen width
    let fontSize = Math.floor(gh * 0.88);
    mctx.font = `600 ${fontSize}px "Geist", -apple-system, sans-serif`;
    const measured = mctx.measureText(text).width;
    const maxW = gw * (opts.maxWidthRatio || 0.94);
    if (measured > maxW && measured > 0) {
      fontSize = Math.max(10, Math.floor(fontSize * (maxW / measured)));
      mctx.font = `600 ${fontSize}px "Geist", -apple-system, sans-serif`;
    }

    mctx.fillStyle = "#fff";
    mctx.textAlign = "center";
    mctx.textBaseline = "middle";
    mctx.fillText(text, gw / 2, gh * 0.54);

    const src = mctx.getImageData(0, 0, gw, gh).data;
    const out = mctx.createImageData(gw, gh);
    const dst = out.data;

    for (let gy = 0; gy < gh; gy++) {
      const ny = gy / Math.max(1, gh - 1);
      const bRow = (gy & 7) << 3;
      for (let gx = 0; gx < gw; gx++) {
        const p = (gy * gw + gx) * 4;
        const alpha = src[p + 3] / 255;
        if (alpha < 0.08) continue;

        const bayer = (BAYER8[bRow + (gx & 7)] + 0.5) / 64;
        const grad = opts.fadeBottom
          ? Math.max(0.1, 1 - ny * 0.84)
          : Math.max(0.28, 1 - ny * 0.48);
        if (alpha * grad > bayer) {
          dst[p] = 236;
          dst[p + 1] = 231;
          dst[p + 2] = 223;
          dst[p + 3] = 240;
        }
      }
    }

    mctx.putImageData(out, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(mask, 0, 0, gw, gh, 0, 0, gw * cell, gh * cell);
  }

  function renderAllWordmarks() {
    renderDitheredText(document.getElementById("dither-price-canvas"), "$0", {
      cell: 3,
      maxWidthRatio: 0.9,
    });
    renderDitheredText(
      document.getElementById("footer-wordmark-canvas"),
      "halcyon.",
      {
        cell: window.innerWidth < 640 ? 3 : 5,
        maxWidthRatio: 0.94,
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

  const SIM_LOGS = [
    '<span style="color:var(--gold)">▸ Ready:</span> Click Run Morning Sweep to preview a live multi-game queue',
    '<span style="color:var(--gold)">▸ BetterGI:</span> Farming Faded Theater · 4× Condensed Resin',
    '<span style="color:var(--sage)">✓ Genshin Impact finished (3m 42s)</span> · Launching March7thAssistant',
    '<span style="color:var(--violet)">▸ March7th:</span> Cavern of Corrosion · 240/300 Trailblaze Power',
    '<span style="color:var(--sage)">✓ Star Rail finished (2m 58s)</span> · Launching OneDragon',
    '<span style="color:var(--sage)">✓ Morning Sweep complete</span> · Captures archived &amp; Discord notified',
  ];

  function renderHeroPane() {
    if (!heroPane) return;

    if (activeHeroTab === "overview") {
      const giRun = simRunning && simStep === 1;
      const hsrRun = simRunning && (simStep === 2 || simStep === 3);
      const zzzRun = simRunning && simStep === 4;
      const allDone = !simRunning && simStep >= 5;

      heroPane.innerHTML = `
        <div class="app-view-pane">
          <div class="app-header">
            <div>
              <h2>Overview</h2>
              <p>6 games configured · live stamina, resets, and automated queues</p>
            </div>
            <button type="button" class="app-run-btn ${simRunning ? "is-stop" : ""}" id="hero-run-btn">
              ${
                simRunning
                  ? `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="4" width="16" height="16" rx="2"/></svg><span>Stop sweep</span>`
                  : `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" style="transform:translateX(0.5px)"><polygon points="6 3 20 12 6 21 6 3"/></svg><span>${allDone ? "Run sweep again" : "Run Morning Sweep"}</span>`
              }
            </button>
          </div>

          <div class="app-kpi-row">
            <div class="mini-card ${giRun ? "is-running" : ""}">
              <div class="mini-card-head">
                <div>
                  <div class="mini-game-name"><span class="dot" style="background:var(--gold)"></span>Genshin Impact</div>
                  <div class="mini-bot-tag">BetterGI · Online</div>
                </div>
                <span style="font-size:11px;font-weight:500;color:${giRun ? "var(--gold)" : "var(--sage)"}">${giRun ? "● Running" : "✓ Done"}</span>
              </div>
              <div class="mini-stamina-row tabular">
                <span class="mini-stamina-val">148<span style="font-size:11.5px;color:var(--tertiary);font-weight:400"> / 200</span></span>
                <span style="color:var(--tertiary)">Original Resin</span>
              </div>
              <div class="mini-bar"><i style="width:74%;background:var(--gold)"></i></div>
            </div>

            <div class="mini-card ${hsrRun ? "is-running" : ""}">
              <div class="mini-card-head">
                <div>
                  <div class="mini-game-name"><span class="dot" style="background:var(--violet)"></span>Honkai: Star Rail</div>
                  <div class="mini-bot-tag">March7th · Online</div>
                </div>
                <span style="font-size:11px;font-weight:500;color:${hsrRun ? "var(--violet)" : "var(--sage)"}">${hsrRun ? "● Running" : "✓ Done"}</span>
              </div>
              <div class="mini-stamina-row tabular">
                <span class="mini-stamina-val">214<span style="font-size:11.5px;color:var(--tertiary);font-weight:400"> / 300</span></span>
                <span style="color:var(--tertiary)">Trailblaze Power</span>
              </div>
              <div class="mini-bar"><i style="width:71%;background:var(--violet)"></i></div>
            </div>

            <div class="mini-card ${zzzRun ? "is-running" : ""}">
              <div class="mini-card-head">
                <div>
                  <div class="mini-game-name"><span class="dot" style="background:var(--sage)"></span>Zenless Zone Zero</div>
                  <div class="mini-bot-tag">OneDragon · Online</div>
                </div>
                <span style="font-size:11px;font-weight:500;color:var(--sage)">${zzzRun ? "● Running" : "✓ Done"}</span>
              </div>
              <div class="mini-stamina-row tabular">
                <span class="mini-stamina-val">182<span style="font-size:11.5px;color:var(--tertiary);font-weight:400"> / 240</span></span>
                <span style="color:var(--tertiary)">Battery Charge</span>
              </div>
              <div class="mini-bar"><i style="width:76%;background:var(--sage)"></i></div>
            </div>
          </div>

          <div class="app-bottom-grid">
            <div class="app-panel">
              <div class="app-panel-head">
                <span>Endgame &amp; Resets</span>
                <span class="mono" style="font-size:11px;color:var(--tertiary)">9 modes</span>
              </div>
              <div class="endgame-row">
                <span style="display:inline-flex;align-items:center;gap:7px"><span class="dot" style="background:var(--gold)"></span>Spiral Abyss</span>
                <span class="mono" style="font-size:11.5px;color:var(--sage)">36/36★ · 6d left</span>
              </div>
              <div class="endgame-row">
                <span style="display:inline-flex;align-items:center;gap:7px"><span class="dot" style="background:var(--violet)"></span>Memory of Chaos</span>
                <span class="mono" style="font-size:11.5px;color:var(--gold)">24/36★ · 3d left</span>
              </div>
              <div class="endgame-row">
                <span style="display:inline-flex;align-items:center;gap:7px"><span class="dot" style="background:var(--sage)"></span>Shiyu Defense</span>
                <span class="mono" style="font-size:11.5px;color:var(--sage)">7/7 S · 9d left</span>
              </div>
            </div>

            <div class="app-panel">
              <div class="app-panel-head">
                <span>Daily sweep log</span>
                <span class="mono tabular" id="hero-reset-clock" style="font-size:11px;color:var(--tertiary)">${computeResetClock(8)}</span>
              </div>
              <div class="endgame-row">
                <span style="color:var(--secondary)">HoYoLAB &amp; SKPort check-in</span>
                <span class="mono" style="font-size:11.5px;color:var(--sage)">4/4 claimed</span>
              </div>
              <div class="live-log-strip">${SIM_LOGS[Math.min(simStep, SIM_LOGS.length - 1)]}</div>
            </div>
          </div>
        </div>
      `;

      document.getElementById("hero-run-btn")?.addEventListener("click", toggleSimRun);
      return;
    }

    if (activeHeroTab === "routines") {
      heroPane.innerHTML = `
        <div class="app-view-pane">
          <div class="app-header">
            <div>
              <h2>Visual Routines</h2>
              <p>Morning Sweep · armed on Windows Task Scheduler (04:00)</p>
            </div>
            <span class="tac-tag"><i></i>Dry-run verified</span>
          </div>
          <div class="app-kpi-row">
            <div class="mini-card">
              <div class="mini-card-head"><span style="color:var(--periwinkle);font-size:12.5px;font-weight:500">Trigger</span><span class="fn-pill">04:00</span></div>
              <div class="mini-bot-tag" style="margin-top:8px">HalcyonRoutine task · Daily</div>
            </div>
            <div class="mini-card">
              <div class="mini-card-head"><span style="color:var(--gold);font-size:12.5px;font-weight:500">Condition</span><span class="fn-pill is-gold">True</span></div>
              <div class="mini-bot-tag" style="margin-top:8px">Genshin Resin ≥ 120 (148)</div>
            </div>
            <div class="mini-card">
              <div class="mini-card-head"><span style="color:var(--violet);font-size:12.5px;font-weight:500">End Action</span><span class="fn-pill">Safe</span></div>
              <div class="mini-bot-tag" style="margin-top:8px">Sleep PC · Skips on failure</div>
            </div>
          </div>
          <div class="app-panel" style="margin-top:12px">
            <div class="app-panel-head">
              <span>Ordered game steps</span>
              <span class="mono" style="font-size:11px;color:var(--tertiary)">Crash-safe backups</span>
            </div>
            <div class="endgame-row">
              <span style="display:inline-flex;align-items:center;gap:7px"><span class="dot" style="background:var(--gold)"></span>1. Genshin Impact · Faded Theater</span>
              <span class="mono" style="font-size:11px;color:var(--tertiary)">BetterGI</span>
            </div>
            <div class="endgame-row">
              <span style="display:inline-flex;align-items:center;gap:7px"><span class="dot" style="background:var(--violet)"></span>2. Star Rail · Divergent Universe</span>
              <span class="mono" style="font-size:11px;color:var(--violet)">Sunday override</span>
            </div>
            <div class="endgame-row">
              <span style="display:inline-flex;align-items:center;gap:7px"><span class="dot" style="background:var(--sage)"></span>3. Zenless Zone Zero · Routine Cleanup</span>
              <span class="mono" style="font-size:11px;color:var(--tertiary)">OneDragon</span>
            </div>
          </div>
        </div>
      `;
      return;
    }

    const detailMap = {
      genshin: { name: "Genshin Impact", bot: "BetterGI", accent: "var(--gold)", res: "Original Resin", val: "148 / 200", pct: 74, target: "Faded Theater · Fragment of Harmonic Whimsy", sub: "4/4 Commissions · 5/5 Expeditions · Pity 64/90 (Guaranteed)" },
      hsr: { name: "Honkai: Star Rail", bot: "March7thAssistant", accent: "var(--violet)", res: "Trailblaze Power", val: "214 / 300", pct: 71, target: "Cavern of Corrosion · Path of Uncertainty", sub: "500/500 Daily Training · Divergent Universe Weekly Ready" },
      zzz: { name: "Zenless Zone Zero", bot: "OneDragon", accent: "var(--sage)", res: "Battery Charge", val: "182 / 240", pct: 76, target: "Routine Cleanup · Branch & Blade Song", sub: "400/400 Engagement · Video Store Open · Pity 72/90" },
      endfield: { name: "Arknights: Endfield", bot: "MaaEnd", accent: "var(--periwinkle)", res: "Sanity", val: "164 / 200", pct: 82, target: "Protocol Space · Auto Essence Farming", sub: "SKPort Connected · Dijiang Ship & Credit Store Automated" },
    };
    const d = detailMap[activeHeroTab] || detailMap.genshin;
    heroPane.innerHTML = `
      <div class="app-view-pane">
        <div class="app-header">
          <div>
            <h2>${d.name}</h2>
            <p>${d.sub}</p>
          </div>
          <span class="tac-tag"><i style="background:${d.accent}"></i>${d.bot} · Online</span>
        </div>
        <div class="app-panel" style="margin-top:14px">
          <div class="app-panel-head">
            <span>${d.res}</span>
            <span class="mono tabular" style="font-size:13px">${d.val}</span>
          </div>
          <div class="mini-bar" style="height:7px"><i style="width:${d.pct}%;background:${d.accent}"></i></div>
          <div style="margin-top:12px;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:12px;color:var(--secondary)">
            <span>Target: <strong style="color:var(--ink);font-weight:500">${d.target}</strong></span>
            <span class="mono" style="font-size:11px;color:var(--tertiary)">Synced just now</span>
          </div>
        </div>
        <div class="app-panel" style="margin-top:12px">
          <div class="app-panel-head">
            <span>Latest completion</span>
            <span class="mono" style="font-size:11px;color:var(--sage)">Completed · 04:08</span>
          </div>
          <p style="margin:0;font-size:12.5px;color:var(--secondary)">
            Completion screenshot saved locally, game exited cleanly, and summary forwarded to Discord webhook.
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
      if (heroStatusText) heroStatusText.textContent = "Sweep stopped · All 6 bots ready";
      renderHeroPane();
      return;
    }
    simRunning = true;
    simStep = 1;
    heroStatusPill?.classList.add("is-running");
    if (heroStatusText) heroStatusText.textContent = "Running Morning Sweep · Genshin Impact";
    renderHeroPane();

    simTimer = window.setInterval(() => {
      simStep += 1;
      if (simStep === 3 && heroStatusText) heroStatusText.textContent = "Running Morning Sweep · Star Rail";
      if (simStep === 4 && heroStatusText) heroStatusText.textContent = "Running Morning Sweep · ZZZ";
      if (sbDoneCount && sbDonePct && sbDoneBar) {
        const done = Math.min(6, 3 + Math.floor(simStep / 1.5));
        const pct = Math.round((done / 6) * 100);
        sbDoneCount.textContent = `${done}/6 completed`;
        sbDonePct.textContent = `${pct}%`;
        sbDoneBar.style.width = `${pct}%`;
      }
      if (simStep >= SIM_LOGS.length - 1) {
        simRunning = false;
        window.clearInterval(simTimer);
        heroStatusPill?.classList.remove("is-running");
        if (heroStatusText) heroStatusText.textContent = "Morning Sweep finished · Captures saved";
      }
      renderHeroPane();
    }, 1300);
  }

  document.querySelectorAll("[data-hero-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeHeroTab = btn.dataset.heroTab;
      document
        .querySelectorAll("[data-hero-tab]")
        .forEach((b) => b.classList.toggle("is-active", b.dataset.heroTab === activeHeroTab));
      renderHeroPane();
    });
  });
  renderHeroPane();

  /* ========================================================================
     5. ENDFIELD-INSPIRED 6-GAME DOSSIER DECK
     ======================================================================== */
  const DOSSIERS = {
    genshin: {
      num: "01",
      name: "Genshin Impact",
      bot: "BetterGI",
      accent: "#d6b46a",
      tagline: "Domain farming, Katheryne rewards, expeditions, auto-pick, and artifact salvage.",
      staminaLabel: "Original Resin",
      staminaVal: "148 / 200",
      staminaPct: 74,
      staminaNote: "3× 40-resin runs ready · full in 6h 56m",
      activeTarget: "Faded Theater · Fragment of Harmonic Whimsy",
      targetCat: "Artifact Domain",
      specs: [
        ["Bot Engine", "BetterGI (C# · Computer Vision)"],
        ["Live Telemetry", "HoYoLAB Real-Time Notes"],
        ["Endgame Tracked", "Abyss · Theater · Stygian"],
        ["Web Check-in & Codes", "Auto / 1-Click + Redeem Codes"],
        ["Banner Pity", "Local Chromium WebCache"],
        ["Graphics Editor", "Windows Registry + Unity CLI"],
      ],
      pills: ["Searchable Domain Picker", "Kazuha Drop Grouping", "Auto HDR Disable", "UID Mask"],
    },
    hsr: {
      num: "02",
      name: "Honkai: Star Rail",
      bot: "March7thAssistant",
      accent: "#a696d6",
      tagline: "Calyx, Cavern, Echo of War, Divergent Universe weeklies, and relic auto-salvage.",
      staminaLabel: "Trailblaze Power",
      staminaVal: "214 / 300",
      staminaPct: 71,
      staminaNote: "+1,240 Reserved Power · 500/500 Daily Training",
      activeTarget: "Cavern of Corrosion · Path of Uncertainty",
      targetCat: "Relic Cavern",
      specs: [
        ["Bot Engine", "March7thAssistant (Python)"],
        ["Live Telemetry", "HoYoLAB Real-Time Notes"],
        ["Endgame Tracked", "MoC · Pure Fiction · Apocalyptic"],
        ["Web Check-in & Codes", "Auto / 1-Click + Redeem Codes"],
        ["Banner Pity", "Local Chromium WebCache"],
        ["Graphics Editor", "GraphicsSettings_Model + DLSS"],
      ],
      pills: ["All 6 Stage Categories", "Sunday Weekly Override", "Borrow Support", "Auto Promo Codes"],
    },
    zzz: {
      num: "03",
      name: "Zenless Zone Zero",
      bot: "OneDragon",
      accent: "#82be90",
      tagline: "Scratch card, coffee, Video Store, Routine Cleanup, Hollow Zero, and Battery Charge plan.",
      staminaLabel: "Battery Charge",
      staminaVal: "182 / 240",
      staminaPct: 76,
      staminaNote: "76 HIA & Outpost stages mapped natively",
      activeTarget: "Routine Cleanup · Branch & Blade Song",
      targetCat: "Charge Plan #1",
      specs: [
        ["Bot Engine", "ZenlessZoneZero-OneDragon"],
        ["Live Telemetry", "HoYoLAB Real-Time Notes"],
        ["Endgame Tracked", "Shiyu Defense · Deadly Assault"],
        ["Web Check-in & Codes", "Auto / 1-Click + Redeem Codes"],
        ["Banner Pity", "Local Chromium WebCache"],
        ["Graphics Editor", "Resolution · FPS · Model Presets"],
      ],
      pills: ["5 Charge Plan Categories", "Exact RestoreChargeEnum", "Hollow Zero", "Ridu Weekly"],
    },
    endfield: {
      num: "04",
      name: "Arknights: Endfield",
      bot: "MaaEnd",
      accent: "#7e97b8",
      tagline: "Protocol Space Sanity clears, Auto Essence farming, Dijiang ship rewards, and delivery jobs.",
      staminaLabel: "Sanity",
      staminaVal: "164 / 200",
      staminaPct: 82,
      staminaNote: "SKPort Attendance + Protocol Pass synced",
      activeTarget: "Protocol Space · Auto Essence Farming",
      targetCat: "MaaEnd Preset",
      specs: [
        ["Bot Engine", "MaaEnd (MaaFramework)"],
        ["Live Telemetry", "SKPort Live API"],
        ["Endgame Tracked", "Daily & Protocol Pass"],
        ["Web Check-in", "Auto / 1-Click SKPort Attendance"],
        ["Controller Mode", "Win32 Foreground / Background"],
        ["Graphics Editor", "Quality Preset · Frame Gen"],
      ],
      pills: ["Protocol Space Runs", "Auto Essence", "Dijiang Base", "Credit Store"],
    },
    arknights: {
      num: "05",
      name: "Arknights",
      bot: "MAA",
      accent: "#eba5ad",
      tagline: "Stage farming, RIIC base shift rotation, public recruitment OCR, and Integrated Strategies.",
      staminaLabel: "Sanity",
      staminaVal: "112 / 135",
      staminaPct: 83,
      staminaNote: "Pauses live sync while Arknights.exe is open",
      activeTarget: "1-7 · Orirock Cube / Active Event Stage",
      targetCat: "MAA Auto-Fight",
      specs: [
        ["Bot Engine", "MAA (MaaAssistantArknights)"],
        ["Live Telemetry", "Yostar Passport (Email OTP)"],
        ["Endgame Tracked", "Weekly Annihilation (1,800)"],
        ["Base & Recruit", "RIIC Drones · 4 Recruit Slots"],
        ["Client Safety", "Local Sanity projection in-game"],
        ["Graphics Editor", "PC Client Performance & FPS"],
      ],
      pills: ["Integrated Strategies", "Expedited Plans", "Sanity Potions Cap", "YoStar EN / JP / KR"],
    },
    nikke: {
      num: "06",
      name: "Goddess of Victory: NIKKE",
      bot: "NIKKEAutoScript",
      accent: "#d49a6a",
      tagline: "Outpost Defense & Wipe Out, Bulletin Board, Arena, Simulation Room, Tribe Tower, and Interception.",
      staminaLabel: "Outpost Defense",
      staminaVal: "94%",
      staminaPct: 94,
      staminaNote: "BlaBlaLink Outpost & Campaign tracker",
      activeTarget: "Outpost Wipe Out · Anomaly Interception",
      targetCat: "NKAS Routine",
      specs: [
        ["Bot Engine", "NIKKEAutoScript (NKAS)"],
        ["Live Telemetry", "BlaBlaLink Companion"],
        ["Daily Modes", "Sim Room · Tower · Interception"],
        ["Social & Shops", "Advise · General & Arena Shop"],
        ["Server Support", "Global · JP · NA · KR · SEA"],
        ["Launch Controls", "Priority Boost & Unity CLI Flags"],
      ],
      pills: ["Wipe Out", "Rookie Arena", "Mission Pass", "Auto Cleanup"],
    },
  };

  const dossierStage = document.getElementById("dossier-stage");

  function renderDossier(id) {
    const d = DOSSIERS[id] || DOSSIERS.genshin;
    if (!dossierStage) return;

    dossierStage.innerHTML = `
      <div class="dossier-visual app-view-pane">
        <canvas class="dither-field" data-dither-mode="radial"></canvas>
        <span class="dossier-watermark" aria-hidden="true">${d.num}</span>

        <div class="dossier-v-top">
          <span class="tac-tag"><i style="background:${d.accent}"></i>DOSSIER ${d.num} · ${d.bot.toUpperCase()}</span>
          <h3 class="dossier-game-title">${d.name}</h3>
          <p class="dossier-game-sub">${d.tagline}</p>
        </div>

        <div class="dossier-v-mid">
          <div class="dossier-target-strip" style="--tab-accent:${d.accent}">
            <div style="min-width:0">
              <div class="dossier-target-label">ACTIVE FARMING TARGET // ${d.targetCat.toUpperCase()}</div>
              <div class="dossier-target-val">${d.activeTarget}</div>
            </div>
            <span class="mono" style="font-size:11px;color:${d.accent};flex-shrink:0">Config ›</span>
          </div>
        </div>

        <div class="dossier-v-bottom">
          <div class="dossier-stamina-card">
            <div class="dossier-stamina-top">
              <span style="font-size:12.5px;color:var(--secondary)">${d.staminaLabel}</span>
              <span class="dossier-stamina-big tabular" style="color:${d.accent}">${d.staminaVal}</span>
            </div>
            <div class="mini-bar" style="height:6px;margin-top:10px"><i style="width:${d.staminaPct}%;background:${d.accent}"></i></div>
            <div class="mono" style="margin-top:8px;font-size:11px;color:var(--tertiary)">${d.staminaNote}</div>
          </div>
        </div>
      </div>

      <div class="dossier-specs app-view-pane">
        <dl class="spec-list">
          ${d.specs
            .map(
              ([k, v]) => `
            <div class="spec-row">
              <dt>${k}</dt>
              <dd>${v}</dd>
            </div>`
            )
            .join("")}
        </dl>
        <div class="dossier-pills">
          ${d.pills.map((p) => `<span>${p}</span>`).join("")}
        </div>
      </div>
    `;

    dossierStage.querySelectorAll("canvas.dither-field").forEach(renderDitherField);
  }

  document.querySelectorAll("[data-dossier]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.dossier;
      document
        .querySelectorAll("[data-dossier]")
        .forEach((b) => b.classList.toggle("is-active", b === btn));
      renderDossier(id);
    });
  });
  renderDossier("genshin");

  /* ========================================================================
     6. INTERACTIVE VISUAL ROUTINES RESIN SIMULATOR + SLEEP GUARD DEMO
     ======================================================================== */
  const resinSlider = document.getElementById("resin-slider");
  const resinReadout = document.getElementById("resin-readout");
  const wbCondPill = document.getElementById("wb-cond-pill");
  const wbCondBody = document.getElementById("wb-cond-body");
  const wbGiNode = document.querySelector('[data-wb="genshin"]');
  const wbGiPill = document.getElementById("wb-gi-pill");
  const wbWireGi = document.getElementById("wb-wire-gi");
  const wbWireEnd = document.getElementById("wb-wire-end");

  function updateWorkbench(val) {
    const passes = val >= 160;
    if (resinReadout) {
      resinReadout.textContent = `${val} / 200`;
      resinReadout.style.color = passes ? "var(--sage)" : "var(--gold)";
    }
    if (wbCondPill) {
      wbCondPill.textContent = passes ? "True" : "False";
      wbCondPill.className = passes ? "fn-pill" : "fn-pill is-gold";
    }
    if (wbCondBody) {
      wbCondBody.innerHTML = passes
        ? `Resin ${val} ≥ 160<br/>Taking True branch`
        : `Resin ${val} &lt; 160<br/>Taking False branch (skip)`;
    }
    if (wbGiNode) {
      wbGiNode.classList.toggle("is-active", passes);
      wbGiNode.classList.toggle("is-skipped", !passes);
    }
    if (wbWireGi) wbWireGi.classList.toggle("is-bypass", !passes);
    if (wbWireEnd) wbWireEnd.classList.toggle("is-bypass", !passes);
    if (wbGiPill) {
      wbGiPill.textContent = passes ? "Runs" : "Skipped";
      wbGiPill.className = passes ? "fn-pill" : "fn-pill is-muted";
    }
  }

  if (resinSlider) {
    resinSlider.addEventListener("input", () => updateWorkbench(Number(resinSlider.value)));
    updateWorkbench(Number(resinSlider.value));
  }

  // Interactive sleep countdown demo
  let sleepSec = 24;
  let sleepPaused = false;
  const sleepLabel = document.getElementById("sleep-sec-label");
  const sleepBar = document.getElementById("sleep-bar");
  const sleepToggleBtn = document.getElementById("sleep-toggle-btn");

  function renderSleepDemo() {
    if (sleepLabel) {
      sleepLabel.textContent = `${sleepSec}s · ${sleepPaused ? "Resume" : "Pause"}`;
    }
    if (sleepBar) {
      sleepBar.style.width = `${Math.round((sleepSec / 30) * 100)}%`;
    }
  }
  sleepToggleBtn?.addEventListener("click", () => {
    sleepPaused = !sleepPaused;
    renderSleepDemo();
  });
  window.setInterval(() => {
    if (sleepPaused || prefersReducedMotion) return;
    sleepSec = sleepSec <= 1 ? 30 : sleepSec - 1;
    renderSleepDemo();
  }, 1000);

  /* ========================================================================
     7. INTERACTIVE TAILSCALE PHONE CONSOLE
     ======================================================================== */
  const phonePane = document.getElementById("phone-pane");
  let activePhoneTab = "console";
  let peekStamp = "Just now";

  const PHONE_BAR = `
    <div class="phone-statusbar">
      <span>9:41</span>
      <div class="phone-notch" aria-hidden="true"></div>
      <span style="color:var(--sage)">TS·HTTPS</span>
    </div>
  `;

  function renderPhone() {
    if (!phonePane) return;

    if (activePhoneTab === "console") {
      phonePane.innerHTML = `
        <div class="app-view-pane">
          ${PHONE_BAR}
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:12.5px;font-weight:500;padding-bottom:9px;border-bottom:1px solid var(--line-1)">
            <span>Live run console</span>
            <span class="mono" style="font-size:10.5px;color:var(--gold)">Running · 2m 14s</span>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">
            <span class="fn-pill">✓ Genshin</span>
            <span class="fn-pill is-gold">● Star Rail</span>
            <span class="fn-pill is-muted">ZZZ</span>
          </div>
          <div class="phone-console" style="margin-top:10px">
            <div style="color:var(--sage)">[04:01:12] BetterGI done · 3m 42s</div>
            <div>[04:01:15] Saved Genshin_0401.png</div>
            <div>[04:01:22] Launching March7th</div>
            <div style="color:var(--gold)">[04:02:40] Cavern clear (3/6)</div>
            <div>[04:03:08] Claimed Assignments</div>
            <div>[04:03:19] Spending TB Power…</div>
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;gap:8px">
          <button type="button" class="button is-small is-ghost" id="phone-jump-peek" style="flex:1">Peek screen</button>
          <span class="button is-small is-ghost" style="color:var(--rose);box-shadow:inset 0 0 0 1px rgba(235,165,173,0.3)">Stop</span>
        </div>
      `;
      document.getElementById("phone-jump-peek")?.addEventListener("click", () => setPhoneTab("peek"));
      return;
    }

    if (activePhoneTab === "peek") {
      phonePane.innerHTML = `
        <div class="app-view-pane">
          ${PHONE_BAR}
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:12.5px;font-weight:500;padding-bottom:9px;border-bottom:1px solid var(--line-1)">
            <span>Peek PC screen</span>
            <span class="mono" style="font-size:10.5px;color:var(--sage)" id="peek-stamp">${peekStamp}</span>
          </div>
          <div class="peek-screen" id="peek-screen-box" style="margin-top:12px">
            <div style="display:flex;justify-content:space-between;color:var(--secondary)">
              <span>StarRail.exe</span>
              <span style="color:var(--violet)">Auto-battle</span>
            </div>
            <div style="text-align:center;color:var(--ink);font-size:11.5px">
              Cavern of Corrosion · Wave 2 / 2
            </div>
            <div style="display:flex;justify-content:space-between;color:var(--tertiary)">
              <span>2560×1440</span>
              <span>TB Power: 80/300</span>
            </div>
          </div>
        </div>
        <button type="button" class="button is-small" id="peek-snap-btn" style="width:100%">Capture fresh frame</button>
      `;
      document.getElementById("peek-snap-btn")?.addEventListener("click", () => {
        const box = document.getElementById("peek-screen-box");
        const st = document.getElementById("peek-stamp");
        const now = new Date();
        peekStamp = now.toTimeString().slice(0, 8);
        if (st) st.textContent = peekStamp;
        if (box) {
          box.classList.remove("is-flash");
          void box.offsetWidth;
          box.classList.add("is-flash");
        }
      });
      return;
    }

    phonePane.innerHTML = `
      <div class="app-view-pane">
        ${PHONE_BAR}
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:12.5px;font-weight:500;padding-bottom:9px;border-bottom:1px solid var(--line-1)">
          <span>Discord Webhook</span>
          <span class="mono" style="font-size:10.5px;color:var(--violet)">#dailies</span>
        </div>
        <div style="margin-top:12px;border-radius:10px;background:#191820;border:1px solid var(--line-2);padding:12px;font-size:12px">
          <div style="font-weight:500;color:var(--ink)">Morning Sweep completed</div>
          <div style="margin-top:4px;color:var(--secondary);line-height:1.5">
            Genshin (3m 42s) · Star Rail (2m 58s) · ZZZ (2m 11s)<br/>
            3/3 succeeded · 0 failures
          </div>
          <div class="mono" style="margin-top:8px;font-size:10.5px;color:var(--sage)">+ Completion capture PNG attached</div>
        </div>
      </div>
      <div class="mono" style="font-size:10.5px;color:var(--tertiary);text-align:center">Also sends stamina cap &amp; endgame reminders</div>
    `;
  }

  function setPhoneTab(tab) {
    activePhoneTab = tab;
    document
      .querySelectorAll("[data-phone-tab]")
      .forEach((b) => b.classList.toggle("is-on", b.dataset.phoneTab === tab));
    renderPhone();
  }
  document.querySelectorAll("[data-phone-tab]").forEach((btn) => {
    btn.addEventListener("click", () => setPhoneTab(btn.dataset.phoneTab));
  });
  renderPhone();

  /* ========================================================================
     8. LIVE SURFACE TUNER + TECHNICAL ACCORDION
     ======================================================================== */
  const tunerName = document.getElementById("tuner-accent-name");
  document.querySelectorAll("[data-swatch]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const hex = btn.dataset.swatch;
      const name = btn.dataset.swatchName;
      document.documentElement.style.setProperty("--accent", hex);
      document
        .querySelectorAll("[data-swatch]")
        .forEach((b) => b.classList.toggle("is-on", b === btn));
      if (tunerName) tunerName.textContent = name;
    });
  });

  const toggleDither = document.getElementById("toggle-dither");
  if (toggleDither) {
    toggleDither.addEventListener("click", () => {
      ditherEnabled = toggleDither.getAttribute("aria-checked") !== "true";
      toggleDither.setAttribute("aria-checked", String(ditherEnabled));
      document.querySelectorAll("canvas.dither-field").forEach((c) => {
        c.style.opacity = ditherEnabled ? "" : "0";
      });
    });
  }

  // Accordion Q&A
  document.querySelectorAll(".faq-item .faq-trigger").forEach((trigger) => {
    trigger.addEventListener("click", () => {
      const item = trigger.closest(".faq-item");
      if (!item) return;
      const next = item.dataset.open !== "true";
      document.querySelectorAll(".faq-item").forEach((other) => {
        other.dataset.open = "false";
        other.querySelector(".faq-trigger")?.setAttribute("aria-expanded", "false");
      });
      item.dataset.open = String(next);
      trigger.setAttribute("aria-expanded", String(next));
    });
  });

  /* ========================================================================
     9. HALCYON BAYER 8x8 RISING RINGED PLANET (AsciiHorizon)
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
    let width = 0, height = 0, gw = 1, gh = 1;
    let imgData = null, data = null;
    let rafId = 0, inView = false, lastFrame = 0;
    const mouse = { nx: 0, ny: 0, active: false, sx: 0, sy: 0 };

    function cloudField(lon, lat, t) {
      const wx = Math.sin(lat * 4.2 + lon * 2.1 + t * 0.08) * 0.45;
      const wy = Math.cos(lon * 3.1 - lat * 2.6 - t * 0.06) * 0.35;
      const u = lon + wx, v = lat + wy;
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

      const orbR = Math.max(gw * 0.36, gh * 0.62);
      const invOrbR = 1 / orbR;
      const cx = gw * 0.51 + mouse.sx * 4.5;
      const cy = gh * 0.69 + orbR + mouse.sy * 3.0;
      const tiltRad = ((-17.5 + mouse.sx * 1.6) * Math.PI) / 180;
      const cosT = Math.cos(tiltRad), sinT = Math.sin(tiltRad);
      const invFlatten = 1 / (0.2 + mouse.sy * 0.01);
      const lLen = Math.hypot(-0.34, -0.84, 0.42);
      const lx0 = -0.34 / lLen, ly0 = -0.84 / lLen, lz0 = 0.42 / lLen;
      const maxStop = PALETTE.length - 1;

      let pIdx = 0;
      for (let gy = 0; gy < gh; gy++) {
        const dy = gy - cy, ny = gy / gh, bRow = (gy & 7) << 3;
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
          const isFront = rly <= 0;

          let skyLum = 0;
          if (rn > 0.995) {
            const s = hash2(gx, gy);
            if (s > 0.9938) {
              const tw = Math.pow(0.5 + 0.5 * Math.sin(t * (1 + (s - 0.99) * 320) + s * 800), 2);
              skyLum = 0.34 + tw * 0.64;
            } else if (s > 0.986 && ny < 0.72) {
              skyLum = 0.14;
            }
          }

          let atmoLum = 0;
          if (rn > 0.985 && rn < 1.36) {
            const sun = Math.max(0, (dx / Math.max(1, dist)) * lx0 + (dy / Math.max(1, dist)) * ly0 + 0.25);
            atmoLum = (Math.exp(-Math.pow((rn - 1) / 0.042, 2)) * 0.9 + Math.exp(-Math.pow((rn - 1) / 0.15, 2)) * 0.32) * Math.pow(sun, 0.85);
          }

          let ringLum = 0, ringMask = 0;
          if (ringR > 1.08 && ringR < 2.3) {
            const flow = ringPhi - t * (0.38 / Math.pow(Math.max(1, ringR), 0.72));
            const mainBand = Math.exp(-Math.pow((ringR - 1.38) / 0.14, 2));
            const cassini = 1 - 0.72 * Math.exp(-Math.pow((ringR - 1.56) / 0.045, 2));
            const outer = Math.exp(-Math.pow((ringR - 1.76) / 0.24, 2)) * 0.6;
            const grooves = 0.65 + 0.35 * Math.sin(ringR * 32 - t * 0.4 + Math.sin(flow * 3));
            ringLum = Math.min(1, (mainBand + outer * grooves) * cassini * (isFront ? 0.92 : 0.52));
            ringMask = Math.min(1, mainBand * 1.15 + outer * 0.7);
          }

          let lum = Math.max(skyLum, atmoLum);
          let solid = false;
          if (!isFront) lum = Math.max(lum, ringLum * 0.9);

          if (rn <= 1) {
            solid = true;
            const nxS = dx * invOrbR, nyS = dy * invOrbR, nzS = Math.sqrt(Math.max(0, 1 - rn * rn));
            const clouds = cloudField(Math.atan2(nxS, nzS) - t * 0.045, Math.asin(Math.max(-1, Math.min(1, nyS))), t);
            const ndl = nxS * lx0 + nyS * ly0 + nzS * lz0;
            const crescent = Math.pow(Math.max(0, (ndl - 0.12) / 0.88), 1.35);
            const fresnel = Math.pow(1 - nzS, 2.6) * Math.pow(Math.max(0, (ndl + 0.18) / 1.18), 1.1) * 1.1;
            const rim = Math.exp(-Math.pow((rn - 0.992) / 0.015, 2)) * 0.45;
            lum = Math.min(1, crescent * (0.28 + 0.9 * Math.pow(clouds, 1.2)) + fresnel + rim);
          }

          if (isFront && ringR > 1.06 && (ringMask > 0.16 || ringLum > 0.12)) {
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
            data[pIdx] = 14; data[pIdx + 1] = 13; data[pIdx + 2] = 17; data[pIdx + 3] = 242;
          } else {
            data[pIdx] = col[0]; data[pIdx + 1] = col[1]; data[pIdx + 2] = col[2]; data[pIdx + 3] = col[3];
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
      new IntersectionObserver(
        (entries) => {
          inView = Boolean(entries[0]?.isIntersecting);
          if (inView && !prefersReducedMotion && !rafId) {
            rafId = requestAnimationFrame((ts) => drawHorizon(ts, false));
          }
        },
        { threshold: 0.02 }
      ).observe(horizonCanvas);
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

  let resizeTimer = null;
  function handleResize() {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      renderAllDitherFields();
      renderAllWordmarks();
    }, 80);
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
