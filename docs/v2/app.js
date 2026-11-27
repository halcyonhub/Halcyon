/* ==========================================================================
   HALCYON V2 — Interactive Gacha Companion Showcase
   Procedural Bayer Starfield Hero, Gliding Segmented Controls, Morphing Nav,
   Scroll Choreography, Official 6-Game Responsive Master-Detail,
   Pity/Endgame & Remote Preview, and v1 Bayer 8x8 Rising Ringed Planet.
   ========================================================================== */

(() => {
  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.documentElement.classList.add("has-reveal");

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

    // Subtle GPU parallax on procedural hero sky backdrop
    if (heroCanvasEl && !prefersReducedMotion && y < 900) {
      heroCanvasEl.style.transform = `translate3d(0, ${(y * 0.14).toFixed(1)}px, 0)`;
    }

    // Scroll-spy active link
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
     3. GLIDING SEGMENTED CONTROLS (Position .seg-thumb via translate3d)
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
        // Soft atmospheric horizon band fading cleanly into #131215
        const horizonGlow = Math.exp(-Math.pow((ny - 0.72) / 0.28, 2)) * 0.14;
        const fadeOut = ny > 0.8 ? Math.max(0, 1 - (ny - 0.8) / 0.2) : 1;

        for (let gx = 0; gx < hgw; gx++, p += 4) {
          const nx = gx / hgw;
          const bayer = (BAYER8[bRow + (gx & 7)] + 0.5) / 64;
          const s = hash2(gx + 17, gy + 31);

          let r = 0, g = 0, b = 0, a = 0;

          // Subtle Bayer-dithered observatory atmosphere
          const arch = Math.exp(-Math.pow((nx - 0.68) / 0.42, 2)) * horizonGlow * fadeOut;
          if (arch > bayer * 0.65) {
            r = 166; g = 158; b = 192; a = 24;
          }

          // Sparse crisp stars with gentle twinkle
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
    });
  });
  tickClock();
  window.setInterval(tickClock, 1000);

  const HERO_STAMINA = [
    {
      id: "genshin",
      name: "Genshin Impact",
      icon: "./assets/icon-genshin.jpg",
      accent: "#d6b46a",
      cur: 148,
      max: 200,
      after: 28,
      unit: "Resin",
      task: "Farming Whimsy Domain...",
    },
    {
      id: "hsr",
      name: "Honkai: Star Rail",
      icon: "./assets/icon-hsr.jpg",
      accent: "#a696d6",
      cur: 214,
      max: 300,
      after: 14,
      unit: "Power",
      task: "Clearing Cavern of Corrosion...",
    },
    {
      id: "zzz",
      name: "Zenless Zone Zero",
      icon: "./assets/icon-zzz.jpg",
      accent: "#82be90",
      cur: 182,
      max: 240,
      after: 22,
      unit: "Battery",
      task: "Coffee, scratch card & HIA...",
    },
    {
      id: "endfield",
      name: "Arknights: Endfield",
      icon: "./assets/icon-endfield.jpg",
      accent: "#7e97b8",
      cur: 205,
      max: 240,
      after: 45,
      unit: "Sanity",
      task: "Collecting factory output...",
    },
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
      shortName: "Genshin",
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
      shortName: "Star Rail",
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
      shortName: "ZZZ",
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
      shortName: "Endfield",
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
      shortName: "Arknights",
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
      shortName: "NIKKE",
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
                .map((t) => `<li><span class="spot-check" aria-hidden="true">✓</span><span>${t}</span></li>`)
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
     7. INTERACTIVE PITY, CHECK-INS, RESIN ROUTINE & DISCORD/PHONE SWITCHER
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
  const pityPanelEl = document.getElementById("pity-panel");

  function renderPityPanel() {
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
          <span class="pity-big mono tabular">${d.pity} <span style="font-size: 16px; color: var(--text-muted)">/ ${d.max}</span></span>
          <span class="pity-soft-note">${d.softNote}</span>
        </div>
        <div class="pity-track" style="margin-top: 8px">
          <div class="pity-fill" style="width: ${pct}%; background: ${d.accent}"></div>
          <div class="pity-soft-mark" style="left: ${softPct}%" title="Soft pity starts at 74"></div>
        </div>
      </div>
      <div class="endgame-strip">
        ${d.endgame
          .map(
            (e) => `
            <div class="eg-cell">
              <div class="eg-name">${e.name}</div>
              <div class="eg-score mono tabular">${e.score}</div>
              <div class="eg-time">${e.time}</div>
            </div>
          `
          )
          .join("")}
      </div>
    `;
  }

  document.querySelectorAll("[data-pity-game]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activePityGame = btn.getAttribute("data-pity-game") || "genshin";
      const seg = btn.closest(".seg-control");
      seg?.querySelectorAll("button").forEach((b) => {
        const on = b === btn;
        b.classList.toggle("is-on", on);
        b.setAttribute("aria-selected", String(on));
      });
      positionSegThumb(seg, false);
      renderPityPanel();
    });
  });
  renderPityPanel();

  /* 1-Click Check-in Toggle */
  const checkinBtn = document.getElementById("checkin-btn");
  const checkinStatus = document.getElementById("checkin-status");
  if (checkinBtn) {
    checkinBtn.addEventListener("click", () => {
      const claimed = checkinBtn.classList.toggle("is-claimed");
      checkinBtn.textContent = claimed ? "✓ Claimed all 4" : "Claim all (4)";
      if (checkinStatus) {
        checkinStatus.textContent = claimed
          ? "Genshin, Star Rail, ZZZ & Endfield daily rewards collected"
          : "HoYoLAB + SKPort · Ready to claim";
      }
    });
  }

  /* Interactive Resin Threshold Rule Demo */
  const resinSlider = document.getElementById("resin-demo-slider");
  const resinValEl = document.getElementById("resin-demo-val");
  const giStepEl = document.getElementById("rd-step-gi");
  const giTitleEl = document.getElementById("rd-gi-title");
  const giDescEl = document.getElementById("rd-gi-desc");
  const giPillEl = document.getElementById("rd-gi-pill");

  function updateResinDemo() {
    if (!resinSlider) return;
    const val = Number(resinSlider.value);
    const willRun = val >= 160;
    if (resinValEl) {
      resinValEl.textContent = `${val} / 200`;
      resinValEl.style.color = willRun ? "var(--sage)" : "var(--gold)";
    }
    if (giStepEl) {
      giStepEl.classList.toggle("is-done", willRun);
      giStepEl.classList.toggle("is-skipped", !willRun);
    }
    if (giTitleEl) {
      giTitleEl.textContent = willRun
        ? "Run Genshin Impact (Whimsy Domain)"
        : "Skip Genshin Impact (saving Resin)";
    }
    if (giDescEl) {
      giDescEl.textContent = willRun
        ? `Resin is ${val} (≥ 160) — spending 4 condensed runs`
        : `Resin is ${val} (< 160) — jumps straight to Star Rail`;
    }
    if (giPillEl) {
      giPillEl.textContent = willRun ? "Will run" : "Skipped";
    }
  }
  if (resinSlider) {
    resinSlider.addEventListener("input", updateResinDemo);
    updateResinDemo();
  }

  /* Discord vs Phone Peek Toggle + Live Peek Refresh */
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
      const ts = now.toTimeString().slice(0, 8);
      if (peekStamp) peekStamp.textContent = `Live monitor · ${ts}`;
      if (peekNote) peekNote.textContent = "Frame captured over private tailnet";
    });
  }

  /* ========================================================================
     8. FAQ ACCORDION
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
     9. V1 BAYER 8x8 RISING RINGED PLANET (#horizon-canvas)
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
     10. AUTO-FIT BAYER-DITHERED FOOTER WORDMARK ("halcyon.")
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

    const text = "halcyon.";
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
