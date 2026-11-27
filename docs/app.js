/* ==========================================================================
   HALCYON — Interactive Gacha Companion Website
   Procedural Bayer Starfield Hero, Morphing Nav, Scroll Choreography,
   Official 6-Game Responsive Master-Detail, Interactive Visual Routine
   Workbench + Docked Inspector, Web Check-ins & Redeem Codes, Pity/Endgame,
   Discord/Tailscale Preview, and Bayer 8x8 Rising Ringed Planet.
   ========================================================================== */

(() => {
  /* ========================================================================
     0. RELEASE MODE SWITCH (Flip "unreleased" -> "released" on launch day!)
     ======================================================================== */
  const RELEASE_MODE = "unreleased"; // "unreleased" | "released"

  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.documentElement.classList.add("has-reveal");

  /* Cozy Dark Toast Helper */
  const toastEl = document.getElementById("site-toast");
  let toastTimer = null;
  function showToast(message) {
    if (!toastEl) return;
    toastEl.innerHTML = `<span class="site-toast-dot" aria-hidden="true"></span><span>${message}</span>`;
    toastEl.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.classList.remove("is-visible");
    }, 3400);
  }

  /* Apply Release Mode to Install Buttons & Halcyon Repo Links */
  const DL_ICON_SVG = `<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line>`;
  const CLOCK_ICON_SVG = `<circle cx="12" cy="12" r="9"></circle><polyline points="12 7 12 12 15 14"></polyline>`;

  function applyReleaseMode() {
    const isReleased = RELEASE_MODE === "released";
    document.querySelectorAll("[data-release-role]").forEach((el) => {
      const role = el.getAttribute("data-release-role");
      const releasedHref = el.getAttribute("data-released-href") || "#";
      const releasedLabel = el.getAttribute("data-released-label");
      const unreleasedLabel = el.getAttribute("data-unreleased-label");
      const labelTarget = el.querySelector(".btn-label") || el;
      const iconTarget = el.querySelector(".btn-icon-dl");

      if (isReleased) {
        el.setAttribute("href", releasedHref);
        el.setAttribute("target", "_blank");
        el.setAttribute("rel", "noopener noreferrer");
        if (releasedLabel) labelTarget.textContent = releasedLabel;
        if (iconTarget) iconTarget.innerHTML = DL_ICON_SVG;
      } else {
        el.setAttribute("href", "#download");
        el.removeAttribute("target");
        el.removeAttribute("rel");
        if (unreleasedLabel) labelTarget.textContent = unreleasedLabel;
        if (iconTarget) iconTarget.innerHTML = CLOCK_ICON_SVG;
        el.addEventListener("click", (e) => {
          e.preventDefault();
          if (role === "install") {
            showToast("Halcyon isn't released yet — Windows installer coming soon.");
          } else if (role === "releases") {
            showToast("Public releases & MSI builds will appear here at launch.");
          } else {
            showToast("Halcyon's GitHub repository is private until public release.");
          }
        });
      }
    });

    document.querySelectorAll("[data-release-meta]").forEach((el) => {
      const text = isReleased ? el.getAttribute("data-released-text") : el.getAttribute("data-unreleased-text");
      if (text) el.textContent = text;
    });
  }
  applyReleaseMode();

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
     1. STICKY TOPBAR, SCROLL-SPY & MORPHING HAMBURGER-TO-X MENU
     ======================================================================== */
  const topbar = document.getElementById("topbar");
  const burgerBtn = document.getElementById("burger-btn");
  const mobileMenu = document.getElementById("mobile-menu");
  const navLinks = Array.from(document.querySelectorAll(".nav-links a"));
  const spySections = navLinks
    .map((a) => document.querySelector(a.getAttribute("href")))
    .filter(Boolean);

  function setMenu(open) {
    if (!topbar || !burgerBtn) return;
    topbar.classList.toggle("is-open", open);
    burgerBtn.setAttribute("aria-expanded", String(open));
    burgerBtn.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  }

  if (burgerBtn) {
    burgerBtn.addEventListener("click", () => {
      setMenu(!topbar.classList.contains("is-open"));
    });
  }
  if (mobileMenu) {
    mobileMenu.querySelectorAll("a").forEach((a) => {
      a.addEventListener("click", () => setMenu(false));
    });
  }
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") setMenu(false);
  });

  const heroCanvasEl = document.getElementById("hero-sky-canvas");

  function onScroll() {
    const y = window.scrollY;
    if (topbar) {
      topbar.classList.toggle("is-top", y < 20);
    }
    if (heroCanvasEl && !prefersReducedMotion && y < 900) {
      heroCanvasEl.style.transform = `translate3d(0, ${(y * 0.14).toFixed(1)}px, 0)`;
    }

    let activeId = "";
    for (const sec of spySections) {
      if (sec.getBoundingClientRect().top <= window.innerHeight * 0.36) {
        activeId = sec.id;
      }
    }
    navLinks.forEach((a) => {
      a.classList.toggle("is-current", activeId !== "" && a.getAttribute("href") === `#${activeId}`);
    });
  }
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  /* ========================================================================
     2. APPLE-STYLE PROGRESSIVE SCROLL REVEALS & BAR ANIMATIONS
     ======================================================================== */
  const revealEls = Array.from(document.querySelectorAll(".reveal"));
  const perfBarsEl = document.getElementById("perf-bars");

  if (!prefersReducedMotion && "IntersectionObserver" in window) {
    const revealIO = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-in");
            revealIO.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.06, rootMargin: "0px 0px -36px 0px" }
    );
    revealEls.forEach((el) => revealIO.observe(el));

    if (perfBarsEl) {
      const barsIO = new IntersectionObserver(
        (entries) => {
          if (entries[0]?.isIntersecting) {
            perfBarsEl.classList.add("is-bars-in");
            barsIO.unobserve(perfBarsEl);
          }
        },
        { threshold: 0.18 }
      );
      barsIO.observe(perfBarsEl);
    }
  } else {
    revealEls.forEach((el) => el.classList.add("is-in"));
    if (perfBarsEl) perfBarsEl.classList.add("is-bars-in");
  }

  /* ========================================================================
     3. GLIDING SEGMENTED CONTROLS
     ======================================================================== */
  function positionSegThumb(container, instant = false) {
    if (!container) return;
    const thumb = container.querySelector(".seg-thumb");
    const active = container.querySelector("button.is-on");
    if (!thumb || !active) return;
    if (instant) thumb.classList.add("is-instant");
    thumb.style.width = `${active.offsetWidth}px`;
    thumb.style.transform = `translate3d(${active.offsetLeft}px, 0, 0)`;
    if (instant) {
      requestAnimationFrame(() => thumb.classList.remove("is-instant"));
    }
  }

  const segControls = Array.from(document.querySelectorAll(".seg-control"));
  function syncAllSegControls() {
    segControls.forEach((c) => positionSegThumb(c, true));
  }
  syncAllSegControls();
  window.addEventListener("resize", syncAllSegControls);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(syncAllSegControls);
  }

  /* ========================================================================
     3B. NON-UNIFORM ORGANIC BAYER 8x8 DITHERED PAGE ATMOSPHERE
     ======================================================================== */
  const pageDitherEl = document.getElementById("page-dither-canvas");
  if (pageDitherEl) {
    const pctx = pageDitherEl.getContext("2d", { alpha: true });
    const pbuf = document.createElement("canvas");
    const pbctx = pbuf.getContext("2d", { alpha: true });
    const CELL = 3;
    let pw = 0, ph = 0, pgw = 1, pgh = 1;
    let pImg = null, pData = null;
    let pendingScrollDraw = false;

    function resizePageDither() {
      pw = Math.max(1, window.innerWidth);
      ph = Math.max(1, window.innerHeight);
      pageDitherEl.width = pw;
      pageDitherEl.height = ph;
      pgw = Math.max(1, Math.ceil(pw / CELL));
      pgh = Math.max(1, Math.ceil(ph / CELL));
      pbuf.width = pgw;
      pbuf.height = pgh;
      pImg = pbctx.createImageData(pgw, pgh);
      pData = pImg.data;
      drawPageDither(prefersReducedMotion ? 0 : window.scrollY);
    }

    const heroSectionEl = document.querySelector(".hero");

    function drawPageDither(scrollY) {
      if (!pImg || !pData || !pctx || !pbctx) return;
      const sy = scrollY * 0.00055;
      const heroBottom = heroSectionEl ? heroSectionEl.offsetTop + heroSectionEl.offsetHeight : 640;
      let idx = 0;

      for (let gy = 0; gy < pgh; gy++) {
        const docY = gy * CELL + scrollY;
        const heroClear = Math.max(0, Math.min(1, (docY - heroBottom) / 220));
        if (heroClear <= 0.001) {
          for (let gx = 0; gx < pgw; gx++, idx += 4) {
            pData[idx] = 0; pData[idx + 1] = 0; pData[idx + 2] = 0; pData[idx + 3] = 0;
          }
          continue;
        }
        const ny = gy / Math.max(1, pgh - 1);
        const wy = ny * 2.25 + sy;
        const bRow = (gy & 7) << 3;

        for (let gx = 0; gx < pgw; gx++, idx += 4) {
          const nx = gx / Math.max(1, pgw - 1);
          const wx = nx * 2.6;
          const bayer = (BAYER8[bRow + (gx & 7)] + 0.5) / 64;

          // Domain-warped organic drift (non-uniform flowing wisps, large quiet dark voids)
          const warpX = Math.sin(wy * 1.7 + wx * 0.9) * 0.55 + Math.cos(wy * 2.9 - wx * 1.4) * 0.25;
          const warpY = Math.cos(wx * 1.5 - wy * 1.2) * 0.5 + Math.sin(wx * 2.6 + wy * 1.8) * 0.22;
          const u = wx + warpX;
          const v = wy + warpY;

          // Asymmetric flowing ridge + secondary whisper pocket
          const ridgeA = Math.sin(u * 1.65 - v * 1.35) * Math.cos(v * 1.25 + u * 0.75);
          const ridgeB = Math.sin(u * 3.1 + v * 2.4 + 1.1) * 0.38;
          const cloud = ridgeA * 0.72 + ridgeB;

          // Subtle curved orbital contour sweeping along page flanks
          const ox = nx - 0.88;
          const oy = (ny + sy * 0.45) - 0.52;
          const oDist = Math.hypot(ox * 1.25, oy * 0.85);
          const orbitalArc = Math.exp(-Math.pow((oDist - 0.64) / 0.14, 2)) * 0.32;

          // Keep center reading lane calmer than outer flanks
          const centerCalm = 0.62 + 0.38 * Math.min(1, Math.abs(nx - 0.5) * 1.9);

          // Smooth non-uniform density — starts strictly below the hero banner with zero hard contour edges
          const raw = (cloud * 0.48 + orbitalArc - 0.16) * centerCalm * heroClear;
          const density = Math.max(0, Math.min(0.68, raw));

          if (density > bayer * 0.85) {
            const warmMix = Math.max(0, Math.min(1, (cloud - 0.1) * 1.15)) * (nx < 0.56 ? 0.85 : 0.45);
            const tLum = Math.min(1, density / 0.55);
            pData[idx] = Math.round(142 + warmMix * 74 + tLum * 20);
            pData[idx + 1] = Math.round(138 + warmMix * 58 + tLum * 16);
            pData[idx + 2] = Math.round(166 - warmMix * 10 + tLum * 18);
            pData[idx + 3] = Math.round(16 + tLum * 26);
          } else {
            pData[idx] = 0;
            pData[idx + 1] = 0;
            pData[idx + 2] = 0;
            pData[idx + 3] = 0;
          }
        }
      }

      pbctx.putImageData(pImg, 0, 0);
      pctx.clearRect(0, 0, pw, ph);
      pctx.imageSmoothingEnabled = false;
      pctx.drawImage(pbuf, 0, 0, pgw, pgh, 0, 0, pgw * CELL, pgh * CELL);
    }

    let pdResizeTimer = null;
    window.addEventListener("resize", () => {
      window.clearTimeout(pdResizeTimer);
      pdResizeTimer = window.setTimeout(resizePageDither, 90);
    });

    if (!prefersReducedMotion) {
      window.addEventListener(
        "scroll",
        () => {
          if (pendingScrollDraw) return;
          pendingScrollDraw = true;
          requestAnimationFrame(() => {
            pendingScrollDraw = false;
            drawPageDither(window.scrollY);
          });
        },
        { passive: true }
      );
    }
    resizePageDither();
  }

  /* ========================================================================
     4. PROCEDURAL HERO STARFIELD + BAYER 8x8 FALLOFF CANVAS
     ======================================================================== */
  if (heroCanvasEl) {
    const hctx = heroCanvasEl.getContext("2d", { alpha: true });
    const hbuf = document.createElement("canvas");
    const hbctx = hbuf.getContext("2d", { alpha: true });
    const PIXEL = 3;
    let hw = 0, hh = 0, hgw = 1, hgh = 1;
    let hImg = null, hData = null;
    let hRaf = 0, hInView = true, hLast = 0;

    function resizeHeroSky() {
      const rect = heroCanvasEl.getBoundingClientRect();
      hw = Math.max(1, Math.floor(rect.width));
      hh = Math.max(1, Math.floor(rect.height));
      heroCanvasEl.width = hw;
      heroCanvasEl.height = hh;
      hgw = Math.max(1, Math.ceil(hw / PIXEL));
      hgh = Math.max(1, Math.ceil(hh / PIXEL));
      hbuf.width = hgw;
      hbuf.height = hgh;
      hImg = hbctx.createImageData(hgw, hgh);
      hData = hImg.data;
      drawHeroSky(performance.now(), true);
    }

    function drawHeroSky(now, forceOnce = false) {
      if (!hImg || !hData || !hctx || !hbctx) return;
      if (!forceOnce && (!hInView || document.hidden)) {
        hRaf = 0;
        return;
      }
      if (!forceOnce && !prefersReducedMotion && now - hLast < 60) {
        hRaf = requestAnimationFrame((ts) => drawHeroSky(ts, false));
        return;
      }
      hLast = now;

      const t = prefersReducedMotion ? 1.5 : now * 0.001;
      let p = 0;
      for (let gy = 0; gy < hgh; gy++) {
        const ny = gy / hgh;
        const bRow = (gy & 7) << 3;
        const horizonGlow = Math.exp(-Math.pow((ny - 0.72) / 0.28, 2)) * 0.14;
        const fadeOut = ny > 0.8 ? Math.max(0, 1 - (ny - 0.8) / 0.2) : 1;

        for (let gx = 0; gx < hgw; gx++, p += 4) {
          const nx = gx / hgw;
          const bayer = (BAYER8[bRow + (gx & 7)] + 0.5) / 64;
          const s = hash2(gx + 17, gy + 31);

          let r = 0, g = 0, b = 0, a = 0;

          const arch = Math.exp(-Math.pow((nx - 0.68) / 0.42, 2)) * horizonGlow * fadeOut;
          if (arch > bayer * 0.65) {
            r = 166; g = 158; b = 192; a = 24;
          }

          if (ny < 0.86) {
            if (s > 0.9964) {
              const tw = 0.45 + 0.55 * Math.sin(t * (0.9 + (s - 0.996) * 420) + s * 900);
              const warm = hash2(gx + 99, gy + 5) > 0.55;
              r = warm ? 236 : 196;
              g = warm ? 225 : 206;
              b = warm ? 202 : 228;
              a = Math.round((85 + tw * 135) * fadeOut);
            } else if (s > 0.9918) {
              r = 198; g = 194; b = 204;
              a = Math.round(42 * fadeOut);
            }
          }

          hData[p] = r;
          hData[p + 1] = g;
          hData[p + 2] = b;
          hData[p + 3] = a;
        }
      }

      hbctx.putImageData(hImg, 0, 0);
      hctx.clearRect(0, 0, hw, hh);
      hctx.imageSmoothingEnabled = false;
      hctx.drawImage(hbuf, 0, 0, hgw, hgh, 0, 0, hgw * PIXEL, hgh * PIXEL);

      if (!forceOnce && !prefersReducedMotion) {
        hRaf = requestAnimationFrame((ts) => drawHeroSky(ts, false));
      }
    }

    if ("IntersectionObserver" in window) {
      new IntersectionObserver(
        (entries) => {
          hInView = Boolean(entries[0]?.isIntersecting);
          if (hInView && !prefersReducedMotion && !hRaf) {
            hRaf = requestAnimationFrame((ts) => drawHeroSky(ts, false));
          }
        },
        { threshold: 0.02 }
      ).observe(heroCanvasEl);
    }

    resizeHeroSky();
    window.addEventListener("resize", resizeHeroSky);
  }

  /* ========================================================================
     5. LIVE SERVER RESET CLOCK & INTERACTIVE MORNING RUN SIMULATOR
     ======================================================================== */
  const REGIONS = {
    asia: { offset: 8, label: "Next server reset · Asia (04:00)" },
    na: { offset: -5, label: "Next server reset · America (04:00)" },
    eu: { offset: 1, label: "Next server reset · Europe (04:00)" },
  };
  let activeRegion = "asia";

  const clockEl = document.getElementById("hero-reset-clock");
  const clockSubEl = document.getElementById("hero-reset-sub");

  function getResetCountdown(utcOffsetHours) {
    const now = new Date();
    const serverMs = now.getTime() + utcOffsetHours * 3600000;
    const serverNow = new Date(serverMs);
    const nextReset = new Date(
      Date.UTC(serverNow.getUTCFullYear(), serverNow.getUTCMonth(), serverNow.getUTCDate(), 4, 0, 0)
    );
    if (serverNow.getUTCHours() >= 4) {
      nextReset.setUTCDate(nextReset.getUTCDate() + 1);
    }
    const diff = Math.max(0, Math.floor((nextReset.getTime() - serverMs) / 1000));
    const h = String(Math.floor(diff / 3600)).padStart(2, "0");
    const m = String(Math.floor((diff % 3600) / 60)).padStart(2, "0");
    const s = String(diff % 60).padStart(2, "0");
    return `${h}:${m}:${s}`;
  }

  function tickClock() {
    if (clockEl) clockEl.textContent = getResetCountdown(REGIONS[activeRegion].offset);
    if (clockSubEl) clockSubEl.textContent = REGIONS[activeRegion].label;
  }

  document.querySelectorAll("[data-region]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeRegion = btn.getAttribute("data-region") || "asia";
      const seg = btn.closest(".seg-control");
      seg?.querySelectorAll("button").forEach((b) => {
        const on = b === btn;
        b.classList.toggle("is-on", on);
        b.setAttribute("aria-selected", String(on));
      });
      positionSegThumb(seg, false);
      tickClock();
      if (clockEl && !prefersReducedMotion) {
        clockEl.classList.remove("is-tick");
        void clockEl.offsetWidth;
        clockEl.classList.add("is-tick");
      }
    });
  });
  tickClock();
  window.setInterval(tickClock, 1000);

  const HERO_STAMINA = [
    { id: "genshin", name: "Genshin Impact", icon: "./assets/icon-genshin.jpg", accent: "#d6b46a", cur: 148, max: 200, after: 28, unit: "Resin", task: "Farming Whimsy Domain..." },
    { id: "hsr", name: "Honkai: Star Rail", icon: "./assets/icon-hsr.jpg", accent: "#a696d6", cur: 214, max: 300, after: 14, unit: "Power", task: "Clearing Cavern of Corrosion..." },
    { id: "zzz", name: "Zenless Zone Zero", icon: "./assets/icon-zzz.jpg", accent: "#82be90", cur: 182, max: 240, after: 22, unit: "Battery", task: "Coffee, scratch card & HIA..." },
    { id: "endfield", name: "Arknights: Endfield", icon: "./assets/icon-endfield.jpg", accent: "#7e97b8", cur: 205, max: 240, after: 45, unit: "Sanity", task: "Collecting factory output..." },
  ];

  const staminaListEl = document.getElementById("hero-stamina-list");
  const runBtnEl = document.getElementById("hero-run-btn");
  const sweepBadgeEl = document.getElementById("hero-sweep-badge");
  const sweepLogEl = document.getElementById("hero-sweep-log");

  let sweepTimer = null;
  let sweepIndex = -1;

  function renderHeroStamina() {
    if (!staminaListEl) return;
    staminaListEl.innerHTML = HERO_STAMINA.map((g, idx) => {
      const isRunning = sweepIndex === idx;
      const isDone = sweepIndex > idx || sweepIndex === 4;
      const val = isDone ? g.after : g.cur;
      const pct = Math.round((val / g.max) * 100);
      const stateLabel = isRunning ? "Running" : isDone ? "Done" : "Queued";
      const stateClass = isRunning ? "is-run" : isDone ? "is-done" : "";

      return `
        <div class="cc-row ${isRunning ? "is-active" : ""}">
          <img src="${g.icon}" alt="" class="cc-row-thumb" />
          <div class="cc-row-mid">
            <div class="cc-row-head">
              <span class="cc-row-name">${g.name}</span>
              <span class="cc-row-val mono tabular">${val}/${g.max} ${g.unit}</span>
            </div>
            <div class="cc-bar"><i style="width: ${pct}%; background: ${g.accent}"></i></div>
          </div>
          <span class="cc-row-state ${stateClass}">${stateLabel}</span>
        </div>
      `;
    }).join("");
  }

  function stopSweep(resetToIdle) {
    if (sweepTimer) {
      window.clearInterval(sweepTimer);
      sweepTimer = null;
    }
    if (resetToIdle) {
      sweepIndex = -1;
      if (sweepBadgeEl) {
        sweepBadgeEl.textContent = "Ready for 4:00 AM";
        sweepBadgeEl.classList.remove("is-running");
      }
      if (sweepLogEl) sweepLogEl.textContent = "All daily check-ins claimed · 4 of 4";
    }
    if (runBtnEl) {
      runBtnEl.classList.remove("is-stop");
      runBtnEl.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg><span>${sweepIndex === 4 ? "Run again" : "Try morning run"}</span>`;
    }
    renderHeroStamina();
  }

  if (runBtnEl) {
    runBtnEl.addEventListener("click", () => {
      if (sweepTimer) {
        stopSweep(true);
        return;
      }
      sweepIndex = 0;
      if (sweepBadgeEl) {
        sweepBadgeEl.textContent = "Running sweep...";
        sweepBadgeEl.classList.add("is-running");
      }
      if (sweepLogEl) sweepLogEl.textContent = HERO_STAMINA[0].task;
      runBtnEl.classList.add("is-stop");
      runBtnEl.innerHTML = `<span>Stop preview</span>`;
      renderHeroStamina();

      sweepTimer = window.setInterval(() => {
        sweepIndex += 1;
        if (sweepIndex >= HERO_STAMINA.length) {
          sweepIndex = 4;
          if (sweepBadgeEl) {
            sweepBadgeEl.textContent = "All 4 finished";
            sweepBadgeEl.classList.remove("is-running");
          }
          if (sweepLogEl) sweepLogEl.textContent = "Discord summary sent · 4 captures saved";
          stopSweep(false);
          return;
        }
        if (sweepLogEl) sweepLogEl.textContent = HERO_STAMINA[sweepIndex].task;
        renderHeroStamina();
      }, 1300);
    });
  }
  renderHeroStamina();

  /* ========================================================================
     6. OFFICIAL 6-GAME RESPONSIVE MASTER-DETAIL SHOWCASE
     ======================================================================== */
  const GAMES = [
    {
      id: "genshin",
      name: "Genshin Impact",
      bot: "BetterGI",
      accent: "#d6b46a",
      icon: "./assets/icon-genshin.jpg",
      banner: "./assets/banner-genshin.jpg",
      pos: "50% 30%",
      blurb:
        "Pick your favorite artifact or talent domain from a searchable list — Halcyon handles Resin spending, Katheryne rewards, expeditions, and auto-salvage while you sleep.",
      meterLabel: "Original Resin",
      meterVal: "148 / 200",
      meterPct: 74,
      meterLeft: "Farming: Faded Theater (Whimsy)",
      meterRight: "Full in 6h 56m",
      tasks: [
        "Spends Original or Condensed Resin at your chosen artifact, talent, or weapon domain",
        "Claims Daily Commissions from Katheryne and re-dispatches expeditions",
        "Tracks Spiral Abyss, Imaginarium Theater, Stygian Onslaught, and 5★ wish pity",
        "Auto-claims daily HoYoLAB check-ins and redeems livestream codes in one click",
      ],
      tags: ["Searchable domain picker", "Auto-pick & salvage", "UID mask for captures", "Auto HDR toggle"],
    },
    {
      id: "hsr",
      name: "Honkai: Star Rail",
      bot: "March7thAssistant",
      accent: "#a696d6",
      icon: "./assets/icon-hsr.jpg",
      banner: "./assets/banner-hsr.jpg",
      pos: "50% 42%",
      blurb:
        "Clear Trailblaze Power every morning, enable weekly Divergent Universe on Sundays only, and track Memory of Chaos, Pure Fiction, and Apocalyptic Shadow resets.",
      meterLabel: "Trailblaze Power",
      meterVal: "214 / 300",
      meterPct: 71,
      meterLeft: "Farming: Path of Dreamdive",
      meterRight: "Reserved: 1,420",
      tasks: [
        "Farms your chosen Cavern of Corrosion, Planar Ornament, Trace Calyx, or Echo of War",
        "Collects Daily Training points, Assignments, and Nameless Honor rewards",
        "Supports per-routine overrides (like enabling weekly Divergent Universe on Sundays)",
        "Tracks 5★ warp pity plus Memory of Chaos, Pure Fiction & Apocalyptic Shadow",
      ],
      tags: ["All 6 instance types", "Sunday DU override", "Reserved Power tracking", "1-click redeem codes"],
    },
    {
      id: "zzz",
      name: "Zenless Zone Zero",
      bot: "OneDragon",
      accent: "#82be90",
      icon: "./assets/icon-zzz.jpg",
      banner: "./assets/banner-zzz.jpg",
      pos: "55% 22%",
      blurb:
        "Opens Random Play, grabs your daily coffee and scratch card, and spends Battery Charge across all 76 HIA, Routine Cleanup, Expert Challenge, and Notorious Hunt stages.",
      meterLabel: "Battery Charge",
      meterVal: "182 / 240",
      meterPct: 76,
      meterLeft: "Farming: Monster & Weirdo (Cleanup)",
      meterRight: "Coffee: Tin Master ready",
      tasks: [
        "Opens your Video Store, grabs daily Coffee, scratches Howl's card, and collects Errands",
        "Spends Battery Charge on any of OneDragon's 76 HIA & Routine Cleanup stages",
        "Tracks Shiyu Defense & Deadly Assault timers alongside S-Rank Signal Search pity",
        "Optionally uses Backup Battery or Ether Batteries when you want extra runs",
      ],
      tags: ["All 76 stages built-in", "Daily coffee & scratch", "Backup Battery control", "Auto-close on finish"],
    },
    {
      id: "endfield",
      name: "Arknights: Endfield",
      bot: "MaaEnd",
      accent: "#7e97b8",
      icon: "./assets/icon-endfield.jpg",
      banner: "./assets/banner-endfield.jpg",
      pos: "50% 45%",
      blurb:
        "Keeps your Talos-II factory humming and Sanity spent automatically via MaaEnd, paired with live SKPort Sanity telemetry and daily web check-ins.",
      meterLabel: "Sanity",
      meterVal: "205 / 240",
      meterPct: 85,
      meterLeft: "AIC Factory · Valley IV online",
      meterRight: "SKPort synced",
      tasks: [
        "Runs MaaEnd headless dailies for Sanity spending, deliveries, and AIC factory tasks",
        "Syncs live Sanity and daily activity progress straight from SKPort",
        "Auto-claims daily SKPort check-ins alongside your HoYoLAB games",
        "Saves completion captures and Discord run summaries automatically",
      ],
      tags: ["MaaEnd integration", "SKPort live notes", "Auto web check-in", "Clean post-run close"],
    },
    {
      id: "arknights",
      name: "Arknights",
      bot: "MAA",
      accent: "#eba5ad",
      icon: "./assets/icon-arknights.jpg",
      banner: "./assets/banner-arknights.jpg",
      pos: "50% 48%",
      blurb:
        "Rotates your Rhodes Island base shifts, clears 1-7 or active event stages, picks high-rarity Recruitment tags, and wraps up weekly Annihilation with MAA.",
      meterLabel: "Sanity",
      meterVal: "118 / 135",
      meterPct: 87,
      meterLeft: "Stage: 1-7 / Active Event",
      meterRight: "RIIC shifts balanced",
      tasks: [
        "Rotates tired Operators in RIIC Trading Posts, Factories, and Dormitories",
        "Spends Sanity on your chosen farm stage and runs weekly Annihilation",
        "Auto-selects high-rarity Recruitment tags and visits friend Clue Exchanges",
        "Monitors live Yostar Sanity so you know when your base needs attention",
      ],
      tags: ["RIIC base shifts", "Smart recruitment", "Event stage ready", "Yostar Sanity sync"],
    },
    {
      id: "nikke",
      name: "NIKKE",
      fullName: "GODDESS OF VICTORY: NIKKE",
      bot: "NIKKEAutoScript",
      accent: "#d49a6a",
      icon: "./assets/icon-nikke.jpg",
      banner: "./assets/banner-nikke.jpg",
      pos: "50% 28%",
      blurb:
        "Collects Outpost Defense loot before it caps, clears Simulation Room, Tribe Tower, and Rookie Arena, and handles Advise sessions through NIKKEAutoScript.",
      meterLabel: "Outpost Defense",
      meterVal: "92% full",
      meterPct: 92,
      meterLeft: "Daily: Outpost + Sim Room + Arena",
      meterRight: "BlaBlaLink synced",
      tasks: [
        "Collects Outpost Defense rewards, sends Friend Points, and clears Dispatch missions",
        "Runs Simulation Room, Interception, Tribe Tower, and Rookie Arena automatically",
        "Handles Daily Shop freebies and Nikke Advise sessions",
        "Pairs with BlaBlaLink status checks and completion captures",
      ],
      tags: ["Outpost collection", "Sim Room & Tower", "Rookie Arena", "BlaBlaLink sync"],
    },
  ];

  let selectedGameId = "genshin";
  const gameGridEl = document.getElementById("game-grid");
  const spotlightEl = document.getElementById("game-spotlight");

  function renderGameGrid() {
    if (!gameGridEl) return;
    gameGridEl.innerHTML = GAMES.map((g) => {
      const selected = g.id === selectedGameId;
      return `
        <button
          type="button"
          class="game-card ${selected ? "is-selected" : ""}"
          role="tab"
          aria-selected="${selected}"
          aria-controls="game-spotlight"
          data-game-id="${g.id}"
          style="--card-accent: ${g.accent}"
        >
          <img src="${g.banner}" alt="" class="game-card-art" style="object-position: ${g.pos}" loading="lazy" />
          <div class="game-card-scrim"></div>
          <div class="game-card-body">
            <img src="${g.icon}" alt="" class="game-card-icon" loading="lazy" />
            <div class="game-card-meta">
              <h3 class="game-card-title">${g.name}</h3>
              <div class="game-card-sub">
                <span class="game-card-dot" aria-hidden="true"></span>
                <span>${g.bot}</span>
              </div>
            </div>
            <span class="game-card-indicator" aria-hidden="true">✓</span>
          </div>
        </button>
      `;
    }).join("");

    const buttons = Array.from(gameGridEl.querySelectorAll("[data-game-id]"));
    buttons.forEach((btn, idx) => {
      btn.addEventListener("click", () => {
        const nextId = btn.getAttribute("data-game-id") || "genshin";
        if (nextId === selectedGameId) return;
        selectedGameId = nextId;
        updateSelectedGame(btn);
      });
      btn.addEventListener("keydown", (e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        const nextIdx = (idx + (e.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
        const targetBtn = buttons[nextIdx];
        targetBtn.focus();
        selectedGameId = targetBtn.getAttribute("data-game-id") || "genshin";
        updateSelectedGame(targetBtn);
      });
    });
  }

  function updateSelectedGame(clickedBtn) {
    if (gameGridEl) {
      gameGridEl.querySelectorAll("[data-game-id]").forEach((b) => {
        const isSel = b.getAttribute("data-game-id") === selectedGameId;
        b.classList.toggle("is-selected", isSel);
        b.setAttribute("aria-selected", String(isSel));
      });
    }
    if (clickedBtn && window.innerWidth <= 640) {
      clickedBtn.scrollIntoView({ behavior: prefersReducedMotion ? "auto" : "smooth", inline: "center", block: "nearest" });
    }
    renderSpotlight(true);
  }

  function renderSpotlight(animate = false) {
    if (!spotlightEl) return;
    const g = GAMES.find((x) => x.id === selectedGameId) || GAMES[0];
    const writeContent = () => {
      spotlightEl.innerHTML = `
        <div class="spot-visual">
          <img src="${g.banner}" alt="${g.name}" class="spot-art" style="object-position: ${g.pos}" />
          <div class="spot-scrim"></div>
          <div class="spot-top">
            <div class="spot-head-row">
              <img src="${g.icon}" alt="" class="spot-icon" />
              <div>
                <h3 class="spot-title">${g.fullName || g.name}</h3>
                <div class="spot-bot-line">
                  <i style="background: ${g.accent}"></i>
                  <span>Powered by ${g.bot}</span>
                </div>
              </div>
            </div>
            <p class="spot-blurb">${g.blurb}</p>
          </div>

          <div class="spot-bottom">
            <div class="spot-meter">
              <div class="spot-meter-head">
                <span class="spot-meter-label">${g.meterLabel}</span>
                <span class="spot-meter-num mono tabular" style="color: ${g.accent}">${g.meterVal}</span>
              </div>
              <div class="spot-meter-bar">
                <i style="width: ${g.meterPct}%; background: ${g.accent}"></i>
              </div>
              <div class="spot-meter-foot">
                <span>${g.meterLeft}</span>
                <span class="mono">${g.meterRight}</span>
              </div>
            </div>
          </div>
        </div>

        <div class="spot-details">
          <div>
            <h4 class="spot-checklist-title">What Halcyon handles for you</h4>
            <ul class="spot-checklist">
              ${g.tasks
                .map((t, idx) => `<li style="--idx: ${idx}"><span class="spot-check" aria-hidden="true">✓</span><span>${t}</span></li>`)
                .join("")}
            </ul>
          </div>
          <div class="spot-tags">
            ${g.tags.map((tag) => `<span>${tag}</span>`).join("")}
          </div>
        </div>
      `;
    };

    if (animate && !prefersReducedMotion) {
      spotlightEl.classList.add("is-swapping");
      window.setTimeout(() => {
        writeContent();
        requestAnimationFrame(() => spotlightEl.classList.remove("is-swapping"));
      }, 90);
    } else {
      writeContent();
    }
  }

  renderGameGrid();
  renderSpotlight(false);

  /* ========================================================================
     7. INTERACTIVE VISUAL ROUTINE & SCRIPT BUILDER WORKBENCH
     ======================================================================== */
  const wbState = {
    preset: "daily",
    selectedNode: "genshin",
    resin: 176,
    triggerMode: "Daily 4:00 AM",
    elevatedTask: true,
    giDomain: "Faded Theater (Whimsy)",
    giCondense: true,
    hsrStage: "Path of Dreamdive",
    hsrWeeklyDU: false,
    endAction: "Put PC to sleep",
    cancelOnError: true,
  };

  const wbSlider = document.getElementById("wb-resin-slider");
  const wbResinVal = document.getElementById("wb-resin-val");
  const wbDryRun = document.getElementById("wb-dryrun-badge");
  const wbInspector = document.getElementById("wb-inspector");

  function syncWorkbenchVisuals() {
    const willRunGi = wbState.resin >= 160;

    if (wbSlider) wbSlider.value = String(wbState.resin);
    if (wbResinVal) {
      wbResinVal.textContent = `${wbState.resin} / 200`;
      wbResinVal.style.color = willRunGi ? "var(--sage)" : "var(--gold)";
    }

    const trigPill = document.getElementById("wf-trigger-pill");
    const trigTitle = document.getElementById("wf-trigger-title");
    const trigMeta = document.getElementById("wf-trigger-meta");
    if (trigPill) trigPill.textContent = wbState.triggerMode === "Manual only" ? "Manual" : "04:00";
    if (trigTitle) trigTitle.textContent = wbState.triggerMode;
    if (trigMeta) trigMeta.textContent = wbState.elevatedTask ? "Task Scheduler · Elevated" : "Task Scheduler · Standard";

    const condPill = document.getElementById("wf-cond-pill");
    const condMeta = document.getElementById("wf-cond-meta");
    if (condPill) {
      condPill.textContent = willRunGi ? "True" : "False";
      condPill.className = `wf-pill ${willRunGi ? "is-sage" : "is-gold"}`;
    }
    if (condMeta) condMeta.textContent = willRunGi ? `${wbState.resin} / 200 · Run Genshin` : `${wbState.resin} / 200 · Skip to HSR`;

    const giNode = document.getElementById("wf-node-gi");
    const wireGi = document.getElementById("wf-wire-gi");
    const wireHsr = document.getElementById("wf-wire-hsr");
    const giPill = document.getElementById("wf-gi-pill");
    const giDomain = document.getElementById("wf-gi-domain");
    const giMeta = document.getElementById("wf-gi-meta");
    if (giNode) giNode.classList.toggle("is-skipped", !willRunGi);
    if (wireGi) {
      wireGi.classList.toggle("is-lit", willRunGi);
      wireGi.classList.toggle("is-bypass", !willRunGi);
    }
    if (wireHsr) {
      wireHsr.classList.toggle("is-lit", willRunGi);
      wireHsr.classList.toggle("is-bypass", !willRunGi);
    }
    if (giPill) {
      giPill.textContent = willRunGi ? "Runs" : "Skipped";
      giPill.className = `wf-pill ${willRunGi ? "is-sage" : "is-gold"}`;
    }
    if (giDomain) giDomain.textContent = wbState.giDomain.split(" (")[0];
    if (giMeta) giMeta.textContent = wbState.giCondense ? "Auto-condense · BetterGI" : "Original Resin · BetterGI";

    const hsrPill = document.getElementById("wf-hsr-pill");
    const hsrStage = document.getElementById("wf-hsr-stage");
    const hsrMeta = document.getElementById("wf-hsr-meta");
    const hsrCustom = wbState.hsrWeeklyDU || wbState.hsrStage !== "Path of Dreamdive";
    if (hsrPill) {
      hsrPill.textContent = hsrCustom ? "1 override" : "Config";
      hsrPill.className = `wf-pill ${hsrCustom ? "is-violet" : ""}`;
    }
    if (hsrStage) hsrStage.textContent = wbState.hsrStage;
    if (hsrMeta) hsrMeta.textContent = wbState.hsrWeeklyDU ? "+ Weekly Divergent Universe" : "March7thAssistant";

    const endTitle = document.getElementById("wf-end-title");
    const endMeta = document.getElementById("wf-end-meta");
    const endPill = document.getElementById("wf-end-pill");
    if (endTitle) endTitle.textContent = wbState.endAction;
    if (endMeta) endMeta.textContent = wbState.cancelOnError ? "30s modal · Skips on error" : "Runs after final game";
    if (endPill) {
      endPill.textContent = wbState.cancelOnError ? "Safe" : "Direct";
      endPill.className = `wf-pill ${wbState.cancelOnError ? "is-sage" : "is-gold"}`;
    }

    if (wbDryRun) {
      const endShort = wbState.endAction.includes("sleep") ? "Sleep" : wbState.endAction.split(" ")[0];
      const nextText = willRunGi
        ? `Dry-run: Genshin → Star Rail → ${endShort}`
        : `Dry-run: Skip Genshin → Star Rail → ${endShort}`;
      if (wbDryRun.textContent !== nextText && !prefersReducedMotion) {
        wbDryRun.classList.remove("is-pop");
        void wbDryRun.offsetWidth;
        wbDryRun.classList.add("is-pop");
      }
      wbDryRun.textContent = nextText;
      wbDryRun.classList.toggle("is-branch", !willRunGi);
    }

    document.querySelectorAll("[data-wb-node]").forEach((el) => {
      el.classList.toggle("is-selected", el.getAttribute("data-wb-node") === wbState.selectedNode);
    });
  }

  function renderWorkbenchInspector() {
    if (!wbInspector) return;
    const node = wbState.selectedNode;

    if (node === "trigger") {
      wbInspector.innerHTML = `<div class="wb-inspector-inner">
        <div>
          <div class="wbi-head">
            <div class="wbi-title-wrap">
              <div>
                <div class="wbi-title">Trigger Inspector</div>
                <div class="wbi-sub">When this routine wakes up</div>
              </div>
            </div>
          </div>
          <div class="wbi-fields" style="margin-top: 14px">
            <div class="wbi-field">
              <label for="wbi-trig-sel">Schedule</label>
              <select id="wbi-trig-sel" class="wbi-select">
                <option value="Daily 4:00 AM" ${wbState.triggerMode === "Daily 4:00 AM" ? "selected" : ""}>Daily · 4:00 AM (after server reset)</option>
                <option value="Sunday 4:00 AM" ${wbState.triggerMode === "Sunday 4:00 AM" ? "selected" : ""}>Weekly · Sunday 4:00 AM</option>
                <option value="Manual only" ${wbState.triggerMode === "Manual only" ? "selected" : ""}>Manual run only (no Windows task)</option>
              </select>
            </div>
            <div class="wbi-toggle-row">
              <div>
                <strong>Elevated Task Scheduler</strong>
                <span>Runs cleanly via HalcyonGachaDailies</span>
              </div>
              <button type="button" class="halcyon-switch" role="switch" aria-checked="${wbState.elevatedTask}" id="wbi-elev-sw" aria-label="Toggle elevated task"></button>
            </div>
          </div>
        </div>
        <div class="wbi-foot">Halcyon registers native Windows Task Scheduler jobs — zero always-on background process required.</div>
      </div>`;
      document.getElementById("wbi-trig-sel")?.addEventListener("change", (e) => {
        wbState.triggerMode = e.target.value;
        syncWorkbenchVisuals();
      });
      document.getElementById("wbi-elev-sw")?.addEventListener("click", () => {
        wbState.elevatedTask = !wbState.elevatedTask;
        syncWorkbenchVisuals();
        renderWorkbenchInspector();
      });
    } else if (node === "condition") {
      wbInspector.innerHTML = `<div class="wb-inspector-inner">
        <div>
          <div class="wbi-head">
            <div class="wbi-title-wrap">
              <div>
                <div class="wbi-title">Stamina Condition</div>
                <div class="wbi-sub">Branch on live HoYoLAB / SKPort notes</div>
              </div>
            </div>
          </div>
          <div class="wbi-fields" style="margin-top: 14px">
            <div class="wbi-field">
              <label>Test branch with simulated Resin</label>
              <div class="wbi-quick-row">
                <button type="button" class="wbi-chip ${wbState.resin < 120 ? "is-on" : ""}" data-sim-resin="90">Low (90)</button>
                <button type="button" class="wbi-chip ${wbState.resin >= 160 && wbState.resin < 195 ? "is-on" : ""}" data-sim-resin="176">Ready (176)</button>
                <button type="button" class="wbi-chip ${wbState.resin >= 195 ? "is-on" : ""}" data-sim-resin="200">Capped (200)</button>
              </div>
            </div>
            <div class="wbi-toggle-row">
              <div>
                <strong>Current path: ${wbState.resin >= 160 ? "True → Run Genshin" : "False → Skip Genshin"}</strong>
                <span>Threshold: Original Resin ≥ 160</span>
              </div>
            </div>
          </div>
        </div>
        <div class="wbi-foot">Checks official live notes before launching any game — skips low-stamina titles automatically.</div>
      </div>`;
      wbInspector.querySelectorAll("[data-sim-resin]").forEach((b) => {
        b.addEventListener("click", () => {
          wbState.resin = Number(b.getAttribute("data-sim-resin"));
          syncWorkbenchVisuals();
          renderWorkbenchInspector();
        });
      });
    } else if (node === "genshin") {
      const isCustom = wbState.giDomain !== "Faded Theater (Whimsy)" || !wbState.giCondense;
      wbInspector.innerHTML = `<div class="wb-inspector-inner">
        <div>
          <div class="wbi-head">
            <div class="wbi-title-wrap">
              <img src="./assets/icon-genshin.jpg" alt="" />
              <div>
                <div class="wbi-title">Genshin Impact</div>
                <div class="wbi-sub">BetterGI · Node overrides</div>
              </div>
            </div>
            ${isCustom ? `<button type="button" class="wbi-reset" id="wbi-gi-reset">Reset</button>` : ""}
          </div>
          <div class="wbi-fields" style="margin-top: 14px">
            <div class="wbi-field">
              <label for="wbi-gi-sel">
                <span>Target domain</span>
                ${wbState.giDomain !== "Faded Theater (Whimsy)" ? `<span class="wbi-custom-dot">Custom</span>` : ""}
              </label>
              <select id="wbi-gi-sel" class="wbi-select">
                <option value="Faded Theater (Whimsy)" ${wbState.giDomain === "Faded Theater (Whimsy)" ? "selected" : ""}>Faded Theater (Whimsy)</option>
                <option value="Denouement of Sin (Golden Troupe)" ${wbState.giDomain === "Denouement of Sin (Golden Troupe)" ? "selected" : ""}>Denouement of Sin (Golden Troupe)</option>
                <option value="Spire of Solitary Enlightenment" ${wbState.giDomain === "Spire of Solitary Enlightenment" ? "selected" : ""}>Spire of Solitary Enlightenment</option>
                <option value="Momiji-Dyed Court (Emblem)" ${wbState.giDomain === "Momiji-Dyed Court (Emblem)" ? "selected" : ""}>Momiji-Dyed Court (Emblem)</option>
              </select>
            </div>
            <div class="wbi-toggle-row">
              <div>
                <strong>Auto-condense Resin</strong>
                <span>Craft &amp; spend Condensed Resin first</span>
              </div>
              <button type="button" class="halcyon-switch" role="switch" aria-checked="${wbState.giCondense}" id="wbi-gi-cond" aria-label="Toggle auto-condense Resin"></button>
            </div>
          </div>
        </div>
        <div class="wbi-foot">Original BetterGI config is backed up before the run and restored automatically on exit.</div>
      </div>`;
      document.getElementById("wbi-gi-sel")?.addEventListener("change", (e) => {
        wbState.giDomain = e.target.value;
        syncWorkbenchVisuals();
        renderWorkbenchInspector();
      });
      document.getElementById("wbi-gi-cond")?.addEventListener("click", () => {
        wbState.giCondense = !wbState.giCondense;
        syncWorkbenchVisuals();
        renderWorkbenchInspector();
      });
      document.getElementById("wbi-gi-reset")?.addEventListener("click", () => {
        wbState.giDomain = "Faded Theater (Whimsy)";
        wbState.giCondense = true;
        syncWorkbenchVisuals();
        renderWorkbenchInspector();
      });
    } else if (node === "hsr") {
      const isCustom = wbState.hsrWeeklyDU || wbState.hsrStage !== "Path of Dreamdive";
      wbInspector.innerHTML = `<div class="wb-inspector-inner">
        <div>
          <div class="wbi-head">
            <div class="wbi-title-wrap">
              <img src="./assets/icon-hsr.jpg" alt="" />
              <div>
                <div class="wbi-title">Honkai: Star Rail</div>
                <div class="wbi-sub">March7thAssistant · Node overrides</div>
              </div>
            </div>
            ${isCustom ? `<button type="button" class="wbi-reset" id="wbi-hsr-reset">Reset</button>` : ""}
          </div>
          <div class="wbi-fields" style="margin-top: 14px">
            <div class="wbi-field">
              <label for="wbi-hsr-sel">
                <span>Farming instance</span>
                ${wbState.hsrStage !== "Path of Dreamdive" ? `<span class="wbi-custom-dot">Custom</span>` : ""}
              </label>
              <select id="wbi-hsr-sel" class="wbi-select">
                <option value="Path of Dreamdive" ${wbState.hsrStage === "Path of Dreamdive" ? "selected" : ""}>Cavern · Path of Dreamdive</option>
                <option value="Path of Elixir Seekers" ${wbState.hsrStage === "Path of Elixir Seekers" ? "selected" : ""}>Cavern · Path of Elixir Seekers</option>
                <option value="Calyx (Crimson)" ${wbState.hsrStage === "Calyx (Crimson)" ? "selected" : ""}>Trace Calyx (Crimson)</option>
                <option value="Echo of War" ${wbState.hsrStage === "Echo of War" ? "selected" : ""}>Weekly · Echo of War</option>
              </select>
            </div>
            <div class="wbi-toggle-row">
              <div>
                <strong>Weekly Divergent Universe</strong>
                <span>${wbState.hsrWeeklyDU ? "Custom ON for this routine" : "Inherited OFF from Config"}</span>
              </div>
              <button type="button" class="halcyon-switch" role="switch" aria-checked="${wbState.hsrWeeklyDU}" id="wbi-hsr-du" aria-label="Toggle Divergent Universe"></button>
            </div>
          </div>
        </div>
        <div class="wbi-foot">Per-routine overrides let you enable weekly clears on Sundays without changing your weekday config.</div>
      </div>`;
      document.getElementById("wbi-hsr-sel")?.addEventListener("change", (e) => {
        wbState.hsrStage = e.target.value;
        syncWorkbenchVisuals();
        renderWorkbenchInspector();
      });
      document.getElementById("wbi-hsr-du")?.addEventListener("click", () => {
        wbState.hsrWeeklyDU = !wbState.hsrWeeklyDU;
        syncWorkbenchVisuals();
        renderWorkbenchInspector();
      });
      document.getElementById("wbi-hsr-reset")?.addEventListener("click", () => {
        wbState.hsrStage = "Path of Dreamdive";
        wbState.hsrWeeklyDU = false;
        syncWorkbenchVisuals();
        renderWorkbenchInspector();
      });
    } else {
      wbInspector.innerHTML = `<div class="wb-inspector-inner">
        <div>
          <div class="wbi-head">
            <div class="wbi-title-wrap">
              <div>
                <div class="wbi-title">End Action</div>
                <div class="wbi-sub">What happens after the last game</div>
              </div>
            </div>
          </div>
          <div class="wbi-fields" style="margin-top: 14px">
            <div class="wbi-field">
              <label for="wbi-end-sel">After routine completes</label>
              <select id="wbi-end-sel" class="wbi-select">
                <option value="Put PC to sleep" ${wbState.endAction === "Put PC to sleep" ? "selected" : ""}>Put PC to sleep (30s countdown)</option>
                <option value="Close all games" ${wbState.endAction === "Close all games" ? "selected" : ""}>Close all games &amp; stay awake</option>
                <option value="Leave last open" ${wbState.endAction === "Leave last open" ? "selected" : ""}>Leave last game open</option>
                <option value="Shut down PC" ${wbState.endAction === "Shut down PC" ? "selected" : ""}>Shut down PC cleanly</option>
              </select>
            </div>
            <div class="wbi-toggle-row">
              <div>
                <strong>Skip sleep if any step fails</strong>
                <span>Keeps PC awake so you can inspect logs</span>
              </div>
              <button type="button" class="halcyon-switch" role="switch" aria-checked="${wbState.cancelOnError}" id="wbi-end-safe" aria-label="Toggle skip on error"></button>
            </div>
          </div>
        </div>
        <div class="wbi-foot">Always sends your Discord summary &amp; saves completion captures before sleeping or shutting down.</div>
      </div>`;
      document.getElementById("wbi-end-sel")?.addEventListener("change", (e) => {
        wbState.endAction = e.target.value;
        syncWorkbenchVisuals();
      });
      document.getElementById("wbi-end-safe")?.addEventListener("click", () => {
        wbState.cancelOnError = !wbState.cancelOnError;
        syncWorkbenchVisuals();
        renderWorkbenchInspector();
      });
    }
  }

  document.querySelectorAll("[data-wb-node]").forEach((btn) => {
    btn.addEventListener("click", () => {
      wbState.selectedNode = btn.getAttribute("data-wb-node") || "genshin";
      syncWorkbenchVisuals();
      renderWorkbenchInspector();
    });
  });

  document.querySelectorAll("[data-routine-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const preset = btn.getAttribute("data-routine-preset") || "daily";
      wbState.preset = preset;
      const seg = btn.closest(".seg-control");
      seg?.querySelectorAll("button").forEach((b) => {
        const on = b === btn;
        b.classList.toggle("is-on", on);
        b.setAttribute("aria-selected", String(on));
      });
      positionSegThumb(seg, false);

      if (preset === "sunday") {
        wbState.triggerMode = "Sunday 4:00 AM";
        wbState.hsrWeeklyDU = true;
        wbState.hsrStage = "Echo of War";
        wbState.selectedNode = "hsr";
      } else {
        wbState.triggerMode = "Daily 4:00 AM";
        wbState.hsrWeeklyDU = false;
        wbState.hsrStage = "Path of Dreamdive";
        wbState.selectedNode = "genshin";
      }
      syncWorkbenchVisuals();
      renderWorkbenchInspector();
    });
  });

  if (wbSlider) {
    wbSlider.addEventListener("input", () => {
      wbState.resin = Number(wbSlider.value);
      syncWorkbenchVisuals();
      if (wbState.selectedNode === "condition") renderWorkbenchInspector();
    });
  }
  syncWorkbenchVisuals();
  renderWorkbenchInspector();

  /* ========================================================================
     8. PITY & ENDGAME TRACKER, WEB CHECK-INS & REDEEM CODES, DISCORD/PHONE
     ======================================================================== */
  const PITY_DATA = {
    genshin: {
      banner: "Character Event Wish",
      sub: "Synced locally from your wish history",
      pity: 64,
      max: 90,
      softAt: 74,
      status: "50/50 Guaranteed",
      accent: "#d6b46a",
      softNote: "10 pulls until soft pity (74)",
      endgame: [
        { name: "Spiral Abyss", score: "36 / 36★", time: "Resets in 6d" },
        { name: "Imaginarium", score: "10 / 10", time: "Resets in 14d" },
        { name: "Stygian", score: "Cleared", time: "Resets in 9d" },
      ],
    },
    hsr: {
      banner: "Character Event Warp",
      sub: "Synced locally from your warp history",
      pity: 71,
      max: 90,
      softAt: 74,
      status: "50/50 Active",
      accent: "#a696d6",
      softNote: "3 pulls until soft pity (74)",
      endgame: [
        { name: "Memory of Chaos", score: "36 / 36★", time: "Resets in 3d" },
        { name: "Pure Fiction", score: "12 / 12★", time: "Resets in 11d" },
        { name: "Apocalyptic", score: "12 / 12★", time: "Resets in 18d" },
      ],
    },
    zzz: {
      banner: "Exclusive Channel (S-Rank)",
      sub: "Synced locally from your Signal Search history",
      pity: 52,
      max: 90,
      softAt: 74,
      status: "Guaranteed S-Rank",
      accent: "#82be90",
      softNote: "22 pulls until soft pity (74)",
      endgame: [
        { name: "Shiyu Defense", score: "7 / 7 S", time: "Resets in 9d" },
        { name: "Deadly Assault", score: "9 / 9★", time: "Resets in 5d" },
        { name: "Hollow Zero", score: "8000 / 8000", time: "Weekly done" },
      ],
    },
  };

  let activePityGame = "genshin";
  let lastPityVal = 64;
  const pityPanelEl = document.getElementById("pity-panel");

  function renderPityPanel(animate = false) {
    if (!pityPanelEl) return;
    const d = PITY_DATA[activePityGame] || PITY_DATA.genshin;
    const pct = Math.round((d.pity / d.max) * 100);
    const softPct = Math.round((d.softAt / d.max) * 100);

    pityPanelEl.innerHTML = `
      <div class="pity-top">
        <div>
          <div class="pity-banner-name">${d.banner}</div>
          <div class="pity-banner-sub">${d.sub}</div>
        </div>
        <span class="pity-guar" style="color: ${d.accent}; background: ${d.accent}22">${d.status}</span>
      </div>
      <div>
        <div class="pity-counter-row">
          <span class="pity-big mono tabular"><span id="pity-num-val">${animate && !prefersReducedMotion ? lastPityVal : d.pity}</span> <span style="font-size: 16px; color: var(--text-muted)">/ ${d.max}</span></span>
          <span class="pity-soft-note">${d.softNote}</span>
        </div>
        <div class="pity-track" style="margin-top: 8px">
          <div class="pity-fill" id="pity-fill-bar" style="width: ${animate && !prefersReducedMotion ? Math.round((lastPityVal / d.max) * 100) : pct}%; background: ${d.accent}"></div>
          <div class="pity-soft-mark" style="left: ${softPct}%" title="Soft pity starts at 74"></div>
        </div>
      </div>
      <div class="endgame-strip">
        ${d.endgame
          .map(
            (e, idx) => `
            <div class="eg-cell" style="animation: listItemIn 260ms var(--ease-out) ${idx * 35}ms both">
              <div class="eg-name">${e.name}</div>
              <div class="eg-score mono tabular">${e.score}</div>
              <div class="eg-time">${e.time}</div>
            </div>
          `
          )
          .join("")}
      </div>
    `;

    if (animate && !prefersReducedMotion) {
      const from = lastPityVal;
      const to = d.pity;
      const start = performance.now();
      const dur = 280;
      const numEl = document.getElementById("pity-num-val");
      const fillEl = document.getElementById("pity-fill-bar");
      requestAnimationFrame(() => {
        if (fillEl) fillEl.style.width = `${pct}%`;
      });
      function step(now) {
        const p = Math.min(1, (now - start) / dur);
        const eased = 1 - Math.pow(1 - p, 3);
        if (numEl) numEl.textContent = String(Math.round(from + (to - from) * eased));
        if (p < 1) requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    }
    lastPityVal = d.pity;
  }

  document.querySelectorAll("[data-pity-game]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = btn.getAttribute("data-pity-game") || "genshin";
      if (next === activePityGame) return;
      activePityGame = next;
      const seg = btn.closest(".seg-control");
      seg?.querySelectorAll("button").forEach((b) => {
        const on = b === btn;
        b.classList.toggle("is-on", on);
        b.setAttribute("aria-selected", String(on));
      });
      positionSegThumb(seg, false);
      renderPityPanel(true);
    });
  });
  renderPityPanel(false);

  /* Dedicated Web Check-ins & 1-Click Redeem Codes Showcase */
  const CHECKINS = [
    { id: "gi", name: "Genshin Impact", portal: "HoYoLAB · Primogems ×20", icon: "./assets/icon-genshin.jpg", claimed: false },
    { id: "hsr", name: "Honkai: Star Rail", portal: "HoYoLAB · Stellar Jade ×20", icon: "./assets/icon-hsr.jpg", claimed: false },
    { id: "zzz", name: "Zenless Zone Zero", portal: "HoYoLAB · Polychrome ×20", icon: "./assets/icon-zzz.jpg", claimed: false },
    { id: "ef", name: "Arknights: Endfield", portal: "SKPort · Daily Supplies", icon: "./assets/icon-endfield.jpg", claimed: false },
  ];

  const CODES = [
    { code: "GENSHINGIFT", game: "Genshin · 50 Primogems + 3 Wit", icon: "./assets/icon-genshin.jpg", redeemed: false },
    { code: "STARRAILGIFT", game: "Star Rail · 50 Jade + 10k Credits", icon: "./assets/icon-hsr.jpg", redeemed: false },
    { code: "ZENLESSGIFT", game: "ZZZ · 50 Polychrome + Denny", icon: "./assets/icon-zzz.jpg", redeemed: false },
  ];

  const checkinListEl = document.getElementById("checkin-list");
  const checkinBtn = document.getElementById("checkin-btn");
  const checkinStatus = document.getElementById("checkin-status");
  const codesListEl = document.getElementById("codes-list");
  const redeemAllBtn = document.getElementById("redeem-all-btn");
  const codeForm = document.getElementById("code-form");
  const codeInput = document.getElementById("custom-code-input");

  function renderCheckins(justClaimedId = null) {
    if (!checkinListEl) return;
    checkinListEl.innerHTML = CHECKINS.map((c) => `
      <div class="rw-row ${c.claimed ? "is-claimed" : ""} ${c.id === justClaimedId ? "is-just-claimed" : ""}">
        <div class="rw-left">
          <img src="${c.icon}" alt="" class="rw-icon" />
          <div>
            <div class="rw-name">${c.name}</div>
            <div class="rw-sub">${c.portal}</div>
          </div>
        </div>
        <span class="rw-status ${c.claimed ? "is-done" : ""}">${c.claimed ? "✓ Claimed" : "Ready"}</span>
      </div>
    `).join("");

    const allClaimed = CHECKINS.every((c) => c.claimed);
    if (checkinBtn) {
      checkinBtn.classList.toggle("is-claimed", allClaimed);
      checkinBtn.textContent = allClaimed ? "✓ Claimed all 4" : "Claim all (4)";
    }
    if (checkinStatus) {
      checkinStatus.textContent = allClaimed
        ? "All 4 daily web rewards collected"
        : "Auto-claim daily · HoYoLAB & SKPort";
    }
  }

  function renderCodes(justRedeemedCode = null) {
    if (!codesListEl) return;
    codesListEl.innerHTML = CODES.map((c) => `
      <div class="rw-row ${c.redeemed ? "is-claimed" : ""} ${c.code === justRedeemedCode ? "is-just-claimed" : ""}">
        <div class="rw-left">
          <img src="${c.icon}" alt="" class="rw-icon" />
          <div>
            <div class="rw-name mono">${c.code}</div>
            <div class="rw-sub">${c.game}</div>
          </div>
        </div>
        <span class="rw-status ${c.redeemed ? "is-done" : ""}">${c.redeemed ? "✓ Redeemed" : "Active"}</span>
      </div>
    `).join("");

    const allDone = CODES.every((c) => c.redeemed);
    if (redeemAllBtn) {
      redeemAllBtn.textContent = allDone ? "✓ All redeemed" : "Redeem all";
    }
  }

  if (checkinBtn) {
    checkinBtn.addEventListener("click", () => {
      const allClaimed = CHECKINS.every((c) => c.claimed);
      if (allClaimed) {
        CHECKINS.forEach((c) => (c.claimed = false));
        renderCheckins();
        return;
      }
      CHECKINS.forEach((c, i) => {
        window.setTimeout(() => {
          c.claimed = true;
          renderCheckins(c.id);
        }, prefersReducedMotion ? 0 : i * 150);
      });
    });
  }

  if (redeemAllBtn) {
    redeemAllBtn.addEventListener("click", () => {
      const allDone = CODES.every((c) => c.redeemed);
      if (allDone) {
        CODES.forEach((c) => (c.redeemed = false));
        renderCodes();
        return;
      }
      CODES.forEach((c, i) => {
        window.setTimeout(() => {
          c.redeemed = true;
          renderCodes(c.code);
        }, prefersReducedMotion ? 0 : i * 180);
      });
    });
  }

  if (codeForm && codeInput) {
    codeForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const val = codeInput.value.trim().toUpperCase();
      if (!val) {
        codeInput.classList.remove("is-shake");
        void codeInput.offsetWidth;
        codeInput.classList.add("is-shake");
        codeInput.focus();
        return;
      }
      const existing = CODES.find((c) => c.code === val);
      if (existing) {
        existing.redeemed = true;
      } else {
        CODES.unshift({
          code: val,
          game: "Custom code · Sent to linked HoYoLAB accounts",
          icon: "./assets/icon-genshin.jpg",
          redeemed: true,
        });
        if (CODES.length > 4) CODES.pop();
      }
      codeInput.value = "";
      renderCodes(val);
    });
  }

  const paneCheckins = document.getElementById("pane-checkins");
  const paneCodes = document.getElementById("pane-codes");
  document.querySelectorAll("[data-rewards-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.getAttribute("data-rewards-tab");
      const seg = btn.closest(".seg-control");
      seg?.querySelectorAll("button").forEach((b) => {
        const on = b === btn;
        b.classList.toggle("is-on", on);
        b.setAttribute("aria-selected", String(on));
      });
      positionSegThumb(seg, false);
      if (paneCheckins) paneCheckins.hidden = tab !== "checkins";
      if (paneCodes) paneCodes.hidden = tab !== "codes";
    });
  });

  renderCheckins();
  renderCodes();

  /* Discord vs Phone Peek Toggle */
  const paneDiscord = document.getElementById("pane-discord");
  const panePhone = document.getElementById("pane-phone");
  document.querySelectorAll("[data-remote-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.getAttribute("data-remote-tab");
      const seg = btn.closest(".seg-control");
      seg?.querySelectorAll("button").forEach((b) => {
        const on = b === btn;
        b.classList.toggle("is-on", on);
        b.setAttribute("aria-selected", String(on));
      });
      positionSegThumb(seg, false);
      if (paneDiscord) paneDiscord.hidden = tab !== "discord";
      if (panePhone) panePhone.hidden = tab !== "phone";
    });
  });

  const peekSnapBtn = document.getElementById("peek-snap-btn");
  const peekViewport = document.getElementById("peek-viewport");
  const peekStamp = document.getElementById("peek-stamp");
  const peekNote = document.getElementById("peek-note");
  if (peekSnapBtn && peekViewport) {
    peekSnapBtn.addEventListener("click", () => {
      peekViewport.classList.remove("is-flash");
      void peekViewport.offsetWidth;
      peekViewport.classList.add("is-flash");
      const now = new Date();
      if (peekStamp) peekStamp.textContent = `Live monitor · ${now.toTimeString().slice(0, 8)}`;
      if (peekNote) peekNote.textContent = "Frame captured over private tailnet";
    });
  }

  /* ========================================================================
     9. FAQ ACCORDION
     ======================================================================== */
  const faqItems = Array.from(document.querySelectorAll(".faq-item"));
  faqItems.forEach((item) => {
    const btn = item.querySelector(".faq-btn");
    if (!btn) return;
    btn.addEventListener("click", () => {
      const nextOpen = item.getAttribute("data-open") !== "true";
      faqItems.forEach((other) => {
        other.setAttribute("data-open", "false");
        const ob = other.querySelector(".faq-btn");
        if (ob) ob.setAttribute("aria-expanded", "false");
      });
      item.setAttribute("data-open", String(nextOpen));
      btn.setAttribute("aria-expanded", String(nextOpen));
    });
  });

  /* ========================================================================
     10. BAYER 8x8 RISING RINGED PLANET (#horizon-canvas)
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
            atmoLum =
              (Math.exp(-Math.pow((rn - 1) / 0.042, 2)) * 0.9 + Math.exp(-Math.pow((rn - 1) / 0.15, 2)) * 0.32) *
              Math.pow(sun, 0.85);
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

  /* ========================================================================
     11. AUTO-FIT BAYER-DITHERED FOOTER WORDMARK ("halcyon" — no dot)
     ======================================================================== */
  const wordmarkCanvas = document.getElementById("footer-wordmark-canvas");
  function renderFooterWordmark() {
    if (!wordmarkCanvas) return;
    const rect = wordmarkCanvas.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    if (w < 10 || h < 10) return;
    wordmarkCanvas.width = w;
    wordmarkCanvas.height = h;
    const ctx = wordmarkCanvas.getContext("2d");
    if (!ctx) return;

    const text = "halcyon";
    const off = document.createElement("canvas");
    off.width = w;
    off.height = h;
    const octx = off.getContext("2d");
    if (!octx) return;

    let size = Math.min(h * 1.15, w * 0.24);
    octx.font = `600 ${size}px "Plus Jakarta Sans", sans-serif`;
    const measured = octx.measureText(text).width;
    if (measured > w * 0.96) {
      size = size * ((w * 0.96) / measured);
    }
    octx.font = `600 ${size}px "Plus Jakarta Sans", sans-serif`;
    octx.textAlign = "center";
    octx.textBaseline = "middle";
    octx.fillStyle = "#ffffff";
    octx.fillText(text, w / 2, h * 0.54);

    const src = octx.getImageData(0, 0, w, h).data;
    const out = ctx.createImageData(w, h);
    const dst = out.data;
    const step = 2;

    for (let y = 0; y < h; y += step) {
      const ny = y / h;
      const grad = Math.max(0.18, 1 - ny * 0.82);
      const bRow = ((y / step) & 7) << 3;
      for (let x = 0; x < w; x += step) {
        const a = src[(y * w + x) * 4 + 3] / 255;
        if (a < 0.08) continue;
        const bayer = (BAYER8[bRow + ((x / step) & 7)] + 0.5) / 64;
        if (a * grad > bayer) {
          for (let dy = 0; dy < step && y + dy < h; dy++) {
            for (let dx = 0; dx < step && x + dx < w; dx++) {
              const idx = ((y + dy) * w + (x + dx)) * 4;
              dst[idx] = 236;
              dst[idx + 1] = 231;
              dst[idx + 2] = 223;
              dst[idx + 3] = Math.round(118 * grad);
            }
          }
        }
      }
    }
    ctx.putImageData(out, 0, 0);
  }

  let wmTimer = null;
  function scheduleWordmark() {
    window.clearTimeout(wmTimer);
    wmTimer = window.setTimeout(renderFooterWordmark, 70);
  }
  window.addEventListener("resize", scheduleWordmark);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(renderFooterWordmark);
  } else {
    renderFooterWordmark();
  }
})();
