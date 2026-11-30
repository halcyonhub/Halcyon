/* ==========================================================================
   HALCYON — Interactive Gacha Companion Website
   Zero-Teardown GPU Motion, Rolling Odometer Clock, Gliding Game Dock +
   Dual-Layer Cinema Spotlight, Inline Expandable Visual Routine Workbench,
   Interactive Pity +10 Sandbox, Tap-to-Claim SVG Checkmarks, Multi-Frame
   Phone Peek, Choreographed Performance Metrics, and Bayer 8x8 Canvases.
   ========================================================================== */

(() => {
  /* ========================================================================
     0. RELEASE MODE SWITCH (Flip "unreleased" -> "released" on launch day!)
     ======================================================================== */
  const RELEASE_MODE = "unreleased"; // "unreleased" | "released"

  const reducedMotionMQ = window.matchMedia("(prefers-reduced-motion: reduce)");
  let prefersReducedMotion = reducedMotionMQ.matches;
  const reducedMotionListeners = [];
  if (typeof reducedMotionMQ.addEventListener === "function") {
    reducedMotionMQ.addEventListener("change", (e) => {
      prefersReducedMotion = e.matches;
      reducedMotionListeners.forEach((fn) => fn(prefersReducedMotion));
    });
  }

  document.documentElement.classList.add("has-reveal");

  const CHECK_SVG = `<svg class="rw-check-svg" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 7.4L5.6 10.4L11.5 3.8"/></svg>`;
  const HERO_CHECK_SVG = `<svg class="cc-state-check" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 7.4L5.6 10.4L11.5 3.8"/></svg>`;

  /* Cozy Dark Floating Toast (Sonner-style hover & tab-hidden pause) */
  const toastEl = document.getElementById("site-toast");
  let toastTimer = null;
  let toastRemaining = 0;
  let toastStartedAt = 0;
  let toastPaused = false;

  function scheduleToastHide(ms) {
    window.clearTimeout(toastTimer);
    toastRemaining = ms;
    toastStartedAt = performance.now();
    toastTimer = window.setTimeout(() => {
      if (toastEl) toastEl.classList.remove("is-visible");
      toastRemaining = 0;
    }, ms);
  }

  function pauseToast() {
    if (!toastTimer || toastPaused) return;
    toastPaused = true;
    window.clearTimeout(toastTimer);
    toastTimer = null;
    toastRemaining = Math.max(400, toastRemaining - (performance.now() - toastStartedAt));
  }

  function resumeToast() {
    if (!toastPaused || toastRemaining <= 0) return;
    toastPaused = false;
    if (toastEl && toastEl.classList.contains("is-visible")) {
      scheduleToastHide(toastRemaining);
    }
  }

  if (toastEl) {
    toastEl.addEventListener("pointerenter", pauseToast);
    toastEl.addEventListener("pointerleave", resumeToast);
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pauseToast();
    else resumeToast();
  });

  function showToast(message) {
    if (!toastEl) return;
    toastEl.innerHTML = `<span class="site-toast-dot" aria-hidden="true"></span><span>${message}</span>`;
    toastEl.classList.add("is-visible");
    toastPaused = false;
    scheduleToastHide(3400);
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
            showToast("Halcyon isn't released yet. Windows installer coming soon.");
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
     1. STICKY TOPBAR, IO SCROLL-SPY & MORPHING HAMBURGER-TO-X MENU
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
    if (mobileMenu) {
      mobileMenu.inert = !open;
    }
  }

  if (mobileMenu) mobileMenu.inert = true;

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
  let scrollRafPending = false;
  let lastScrollY = window.scrollY;

  function applyScrollFrame() {
    scrollRafPending = false;
    const y = window.scrollY;
    const dy = y - lastScrollY;
    if (topbar) {
      const atTop = y < 24;
      topbar.classList.toggle("is-top", atTop);
      if (atTop || topbar.classList.contains("is-open")) {
        topbar.classList.remove("is-hidden");
      } else if (y > 320 && dy > 6) {
        topbar.classList.add("is-hidden");
      } else if (dy < -4) {
        topbar.classList.remove("is-hidden");
      }
    }
    lastScrollY = y;
    if (heroCanvasEl && !prefersReducedMotion && y < 1080) {
      heroCanvasEl.style.transform = `translate3d(0, ${(y * 0.14).toFixed(1)}px, 0)`;
    }
    if (y < 240) {
      navLinks.forEach((a) => a.classList.remove("is-current"));
    }
  }

  function onScroll() {
    if (scrollRafPending) return;
    scrollRafPending = true;
    requestAnimationFrame(applyScrollFrame);
  }
  applyScrollFrame();
  window.addEventListener("scroll", onScroll, { passive: true });

  /* IntersectionObserver-based Scroll-Spy (zero per-scroll getBoundingClientRect) */
  if ("IntersectionObserver" in window && spySections.length) {
    const visibleMap = new Map();
    const spyIO = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          visibleMap.set(entry.target.id, entry.isIntersecting);
        });
        let activeId = "";
        for (const sec of spySections) {
          if (visibleMap.get(sec.id)) {
            activeId = sec.id;
            break;
          }
        }
        if (window.scrollY < 240) activeId = "";
        navLinks.forEach((a) => {
          a.classList.toggle("is-current", activeId !== "" && a.getAttribute("href") === `#${activeId}`);
        });
      },
      { rootMargin: "-25% 0px -55% 0px", threshold: 0 }
    );
    spySections.forEach((sec) => spyIO.observe(sec));
  }

  /* ========================================================================
     2. GRANULAR STAGGERED SCROLL REVEALS, CHOREOGRAPHED PERF BARS & CTA GLOW
     ======================================================================== */
  // Promote key child blocks into staggered .reveal elements so content cascades fluidly on scroll
  const autoRevealTargets = [
    ".section-head",
    ".games-browser",
    ".soon-row",
    ".workbench",
    ".companion-chapter",
    ".perf-bars-grid",
    ".perf-footnote",
    ".step-col",
    ".faq-head",
    ".faq-item",
    ".download-content",
  ];
  document.querySelectorAll(".container.reveal").forEach((c) => c.classList.remove("reveal"));
  document.querySelectorAll("section").forEach((sec) => {
    let idx = 0;
    sec.querySelectorAll(autoRevealTargets.join(",")).forEach((el) => {
      if (el.closest(".hero")) return;
      el.classList.add("reveal");
      el.style.setProperty("--i", String(Math.min(idx, 5)));
      idx += 1;
    });
  });

  const revealEls = Array.from(document.querySelectorAll(".reveal"));
  const perfBlocks = Array.from(document.querySelectorAll(".perf-bar-block"));
  const glowCtaEl = document.querySelector(".glow-cta-wrap");

  function animateMetricCount(el) {
    const target = Number(el.getAttribute("data-count-to"));
    const suffix = el.getAttribute("data-count-suffix") || "";
    if (!Number.isFinite(target) || prefersReducedMotion) {
      el.textContent = `${target.toFixed(1)}${suffix}`;
      return;
    }
    const start = performance.now();
    const duration = 480;
    function tick(now) {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = `${(target * eased).toFixed(1)}${suffix}`;
      if (p < 1) requestAnimationFrame(tick);
      else el.textContent = `${target.toFixed(1)}${suffix}`;
    }
    requestAnimationFrame(tick);
  }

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

    const perfIO = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const block = entry.target;
          block.classList.add("is-block-in");
          const statEl = block.querySelector("[data-count-to]");
          if (statEl) animateMetricCount(statEl);
          perfIO.unobserve(block);
        }
      },
      { threshold: 0.22 }
    );
    perfBlocks.forEach((b) => perfIO.observe(b));

    if (glowCtaEl) {
      new IntersectionObserver(
        (entries) => {
          glowCtaEl.classList.toggle("is-in-view", Boolean(entries[0]?.isIntersecting));
        },
        { threshold: 0.05 }
      ).observe(glowCtaEl);
    }
  } else {
    revealEls.forEach((el) => el.classList.add("is-in"));
    perfBlocks.forEach((b) => b.classList.add("is-block-in"));
  }

  /* ========================================================================
     3. GLIDING SEGMENTED CONTROLS
     ======================================================================== */
  function positionSegThumb(container, instant = false) {
    if (!container) return;
    const thumb = container.querySelector(".seg-thumb");
    const active = container.querySelector("button.is-on");
    if (!thumb || !active) return;
    if (instant || prefersReducedMotion) thumb.classList.add("is-instant");
    thumb.style.width = `${active.offsetWidth}px`;
    thumb.style.height = `${active.offsetHeight}px`;
    thumb.style.transform = `translate3d(${active.offsetLeft}px, ${active.offsetTop}px, 0)`;
    if (instant || prefersReducedMotion) {
      requestAnimationFrame(() => thumb.classList.remove("is-instant"));
    }
  }

  function syncAllSegControls() {
    document.querySelectorAll(".seg-control").forEach((c) => positionSegThumb(c, true));
  }
  document.querySelectorAll('.seg-control[role="tablist"]').forEach((seg) => {
    const tabs = Array.from(seg.querySelectorAll('button[role="tab"]'));
    tabs.forEach((btn, idx) => {
      btn.addEventListener("keydown", (e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") return;
        e.preventDefault();
        let nextIdx = idx;
        if (e.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
        else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + tabs.length) % tabs.length;
        else if (e.key === "Home") nextIdx = 0;
        else if (e.key === "End") nextIdx = tabs.length - 1;
        tabs[nextIdx].focus();
        tabs[nextIdx].click();
      });
    });
  });
  syncAllSegControls();
  window.addEventListener("resize", syncAllSegControls);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(syncAllSegControls);
  }

  /* ========================================================================
     3B. PRE-BAKED ORGANIC BAYER 8x8 DITHERED PAGE ATMOSPHERE (GPU TRANSLATE)
     ======================================================================== */
  const pageDitherEl = document.getElementById("page-dither-canvas");
  if (pageDitherEl) {
    const pctx = pageDitherEl.getContext("2d", { alpha: true });
    const pbuf = document.createElement("canvas");
    const pbctx = pbuf.getContext("2d", { alpha: true });
    const heroSectionEl = document.querySelector(".hero");
    const CELL = 3;
    let ditherScrollPending = false;
    let heroBottomY = 640;

    function bakePageDither() {
      const pw = Math.max(1, window.innerWidth);
      const ph = Math.max(1, Math.round(window.innerHeight * 1.4));
      pageDitherEl.width = pw;
      pageDitherEl.height = ph;
      pageDitherEl.style.height = `${ph}px`;
      heroBottomY = heroSectionEl ? heroSectionEl.offsetTop + heroSectionEl.offsetHeight : 640;

      const pgw = Math.max(1, Math.ceil(pw / CELL));
      const pgh = Math.max(1, Math.ceil(ph / CELL));
      pbuf.width = pgw;
      pbuf.height = pgh;
      const pImg = pbctx.createImageData(pgw, pgh);
      const pData = pImg.data;
      let idx = 0;

      for (let gy = 0; gy < pgh; gy++) {
        const ny = gy / Math.max(1, pgh - 1);
        const wy = ny * 3.1;
        const bRow = (gy & 7) << 3;
        const edgeFade = Math.min(1, gy / 18, (pgh - 1 - gy) / 18);

        for (let gx = 0; gx < pgw; gx++, idx += 4) {
          const nx = gx / Math.max(1, pgw - 1);
          const wx = nx * 2.6;
          const bayer = (BAYER8[bRow + (gx & 7)] + 0.5) / 64;

          const warpX = Math.sin(wy * 1.7 + wx * 0.9) * 0.55 + Math.cos(wy * 2.9 - wx * 1.4) * 0.25;
          const warpY = Math.cos(wx * 1.5 - wy * 1.2) * 0.5 + Math.sin(wx * 2.6 + wy * 1.8) * 0.22;
          const u = wx + warpX;
          const v = wy + warpY;

          const ridgeA = Math.sin(u * 1.65 - v * 1.35) * Math.cos(v * 1.25 + u * 0.75);
          const ridgeB = Math.sin(u * 3.1 + v * 2.4 + 1.1) * 0.38;
          const cloud = ridgeA * 0.72 + ridgeB;

          const ox = nx - 0.88;
          const oy = ny - 0.52;
          const oDist = Math.hypot(ox * 1.25, oy * 0.85);
          const orbitalArc = Math.exp(-Math.pow((oDist - 0.64) / 0.14, 2)) * 0.32;
          const centerCalm = 0.62 + 0.38 * Math.min(1, Math.abs(nx - 0.5) * 1.9);

          const raw = (cloud * 0.48 + orbitalArc - 0.16) * centerCalm * edgeFade;
          const density = Math.max(0, Math.min(0.68, raw));

          if (density > bayer * 0.85) {
            const warmMix = Math.max(0, Math.min(1, (cloud - 0.1) * 1.15)) * (nx < 0.56 ? 0.85 : 0.45);
            const tLum = Math.min(1, density / 0.55);
            pData[idx] = Math.round(142 + warmMix * 74 + tLum * 20);
            pData[idx + 1] = Math.round(138 + warmMix * 58 + tLum * 16);
            pData[idx + 2] = Math.round(166 - warmMix * 10 + tLum * 18);
            pData[idx + 3] = Math.round(16 + tLum * 26);
          }
        }
      }

      pbctx.putImageData(pImg, 0, 0);
      pctx.clearRect(0, 0, pw, ph);
      pctx.imageSmoothingEnabled = false;
      pctx.drawImage(pbuf, 0, 0, pgw, pgh, 0, 0, pgw * CELL, pgh * CELL);
      syncDitherTransform();
    }

    function syncDitherTransform() {
      ditherScrollPending = false;
      const y = window.scrollY;
      const vis = Math.max(0, Math.min(1, (y + window.innerHeight * 0.35 - heroBottomY) / 260));
      pageDitherEl.style.opacity = vis.toFixed(3);
      if (!prefersReducedMotion) {
        const drift = -(y * 0.08) % (window.innerHeight * 0.35);
        pageDitherEl.style.transform = `translate3d(0, ${drift.toFixed(1)}px, 0)`;
      }
    }

    let pdResizeTimer = null;
    window.addEventListener("resize", () => {
      window.clearTimeout(pdResizeTimer);
      pdResizeTimer = window.setTimeout(bakePageDither, 110);
    });
    window.addEventListener(
      "scroll",
      () => {
        if (ditherScrollPending) return;
        ditherScrollPending = true;
        requestAnimationFrame(syncDitherTransform);
      },
      { passive: true }
    );
    bakePageDither();
  }

  /* ========================================================================
     4. PROCEDURAL HERO STARFIELD + CACHED STATIC BAYER SKY (CPU >95% LOWER)
     ======================================================================== */
  if (heroCanvasEl) {
    const hctx = heroCanvasEl.getContext("2d", { alpha: true });
    const staticCanvas = document.createElement("canvas");
    const sctx = staticCanvas.getContext("2d", { alpha: true });
    const PIXEL = 3;
    let hw = 0, hh = 0;
    let twinklers = [];
    let hRaf = 0, hInView = true, hLast = 0;

    function resizeHeroSky() {
      const rect = heroCanvasEl.getBoundingClientRect();
      hw = Math.max(1, Math.floor(rect.width));
      hh = Math.max(1, Math.floor(rect.height));
      heroCanvasEl.width = hw;
      heroCanvasEl.height = hh;
      staticCanvas.width = hw;
      staticCanvas.height = hh;

      const hgw = Math.max(1, Math.ceil(hw / PIXEL));
      const hgh = Math.max(1, Math.ceil(hh / PIXEL));
      const buf = document.createElement("canvas");
      buf.width = hgw;
      buf.height = hgh;
      const bctx = buf.getContext("2d", { alpha: true });
      const img = bctx.createImageData(hgw, hgh);
      const data = img.data;
      twinklers = [];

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
              const warm = hash2(gx + 99, gy + 5) > 0.55;
              twinklers.push({
                x: gx * PIXEL,
                y: gy * PIXEL,
                rgb: warm ? "236,225,202" : "196,206,228",
                speed: 0.9 + (s - 0.996) * 420,
                phase: s * 900,
                fadeOut,
              });
            } else if (s > 0.9918) {
              r = 198; g = 194; b = 204;
              a = Math.round(42 * fadeOut);
            }
          }

          data[p] = r;
          data[p + 1] = g;
          data[p + 2] = b;
          data[p + 3] = a;
        }
      }

      bctx.putImageData(img, 0, 0);
      sctx.clearRect(0, 0, hw, hh);
      sctx.imageSmoothingEnabled = false;
      sctx.drawImage(buf, 0, 0, hgw, hgh, 0, 0, hgw * PIXEL, hgh * PIXEL);
      drawHeroSky(performance.now(), true);
    }

    function drawHeroSky(now, forceOnce = false) {
      if (!hctx) return;
      if (!forceOnce && (!hInView || document.hidden || prefersReducedMotion)) {
        hRaf = 0;
        return;
      }
      if (!forceOnce && now - hLast < 56) {
        hRaf = requestAnimationFrame((ts) => drawHeroSky(ts, false));
        return;
      }
      hLast = now;

      const t = prefersReducedMotion ? 1.5 : now * 0.001;
      hctx.clearRect(0, 0, hw, hh);
      hctx.drawImage(staticCanvas, 0, 0);

      for (let i = 0; i < twinklers.length; i++) {
        const st = twinklers[i];
        const tw = 0.45 + 0.55 * Math.sin(t * st.speed + st.phase);
        const alpha = ((85 + tw * 135) * st.fadeOut) / 255;
        hctx.fillStyle = `rgba(${st.rgb},${alpha.toFixed(3)})`;
        hctx.fillRect(st.x, st.y, PIXEL, PIXEL);
      }

      if (!forceOnce && !prefersReducedMotion) {
        hRaf = requestAnimationFrame((ts) => drawHeroSky(ts, false));
      }
    }

    function maybeStartHeroSky() {
      if (hInView && !document.hidden && !prefersReducedMotion && !hRaf) {
        hRaf = requestAnimationFrame((ts) => drawHeroSky(ts, false));
      }
    }

    if ("IntersectionObserver" in window) {
      new IntersectionObserver(
        (entries) => {
          hInView = Boolean(entries[0]?.isIntersecting);
          maybeStartHeroSky();
        },
        { threshold: 0.02 }
      ).observe(heroCanvasEl);
    }
    document.addEventListener("visibilitychange", maybeStartHeroSky);
    reducedMotionListeners.push((reduced) => {
      if (reduced) drawHeroSky(performance.now(), true);
      else maybeStartHeroSky();
    });

    let heroResizeTimer = null;
    window.addEventListener("resize", () => {
      window.clearTimeout(heroResizeTimer);
      heroResizeTimer = window.setTimeout(resizeHeroSky, 100);
    });
    resizeHeroSky();
    maybeStartHeroSky();
  }

  /* ========================================================================
     5. ROLLING ODOMETER RESET CLOCK & ZERO-TEARDOWN MORNING RUN SIMULATOR
     ======================================================================== */
  const REGIONS = {
    asia: { offset: 8, label: "Next server reset · Asia (04:00)" },
    na: { offset: -5, label: "Next server reset · America (04:00)" },
    eu: { offset: 1, label: "Next server reset · Europe (04:00)" },
  };
  let activeRegion = "asia";

  const clockEl = document.getElementById("hero-reset-clock");
  const clockSubEl = document.getElementById("hero-reset-sub");
  const odoTracks = [];
  let prevClockDigits = "";

  function initOdometerClock() {
    if (!clockEl) return;
    const digitStack = Array.from({ length: 10 }, (_, d) => `<span>${d}</span>`).join("");
    const delays = [40, 40, 20, 20, 0, 0]; // subtle right-to-left cascade on region switch
    let dIdx = 0;
    const parts = [];
    for (let i = 0; i < 8; i++) {
      if (i === 2 || i === 5) {
        parts.push(`<span class="odo-sep" aria-hidden="true">:</span>`);
      } else {
        parts.push(`<span class="odo-digit" aria-hidden="true"><span class="odo-track" data-odo="${dIdx}" style="--odo-d: 0ms" data-region-delay="${delays[dIdx]}ms">${digitStack}</span></span>`);
        dIdx += 1;
      }
    }
    clockEl.innerHTML = parts.join("");
    clockEl.querySelectorAll(".odo-track").forEach((tr) => odoTracks.push(tr));
  }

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

  let regionRollTimer = null;
  function tickClock(isRegionChange = false) {
    const str = getResetCountdown(REGIONS[activeRegion].offset);
    const digits = str.replace(/:/g, "");
    if (clockEl) {
      clockEl.setAttribute("aria-label", `${str} until server reset`);
      if (isRegionChange && !prefersReducedMotion) {
        clockEl.classList.add("is-region-roll");
        window.clearTimeout(regionRollTimer);
        regionRollTimer = window.setTimeout(() => clockEl.classList.remove("is-region-roll"), 420);
      }
      for (let i = 0; i < odoTracks.length; i++) {
        const ch = Number(digits[i]);
        if (prevClockDigits[i] !== digits[i] || !prevClockDigits) {
          const track = odoTracks[i];
          track.style.setProperty("--odo-d", isRegionChange ? track.getAttribute("data-region-delay") || "0ms" : "0ms");
          track.style.transform = `translate3d(0, -${ch * 10}%, 0)`;
        }
      }
      prevClockDigits = digits;
    }
    if (clockSubEl) clockSubEl.textContent = REGIONS[activeRegion].label;
  }

  initOdometerClock();
  document.querySelectorAll("[data-region]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = btn.getAttribute("data-region") || "asia";
      if (next === activeRegion) return;
      activeRegion = next;
      const seg = btn.closest(".seg-control");
      seg?.querySelectorAll("button").forEach((b) => {
        const on = b === btn;
        b.classList.toggle("is-on", on);
        b.setAttribute("aria-selected", String(on));
      });
      positionSegThumb(seg, false);
      tickClock(true);
    });
  });
  tickClock(false);
  window.setInterval(() => tickClock(false), 1000);

  /* Zero-Teardown Hero Morning Run Simulator */
  const HERO_STAMINA = [
    { id: "genshin", name: "Genshin Impact", icon: "./assets/icon-genshin.jpg", accent: "#d6b46a", cur: 148, max: 200, after: 28, unit: "Resin", task: "Farming Whimsy Domain..." },
    { id: "hsr", name: "Honkai: Star Rail", icon: "./assets/icon-hsr.jpg", accent: "#a696d6", cur: 214, max: 300, after: 14, unit: "Power", task: "Clearing Cavern of Corrosion..." },
    { id: "zzz", name: "Zenless Zone Zero", icon: "./assets/icon-zzz.jpg", accent: "#e08e52", cur: 182, max: 240, after: 22, unit: "Battery", task: "Coffee, scratch card & HIA..." },
    { id: "endfield", name: "Arknights: Endfield", icon: "./assets/icon-endfield.jpg", accent: "#cfc96c", cur: 205, max: 240, after: 45, unit: "Sanity", task: "Collecting factory output..." },
    { id: "arknights", name: "Arknights", icon: "./assets/icon-arknights.jpg", accent: "#62a8dc", cur: 118, max: 135, after: 10, unit: "Sanity", task: "Rotating RIIC shifts & 1-7..." },
    { id: "nikke", name: "NIKKE", icon: "./assets/icon-nikke.jpg", accent: "#e07589", cur: 92, max: 100, after: 0, unit: "Outpost", isPct: true, task: "Collecting Outpost & Sim Room..." },
    { id: "fgo", name: "Fate/Grand Order", icon: "./assets/icon-fgo.jpg", accent: "#86a0d4", cur: 134, max: 144, after: 14, unit: "AP", alpha: true, task: "Running 3-turn MaaFgo plan..." },
  ];

  function formatHeroStamina(g, val) {
    return g.isPct ? `${val}% ${g.unit}` : `${val}/${g.max} ${g.unit}`;
  }

  const staminaListEl = document.getElementById("hero-stamina-list");
  const runBtnEl = document.getElementById("hero-run-btn");
  const sweepBadgeEl = document.getElementById("hero-sweep-badge");
  const sweepLogEl = document.getElementById("hero-sweep-log");

  const staminaRefs = [];
  let sweepTimer = null;
  let sweepIndex = -1;
  let drainRaf = 0;
  let activeSweepAnim = null;

  function initHeroStamina() {
    if (!staminaListEl) return;
    staminaListEl.innerHTML = HERO_STAMINA.map((g, idx) => {
      const ratio = (g.cur / g.max).toFixed(4);
      return `
        <div class="cc-row" data-stamina-idx="${idx}" style="--row-accent: ${g.accent}">
          <img src="${g.icon}" alt="" class="cc-row-thumb" />
          <div class="cc-row-mid">
            <div class="cc-row-head">
              <span class="cc-row-name">${g.name}${g.alpha ? `<span class="cc-alpha-tag">Alpha</span>` : ""}</span>
              <span class="cc-row-val tabular">${formatHeroStamina(g, g.cur)}</span>
            </div>
            <div class="cc-bar"><i style="--bar-ratio: ${ratio}; background: ${g.accent}"></i></div>
          </div>
          <span class="cc-row-state">
            <span class="cc-state-dot" aria-hidden="true"></span>
            ${HERO_CHECK_SVG}
            <span class="cc-state-text">Queued</span>
          </span>
          <span class="cc-row-sweep" aria-hidden="true"></span>
        </div>
      `;
    }).join("");

    staminaListEl.querySelectorAll(".cc-row").forEach((row, idx) => {
      staminaRefs[idx] = {
        row,
        valEl: row.querySelector(".cc-row-val"),
        barEl: row.querySelector(".cc-bar i"),
        stateEl: row.querySelector(".cc-row-state"),
        stateTextEl: row.querySelector(".cc-state-text"),
        sweepEl: row.querySelector(".cc-row-sweep"),
      };
    });
  }

  function animateRowDrain(idx) {
    window.cancelAnimationFrame(drainRaf);
    if (activeSweepAnim) {
      activeSweepAnim.cancel();
      activeSweepAnim = null;
    }
    const g = HERO_STAMINA[idx];
    const ref = staminaRefs[idx];
    if (!g || !ref) return;

    ref.barEl.classList.remove("is-resetting");
    ref.barEl.style.setProperty("--bar-ratio", (g.after / g.max).toFixed(4));

    if (!prefersReducedMotion && typeof ref.sweepEl.animate === "function") {
      activeSweepAnim = ref.sweepEl.animate(
        [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }],
        { duration: 1150, easing: "linear", fill: "forwards" }
      );
    }

    if (prefersReducedMotion) {
      ref.valEl.textContent = formatHeroStamina(g, g.after);
      return;
    }

    const start = performance.now();
    const dur = 920;
    function step(now) {
      const p = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      const val = Math.round(g.cur + (g.after - g.cur) * eased);
      ref.valEl.textContent = formatHeroStamina(g, val);
      if (p < 1) drainRaf = requestAnimationFrame(step);
    }
    drainRaf = requestAnimationFrame(step);
  }

  function syncHeroStaminaUI(isReset = false) {
    HERO_STAMINA.forEach((g, idx) => {
      const ref = staminaRefs[idx];
      if (!ref) return;
      const isRunning = sweepIndex === idx;
      const isDone = sweepIndex > idx || sweepIndex === HERO_STAMINA.length;

      ref.row.classList.toggle("is-active", isRunning);
      ref.stateEl.classList.toggle("is-run", isRunning);
      ref.stateEl.classList.toggle("is-done", isDone);
      ref.stateTextEl.textContent = isRunning ? "Running" : isDone ? "Done" : "Queued";

      if (isReset) {
        ref.barEl.classList.add("is-resetting");
        ref.barEl.style.setProperty("--bar-ratio", (g.cur / g.max).toFixed(4));
        ref.valEl.textContent = formatHeroStamina(g, g.cur);
      } else if (isDone) {
        ref.barEl.classList.remove("is-resetting");
        ref.barEl.style.setProperty("--bar-ratio", (g.after / g.max).toFixed(4));
        ref.valEl.textContent = formatHeroStamina(g, g.after);
      }
    });
  }

  function stopSweep(resetToIdle) {
    if (sweepTimer) {
      window.clearInterval(sweepTimer);
      sweepTimer = null;
    }
    window.cancelAnimationFrame(drainRaf);
    if (activeSweepAnim) {
      activeSweepAnim.cancel();
      activeSweepAnim = null;
    }
    if (resetToIdle) {
      sweepIndex = -1;
      if (sweepBadgeEl) {
        sweepBadgeEl.textContent = "Ready for 4:00 AM";
        sweepBadgeEl.classList.remove("is-running");
      }
      if (sweepLogEl) sweepLogEl.textContent = "All daily check-ins claimed (4 of 4)";
    }
    if (runBtnEl) {
      runBtnEl.classList.remove("is-stop");
      runBtnEl.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg><span>${sweepIndex === HERO_STAMINA.length ? "Run again" : "Try morning run"}</span>`;
    }
    syncHeroStaminaUI(resetToIdle);
  }

  initHeroStamina();
  if (runBtnEl) {
    runBtnEl.addEventListener("click", () => {
      if (sweepTimer) {
        stopSweep(true);
        return;
      }
      // Reset all rows cleanly before starting a fresh run
      sweepIndex = -1;
      syncHeroStaminaUI(true);

      sweepIndex = 0;
      if (sweepBadgeEl) {
        sweepBadgeEl.textContent = "Running sweep...";
        sweepBadgeEl.classList.add("is-running");
      }
      if (sweepLogEl) sweepLogEl.textContent = HERO_STAMINA[0].task;
      runBtnEl.classList.add("is-stop");
      runBtnEl.innerHTML = `<span>Stop preview</span>`;
      syncHeroStaminaUI(false);
      animateRowDrain(0);

      sweepTimer = window.setInterval(() => {
        sweepIndex += 1;
        if (sweepIndex >= HERO_STAMINA.length) {
          sweepIndex = HERO_STAMINA.length;
          if (sweepBadgeEl) {
            sweepBadgeEl.textContent = `All ${HERO_STAMINA.length} finished`;
            sweepBadgeEl.classList.remove("is-running");
          }
          if (sweepLogEl) sweepLogEl.textContent = `Discord summary sent · ${HERO_STAMINA.length} captures saved`;
          stopSweep(false);
          return;
        }
        if (sweepLogEl) sweepLogEl.textContent = HERO_STAMINA[sweepIndex].task;
        syncHeroStaminaUI(false);
        animateRowDrain(sweepIndex);
      }, 1250);
    });
  }

  /* ========================================================================
     6. GLIDING GAME DOCK + ZERO-FLASH DUAL-LAYER CINEMA SPOTLIGHT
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
        "Pick your favorite artifact or talent domain from a searchable list. Halcyon handles Resin spending, Katheryne rewards, expeditions, and auto-salvage while you sleep.",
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
      dockBot: "March7th",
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
      accent: "#e08e52",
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
      accent: "#cfc96c",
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
      accent: "#62a8dc",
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
      dockBot: "NKAS",
      accent: "#e07589",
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
    {
      id: "morimens",
      name: "Morimens",
      shortName: "Morimens",
      bot: "Eremora UID",
      dockBot: "Eremora",
      providerLine: "Live profile via Eremora UID",
      accent: "#8fb5b0",
      icon: "./assets/icon-morimens.jpg",
      banner: "./assets/banner-morimens.jpg",
      pos: "62% 28%",
      blurb:
        "Syncs your Keeper dossier via Eremora UID alongside your automated games, complete with Awakener builds, Enlightenment pips, D-Zone and Phantasmal Dive history, pre-launch settings, and local playtime.",
      meterLabel: "D-Zone & Phantasmal Dive",
      meterVal: "Wave 5 · Alert IV",
      meterPct: 86,
      meterLeft: "Keeper dossier · Awakener showcase",
      meterRight: "Eremora synced",
      tasks: [
        "Fetches your Keeper profile, Awakener showcase, and Wheel of Destiny setups via Eremora UID",
        "Displays Enlightenment build pips, realm compositions, and stat breakdowns cleanly",
        "Tracks D-Zone, Phantasmal Dive, and seasonal challenge cycle history",
        "Includes pre-launch display/graphics settings, 1-click Play launch, and local playtime tracking",
      ],
      tags: ["Eremora UID profile", "Enlightenment builds", "D-Zone & Dive history", "Playtime & settings"],
    },
    {
      id: "wuwa",
      name: "Wuthering Waves",
      shortName: "WuWa",
      bot: "Launcher & profile",
      dockBot: "Kuro Pass",
      providerLine: "Kuro Pass · Launcher & profile",
      accent: "#6db8ae",
      icon: "./assets/icon-wuwa.jpg",
      banner: "./assets/banner-wuwa.jpg",
      pos: "50% 28%",
      blurb:
        "Stays strictly launcher-only while giving you a live Rover dossier via Kuro Pass, real-time Waveplates and Crystal Solvent overflow, exploration and Melody Box telemetry, and local Client.log Convene pity tracking.",
      meterLabel: "Waveplates",
      meterVal: "186 / 240",
      meterPct: 78,
      meterLeft: "+120 Crystal Solvent · 100/100 Activity",
      meterRight: "Kuro Pass synced",
      tasks: [
        "Tracks live Waveplates, Crystal Solvent overflow, Daily Activity, Pioneer Podcast BP, and Weekly Bosses",
        "Parses your local Client.log for 5★ Convene pity (soft pity at 66 / hard pity at 80) with zero cloud uploads",
        "Signs in natively via Kuro Global PC SDK with an isolated WebView2 verification popup",
        "Includes direct Play launch, Unreal Engine CLI flags (-dx11/-dx12), Discord RPC, and local playtime tracking",
      ],
      tags: ["Live Waveplates", "Local Convene pity", "Kuro Pass dossier", "Launcher-only & RPC"],
    },
    {
      id: "fgo",
      name: "Fate/Grand Order",
      shortName: "FGO",
      bot: "MaaFgo (Alpha)",
      dockBot: "MaaFgo",
      providerLine: "Powered by MaaFgo (Alpha)",
      accent: "#86a0d4",
      icon: "./assets/icon-fgo.jpg",
      banner: "./assets/banner-fgo.jpg",
      pos: "50% 42%",
      blurb:
        "Now live in Alpha with MaaFgo automation, a visual 3-turn Battle Skill Maker for wave-by-wave skills and Noble Phantasms, Rayshift Master Support Lists, and a searchable Atlas Academy Servant index.",
      meterLabel: "MaaFgo Automation (Alpha)",
      meterVal: "3-Turn Plan Ready",
      meterPct: 92,
      meterLeft: "Battle Skill Maker · Rayshift Support Lists",
      meterRight: "NA / JP / CN / TW / KR",
      tasks: [
        "Builds 3-turn farming plans visually with Servant skills, Mystic Codes, NP chains, and card priority",
        "Launches MaaFgo cleanly inside Halcyon schedules and visual routines with live run captures",
        "Syncs your Master dossier and Support Lists via Rayshift Friend Code with Servant & CE inspection",
        "Includes active event & Weekly Master Mission timers plus a searchable Atlas Academy Servant index",
      ],
      tags: ["MaaFgo (Alpha)", "Battle Skill Maker", "Rayshift Support Lists", "Atlas Servant index"],
    },
  ];

  let selectedGameIdx = 0;
  const gameGridEl = document.getElementById("game-grid");
  const spotlightEl = document.getElementById("game-spotlight");
  let dockThumbEl = null;
  let spotRefs = null;
  let spotArtAnim = null;
  let spotSwapNonce = 0;
  let bannersPreloaded = false;

  function preloadGameBanners() {
    if (bannersPreloaded) return;
    bannersPreloaded = true;
    GAMES.forEach((g) => {
      const img = new Image();
      img.src = g.banner;
    });
  }

  if ("IntersectionObserver" in window && gameGridEl) {
    const preIO = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          preloadGameBanners();
          preIO.disconnect();
        }
      },
      { rootMargin: "300px 0px" }
    );
    preIO.observe(gameGridEl);
  }

  function positionDockThumb(instant = false) {
    if (!gameGridEl || !dockThumbEl) return;
    const active = gameGridEl.querySelector(".game-dock-btn.is-selected");
    if (!active) return;
    const g = GAMES[selectedGameIdx];
    if (instant || prefersReducedMotion) dockThumbEl.classList.add("is-instant");
    dockThumbEl.style.width = `${active.offsetWidth}px`;
    dockThumbEl.style.height = `${active.offsetHeight}px`;
    dockThumbEl.style.transform = `translate3d(${active.offsetLeft}px, ${active.offsetTop}px, 0)`;
    dockThumbEl.style.setProperty("--dock-accent", g.accent);
    if (instant || prefersReducedMotion) {
      requestAnimationFrame(() => dockThumbEl.classList.remove("is-instant"));
    }
  }

  function renderGameGrid() {
    if (!gameGridEl) return;
    gameGridEl.innerHTML =
      `<span class="game-dock-thumb" aria-hidden="true"></span>` +
      GAMES.map((g, idx) => {
        const selected = idx === selectedGameIdx;
        return `
          <button
            type="button"
            class="game-dock-btn ${selected ? "is-selected" : ""}"
            role="tab"
            aria-selected="${selected}"
            aria-controls="game-spotlight"
            aria-label="${g.name} (${g.bot})"
            data-game-idx="${idx}"
            style="--card-accent: ${g.accent}"
          >
            <img src="${g.icon}" alt="" class="game-dock-icon" loading="lazy" />
            <span class="game-dock-meta">
              <span class="game-dock-name">${g.shortName}</span>
              <span class="game-dock-bot">${g.dockBot || g.bot}</span>
            </span>
          </button>
        `;
      }).join("");

    dockThumbEl = gameGridEl.querySelector(".game-dock-thumb");
    const buttons = Array.from(gameGridEl.querySelectorAll("[data-game-idx]"));
    buttons.forEach((btn, idx) => {
      btn.addEventListener("click", () => selectGame(idx));
      btn.addEventListener("keydown", (e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        const nextIdx = (idx + (e.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
        buttons[nextIdx].focus();
        selectGame(nextIdx);
      });
    });
    positionDockThumb(true);
    window.addEventListener("resize", () => positionDockThumb(true));
  }

  function initSpotlight() {
    if (!spotlightEl) return;
    const g = GAMES[selectedGameIdx];
    spotlightEl.innerHTML = `
      <div class="spot-visual">
        <img src="${g.banner}" alt="${g.name}" class="spot-art spot-art--back" style="object-position: ${g.pos}" />
        <img src="${g.banner}" alt="" class="spot-art spot-art--front" style="object-position: ${g.pos}" aria-hidden="true" />
        <div class="spot-scrim"></div>
        <div class="spot-top">
          <div class="spot-head-row">
            <img src="${g.icon}" alt="" class="spot-icon" />
            <div>
              <h3 class="spot-title">${g.fullName || g.name}</h3>
              <div class="spot-bot-line">
                <i style="background: ${g.accent}"></i>
                <span>${g.providerLine || `Powered by ${g.bot}`}</span>
              </div>
            </div>
          </div>
          <p class="spot-blurb">${g.blurb}</p>
        </div>

        <div class="spot-bottom">
          <div class="spot-meter">
            <div class="spot-meter-head">
              <span class="spot-meter-label">${g.meterLabel}</span>
              <span class="spot-meter-num tabular" style="color: ${g.accent}">${g.meterVal}</span>
            </div>
            <div class="spot-meter-bar">
              <i style="--meter-ratio: ${(g.meterPct / 100).toFixed(3)}; background: ${g.accent}"></i>
            </div>
            <div class="spot-meter-foot">
              <span class="spot-meter-left">${g.meterLeft}</span>
              <span class="spot-meter-right tabular">${g.meterRight}</span>
            </div>
          </div>
        </div>
      </div>

      <div class="spot-details">
        <div>
          <h4 class="spot-checklist-title">What Halcyon handles for you</h4>
          <ul class="spot-checklist">
            ${g.tasks.map((t, idx) => `<li style="--idx: ${idx}"><span class="spot-check" aria-hidden="true">✓</span><span class="spot-task-text">${t}</span></li>`).join("")}
          </ul>
        </div>
        <ul class="spot-highlights" aria-label="Included capabilities">
          ${g.tags.map((tag) => `<li>${tag}</li>`).join("")}
        </ul>
      </div>
    `;

    spotRefs = {
      artBack: spotlightEl.querySelector(".spot-art--back"),
      artFront: spotlightEl.querySelector(".spot-art--front"),
      icon: spotlightEl.querySelector(".spot-icon"),
      title: spotlightEl.querySelector(".spot-title"),
      botDot: spotlightEl.querySelector(".spot-bot-line i"),
      botText: spotlightEl.querySelector(".spot-bot-line span"),
      blurb: spotlightEl.querySelector(".spot-blurb"),
      meterLabel: spotlightEl.querySelector(".spot-meter-label"),
      meterNum: spotlightEl.querySelector(".spot-meter-num"),
      meterFill: spotlightEl.querySelector(".spot-meter-bar i"),
      meterLeft: spotlightEl.querySelector(".spot-meter-left"),
      meterRight: spotlightEl.querySelector(".spot-meter-right"),
      checklistItems: Array.from(spotlightEl.querySelectorAll(".spot-checklist li")),
      highlightItems: Array.from(spotlightEl.querySelectorAll(".spot-highlights li")),
    };

    /* Mobile horizontal touch swipe on Cinema Spotlight */
    let touchStartX = 0, touchStartY = 0;
    spotlightEl.addEventListener(
      "touchstart",
      (e) => {
        if (e.touches.length !== 1) return;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
      },
      { passive: true }
    );
    spotlightEl.addEventListener(
      "touchend",
      (e) => {
        if (!e.changedTouches.length) return;
        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = e.changedTouches[0].clientY - touchStartY;
        if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          const dir = dx < 0 ? 1 : -1;
          selectGame((selectedGameIdx + dir + GAMES.length) % GAMES.length);
        }
      },
      { passive: true }
    );
  }

  function selectGame(nextIdx) {
    if (nextIdx === selectedGameIdx || !spotRefs) return;
    const prevIdx = selectedGameIdx;
    const dir = nextIdx > prevIdx ? 1 : -1;
    selectedGameIdx = nextIdx;
    const g = GAMES[nextIdx];

    if (gameGridEl) {
      gameGridEl.querySelectorAll("[data-game-idx]").forEach((b, i) => {
        const isSel = i === selectedGameIdx;
        b.classList.toggle("is-selected", isSel);
        b.setAttribute("aria-selected", String(isSel));
      });
      positionDockThumb(false);
    }

    // Patch persistent DOM cleanly in place (zero flash / zero teardown)
    spotRefs.icon.src = g.icon;
    spotRefs.title.textContent = g.fullName || g.name;
    spotRefs.botDot.style.background = g.accent;
    spotRefs.botText.textContent = g.providerLine || `Powered by ${g.bot}`;
    spotRefs.blurb.textContent = g.blurb;
    spotRefs.meterLabel.textContent = g.meterLabel;
    spotRefs.meterNum.textContent = g.meterVal;
    spotRefs.meterNum.style.color = g.accent;
    spotRefs.meterFill.style.setProperty("--meter-ratio", (g.meterPct / 100).toFixed(3));
    spotRefs.meterFill.style.background = g.accent;
    spotRefs.meterLeft.textContent = g.meterLeft;
    spotRefs.meterRight.textContent = g.meterRight;

    const staggerDelays = [0, 35, 65, 90];
    spotRefs.checklistItems.forEach((li, i) => {
      const textSpan = li.querySelector(".spot-task-text");
      if (textSpan) textSpan.textContent = g.tasks[i] || "";
      if (!prefersReducedMotion && typeof li.animate === "function") {
        li.animate(
          [{ opacity: 0.2, transform: "translateY(4px)" }, { opacity: 1, transform: "translateY(0)" }],
          { duration: 210, delay: staggerDelays[i] || 0, easing: "cubic-bezier(0.23, 1, 0.32, 1)", fill: "backwards" }
        );
      }
    });
    spotRefs.highlightItems.forEach((li, i) => {
      li.textContent = g.tags[i] || "";
    });

    // Dual-layer zero-flash directional clip-path art reveal
    const nonce = ++spotSwapNonce;
    const prevSrc = spotRefs.artFront.getAttribute("src");
    const prevPos = spotRefs.artFront.style.objectPosition;
    spotRefs.artBack.src = prevSrc || g.banner;
    spotRefs.artBack.style.objectPosition = prevPos || g.pos;
    spotRefs.artBack.alt = g.name;

    const incoming = new Image();
    incoming.src = g.banner;
    const commitArt = () => {
      if (nonce !== spotSwapNonce) return;
      spotRefs.artFront.src = g.banner;
      spotRefs.artFront.style.objectPosition = g.pos;
      if (spotArtAnim) spotArtAnim.cancel();
      if (typeof spotRefs.artFront.animate !== "function") return;
      if (prefersReducedMotion) {
        spotArtAnim = spotRefs.artFront.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: "ease" });
      } else {
        const startClip = dir > 0 ? "inset(0 0 0 100%)" : "inset(0 100% 0 0)";
        spotArtAnim = spotRefs.artFront.animate(
          [
            { clipPath: startClip, transform: "scale(1.035)" },
            { clipPath: "inset(0 0 0 0)", transform: "scale(1)" },
          ],
          { duration: 280, easing: "cubic-bezier(0.23, 1, 0.32, 1)", fill: "forwards" }
        );
      }
    };
    if (typeof incoming.decode === "function") {
      incoming.decode().then(commitArt, commitArt);
    } else {
      commitArt();
    }
  }

  renderGameGrid();
  initSpotlight();

  // Wire hero desktop sidebar rail game buttons -> jump smoothly to #games and select that game
  document.querySelectorAll("[data-jump-game]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.getAttribute("data-jump-game"));
      if (Number.isFinite(idx)) selectGame(idx);
      document.getElementById("games")?.scrollIntoView({
        behavior: prefersReducedMotion ? "auto" : "smooth",
        block: "start",
      });
    });
  });

  /* ========================================================================
     7. INTERACTIVE VISUAL ROUTINE WORKBENCH (ZERO-TEARDOWN + INLINE DRAWER)
     ======================================================================== */
  const wbState = {
    preset: "daily",
    selectedNode: "genshin",
    mobileOpen: true,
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
  const wbShell = document.getElementById("wb-inspector-shell");
  const wbBody = document.querySelector(".wb-body");

  let renderedInspectorNode = null;
  let prevWillRunGi = wbState.resin >= 160;
  let pulseTimers = [];
  let dryRunAnim = null;

  function triggerSignalPulseWave(willRunGi) {
    if (prefersReducedMotion) return;
    pulseTimers.forEach((t) => window.clearTimeout(t));
    pulseTimers = [];
    document.querySelectorAll("[data-wb-node]").forEach((el) => {
      el.classList.remove("is-pulsed", "is-pulsed-bypass");
    });

    const path = willRunGi
      ? ["trigger", "condition", "genshin", "hsr", "end"]
      : ["trigger", "condition", "hsr", "end"];
    const cls = willRunGi ? "is-pulsed" : "is-pulsed-bypass";

    path.forEach((nodeId, idx) => {
      const nodeEl = document.querySelector(`[data-wb-node="${nodeId}"]`);
      if (!nodeEl) return;
      const tOn = window.setTimeout(() => {
        nodeEl.classList.add(cls);
        const tOff = window.setTimeout(() => nodeEl.classList.remove(cls), 300);
        pulseTimers.push(tOff);
      }, idx * 55);
      pulseTimers.push(tOn);
    });
  }

  function placeWorkbenchInspector(anchorNode = null) {
    if (!wbShell || !wbBody) return;
    const isMobile = window.innerWidth <= 1120;
    if (isMobile) {
      const activeNode = document.querySelector(`[data-wb-node="${wbState.selectedNode}"]`);
      wbShell.classList.add("is-inline");
      const moved = activeNode && wbShell.previousElementSibling !== activeNode;
      if (moved) {
        const beforeTop = anchorNode ? anchorNode.getBoundingClientRect().top : null;
        // Move already-open shell in a single frame and compensate scroll so the tapped node never jumps
        wbShell.classList.toggle("is-open", wbState.mobileOpen);
        activeNode.after(wbShell);
        if (beforeTop !== null) {
          const afterTop = anchorNode.getBoundingClientRect().top;
          const delta = afterTop - beforeTop;
          if (Math.abs(delta) > 1) {
            const root = document.documentElement;
            root.style.scrollBehavior = "auto";
            window.scrollBy(0, delta);
            root.style.scrollBehavior = "";
          }
        }
      } else {
        wbShell.classList.toggle("is-open", wbState.mobileOpen);
      }
      wbShell.inert = !wbState.mobileOpen;
    } else {
      if (wbShell.parentElement !== wbBody) {
        wbBody.appendChild(wbShell);
      }
      wbShell.classList.remove("is-inline");
      wbShell.classList.add("is-open");
      wbShell.inert = false;
    }
  }

  function syncWorkbenchVisuals() {
    const willRunGi = wbState.resin >= 160;

    if (wbSlider) {
      wbSlider.value = String(wbState.resin);
      wbSlider.classList.toggle("is-below-threshold", !willRunGi);
    }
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
      condPill.className = `wf-status ${willRunGi ? "is-sage" : "is-gold"}`;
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
      giPill.className = `wf-status ${willRunGi ? "is-sage" : "is-gold"}`;
    }
    if (giDomain) giDomain.textContent = wbState.giDomain.split(" (")[0];
    if (giMeta) giMeta.textContent = wbState.giCondense ? "Auto-condense · BetterGI" : "Original Resin · BetterGI";

    const hsrPill = document.getElementById("wf-hsr-pill");
    const hsrStage = document.getElementById("wf-hsr-stage");
    const hsrMeta = document.getElementById("wf-hsr-meta");
    const hsrCustom = wbState.hsrWeeklyDU || wbState.hsrStage !== "Path of Dreamdive";
    if (hsrPill) {
      hsrPill.textContent = hsrCustom ? "Custom" : "Config";
      hsrPill.className = `wf-status ${hsrCustom ? "is-violet" : ""}`;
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
      endPill.className = `wf-status ${wbState.cancelOnError ? "is-sage" : "is-gold"}`;
    }

    if (wbDryRun) {
      const endShort = wbState.endAction.includes("sleep") ? "Sleep" : wbState.endAction.split(" ")[0];
      const nextText = willRunGi
        ? `Dry-run: Genshin → Star Rail → ${endShort}`
        : `Dry-run: Skip Genshin → Star Rail → ${endShort}`;
      if (wbDryRun.textContent !== nextText && !prefersReducedMotion && typeof wbDryRun.animate === "function") {
        if (dryRunAnim) dryRunAnim.cancel();
        dryRunAnim = wbDryRun.animate(
          [{ transform: "scale(0.97)", opacity: 0.72 }, { transform: "scale(1)", opacity: 1 }],
          { duration: 200, easing: "cubic-bezier(0.23, 1, 0.32, 1)" }
        );
      }
      wbDryRun.textContent = nextText;
      wbDryRun.classList.toggle("is-branch", !willRunGi);
    }

    document.querySelectorAll("[data-wb-node]").forEach((el) => {
      const isSelected = el.getAttribute("data-wb-node") === wbState.selectedNode;
      el.classList.toggle("is-selected", isSelected && (window.innerWidth > 1120 || wbState.mobileOpen));
    });

    if (willRunGi !== prevWillRunGi) {
      prevWillRunGi = willRunGi;
      triggerSignalPulseWave(willRunGi);
    }
  }

  /* Patch Inspector Controls in Place (zero DOM destruction on switch/select/slider) */
  function patchWorkbenchInspector() {
    const node = wbState.selectedNode;
    if (node === "trigger") {
      const sel = document.getElementById("wbi-trig-sel");
      const sw = document.getElementById("wbi-elev-sw");
      if (sel && sel.value !== wbState.triggerMode) sel.value = wbState.triggerMode;
      if (sw) sw.setAttribute("aria-checked", String(wbState.elevatedTask));
    } else if (node === "condition") {
      const pathEl = document.getElementById("wbi-cond-path");
      if (pathEl) pathEl.textContent = `Current path: ${wbState.resin >= 160 ? "True → Run Genshin" : "False → Skip Genshin"}`;
      const resinSeg = document.getElementById("wbi-resin-seg");
      if (resinSeg) {
        const bucket = wbState.resin < 120 ? "90" : wbState.resin < 195 ? "176" : "200";
        resinSeg.querySelectorAll("[data-sim-resin]").forEach((b) => {
          const on = b.getAttribute("data-sim-resin") === bucket;
          b.classList.toggle("is-on", on);
          b.setAttribute("aria-selected", String(on));
        });
        positionSegThumb(resinSeg, false);
      }
    } else if (node === "genshin") {
      const isCustom = wbState.giDomain !== "Faded Theater (Whimsy)" || !wbState.giCondense;
      const sel = document.getElementById("wbi-gi-sel");
      const sw = document.getElementById("wbi-gi-cond");
      const dot = document.getElementById("wbi-gi-custom");
      const rst = document.getElementById("wbi-gi-reset");
      if (sel && sel.value !== wbState.giDomain) sel.value = wbState.giDomain;
      if (sw) sw.setAttribute("aria-checked", String(wbState.giCondense));
      if (dot) dot.hidden = wbState.giDomain === "Faded Theater (Whimsy)";
      if (rst) rst.hidden = !isCustom;
    } else if (node === "hsr") {
      const isCustom = wbState.hsrWeeklyDU || wbState.hsrStage !== "Path of Dreamdive";
      const sel = document.getElementById("wbi-hsr-sel");
      const sw = document.getElementById("wbi-hsr-du");
      const duSub = document.getElementById("wbi-hsr-du-sub");
      const dot = document.getElementById("wbi-hsr-custom");
      const rst = document.getElementById("wbi-hsr-reset");
      if (sel && sel.value !== wbState.hsrStage) sel.value = wbState.hsrStage;
      if (sw) sw.setAttribute("aria-checked", String(wbState.hsrWeeklyDU));
      if (duSub) duSub.textContent = wbState.hsrWeeklyDU ? "Custom ON for this routine" : "Inherited OFF from Config";
      if (dot) dot.hidden = wbState.hsrStage === "Path of Dreamdive";
      if (rst) rst.hidden = !isCustom;
    } else if (node === "end") {
      const sel = document.getElementById("wbi-end-sel");
      const sw = document.getElementById("wbi-end-safe");
      if (sel && sel.value !== wbState.endAction) sel.value = wbState.endAction;
      if (sw) sw.setAttribute("aria-checked", String(wbState.cancelOnError));
    }
  }

  function renderWorkbenchInspector(anchorNode = null) {
    if (!wbInspector) return;
    placeWorkbenchInspector(anchorNode);
    const node = wbState.selectedNode;

    if (renderedInspectorNode === node) {
      patchWorkbenchInspector();
      return;
    }
    renderedInspectorNode = node;

    if (node === "trigger") {
      wbInspector.innerHTML = `<div class="wb-inspector-inner">
        <div>
          <div class="wbi-head">
            <div class="wbi-title-wrap">
              <div>
                <div class="wbi-title">Trigger inspector</div>
                <div class="wbi-sub">When this routine wakes up</div>
              </div>
            </div>
          </div>
          <div class="wbi-fields" style="margin-top: 14px">
            <div class="wbi-field">
              <label for="wbi-trig-sel">Schedule</label>
              <select id="wbi-trig-sel" class="wbi-select">
                <option value="Daily 4:00 AM">Daily · 4:00 AM (after server reset)</option>
                <option value="Sunday 4:00 AM">Weekly · Sunday 4:00 AM</option>
                <option value="Manual only">Manual run only (no Windows task)</option>
              </select>
            </div>
            <div class="wbi-toggle-row">
              <div>
                <strong>Elevated Task Scheduler</strong>
                <span>Runs cleanly via HalcyonGachaDailies</span>
              </div>
              <button type="button" class="halcyon-switch" role="switch" aria-checked="true" id="wbi-elev-sw" aria-label="Toggle elevated task"></button>
            </div>
          </div>
        </div>
        <div class="wbi-foot">Halcyon registers native Windows Task Scheduler jobs with zero always-on background process required.</div>
      </div>`;
      document.getElementById("wbi-trig-sel")?.addEventListener("change", (e) => {
        wbState.triggerMode = e.target.value;
        syncWorkbenchVisuals();
      });
      document.getElementById("wbi-elev-sw")?.addEventListener("click", () => {
        wbState.elevatedTask = !wbState.elevatedTask;
        syncWorkbenchVisuals();
        patchWorkbenchInspector();
      });
    } else if (node === "condition") {
      wbInspector.innerHTML = `<div class="wb-inspector-inner">
        <div>
          <div class="wbi-head">
            <div class="wbi-title-wrap">
              <div>
                <div class="wbi-title">Stamina condition</div>
                <div class="wbi-sub">Branch on live HoYoLAB / SKPort notes</div>
              </div>
            </div>
          </div>
          <div class="wbi-fields" style="margin-top: 14px">
            <div class="wbi-field">
              <label>Test branch with simulated Resin</label>
              <div class="seg-control seg-control--full" id="wbi-resin-seg" role="tablist" aria-label="Simulated Resin preset">
                <span class="seg-thumb" aria-hidden="true"></span>
                <button type="button" role="tab" aria-selected="false" data-sim-resin="90">Low</button>
                <button type="button" role="tab" aria-selected="true" class="is-on" data-sim-resin="176">Ready</button>
                <button type="button" role="tab" aria-selected="false" data-sim-resin="200">Capped</button>
              </div>
            </div>
            <div class="wbi-toggle-row">
              <div>
                <strong id="wbi-cond-path">Current path: True → Run Genshin</strong>
                <span>Threshold: Original Resin ≥ 160</span>
              </div>
            </div>
          </div>
        </div>
        <div class="wbi-foot">Checks official live notes before launching any game and skips low-stamina titles automatically.</div>
      </div>`;
      wbInspector.querySelectorAll("[data-sim-resin]").forEach((b) => {
        b.addEventListener("click", () => {
          wbState.resin = Number(b.getAttribute("data-sim-resin"));
          syncWorkbenchVisuals();
          patchWorkbenchInspector();
        });
      });
      const resinSeg = document.getElementById("wbi-resin-seg");
      patchWorkbenchInspector();
      positionSegThumb(resinSeg, true);
      return;
    } else if (node === "genshin") {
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
            <button type="button" class="wbi-reset" id="wbi-gi-reset" hidden>Reset</button>
          </div>
          <div class="wbi-fields" style="margin-top: 14px">
            <div class="wbi-field">
              <label for="wbi-gi-sel">
                <span>Target domain</span>
                <span class="wbi-custom-dot" id="wbi-gi-custom" hidden>Custom</span>
              </label>
              <select id="wbi-gi-sel" class="wbi-select">
                <option value="Faded Theater (Whimsy)">Faded Theater (Whimsy)</option>
                <option value="Denouement of Sin (Golden Troupe)">Denouement of Sin (Golden Troupe)</option>
                <option value="Spire of Solitary Enlightenment">Spire of Solitary Enlightenment</option>
                <option value="Momiji-Dyed Court (Emblem)">Momiji-Dyed Court (Emblem)</option>
              </select>
            </div>
            <div class="wbi-toggle-row">
              <div>
                <strong>Auto-condense Resin</strong>
                <span>Craft &amp; spend Condensed Resin first</span>
              </div>
              <button type="button" class="halcyon-switch" role="switch" aria-checked="true" id="wbi-gi-cond" aria-label="Toggle auto-condense Resin"></button>
            </div>
          </div>
        </div>
        <div class="wbi-foot">Original BetterGI config is backed up before the run and restored automatically on exit.</div>
      </div>`;
      document.getElementById("wbi-gi-sel")?.addEventListener("change", (e) => {
        wbState.giDomain = e.target.value;
        syncWorkbenchVisuals();
        patchWorkbenchInspector();
      });
      document.getElementById("wbi-gi-cond")?.addEventListener("click", () => {
        wbState.giCondense = !wbState.giCondense;
        syncWorkbenchVisuals();
        patchWorkbenchInspector();
      });
      document.getElementById("wbi-gi-reset")?.addEventListener("click", () => {
        wbState.giDomain = "Faded Theater (Whimsy)";
        wbState.giCondense = true;
        syncWorkbenchVisuals();
        patchWorkbenchInspector();
      });
    } else if (node === "hsr") {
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
            <button type="button" class="wbi-reset" id="wbi-hsr-reset" hidden>Reset</button>
          </div>
          <div class="wbi-fields" style="margin-top: 14px">
            <div class="wbi-field">
              <label for="wbi-hsr-sel">
                <span>Farming instance</span>
                <span class="wbi-custom-dot" id="wbi-hsr-custom" hidden>Custom</span>
              </label>
              <select id="wbi-hsr-sel" class="wbi-select">
                <option value="Path of Dreamdive">Cavern · Path of Dreamdive</option>
                <option value="Path of Elixir Seekers">Cavern · Path of Elixir Seekers</option>
                <option value="Calyx (Crimson)">Trace Calyx (Crimson)</option>
                <option value="Echo of War">Weekly · Echo of War</option>
              </select>
            </div>
            <div class="wbi-toggle-row">
              <div>
                <strong>Weekly Divergent Universe</strong>
                <span id="wbi-hsr-du-sub">Inherited OFF from Config</span>
              </div>
              <button type="button" class="halcyon-switch" role="switch" aria-checked="false" id="wbi-hsr-du" aria-label="Toggle Divergent Universe"></button>
            </div>
          </div>
        </div>
        <div class="wbi-foot">Per-routine overrides let you enable weekly clears on Sundays without changing your weekday config.</div>
      </div>`;
      document.getElementById("wbi-hsr-sel")?.addEventListener("change", (e) => {
        wbState.hsrStage = e.target.value;
        syncWorkbenchVisuals();
        patchWorkbenchInspector();
      });
      document.getElementById("wbi-hsr-du")?.addEventListener("click", () => {
        wbState.hsrWeeklyDU = !wbState.hsrWeeklyDU;
        syncWorkbenchVisuals();
        patchWorkbenchInspector();
      });
      document.getElementById("wbi-hsr-reset")?.addEventListener("click", () => {
        wbState.hsrStage = "Path of Dreamdive";
        wbState.hsrWeeklyDU = false;
        syncWorkbenchVisuals();
        patchWorkbenchInspector();
      });
    } else {
      wbInspector.innerHTML = `<div class="wb-inspector-inner">
        <div>
          <div class="wbi-head">
            <div class="wbi-title-wrap">
              <div>
                <div class="wbi-title">End action</div>
                <div class="wbi-sub">What happens after the last game</div>
              </div>
            </div>
          </div>
          <div class="wbi-fields" style="margin-top: 14px">
            <div class="wbi-field">
              <label for="wbi-end-sel">After routine completes</label>
              <select id="wbi-end-sel" class="wbi-select">
                <option value="Put PC to sleep">Put PC to sleep (30s countdown)</option>
                <option value="Close all games">Close all games &amp; stay awake</option>
                <option value="Leave last open">Leave last game open</option>
                <option value="Shut down PC">Shut down PC cleanly</option>
              </select>
            </div>
            <div class="wbi-toggle-row">
              <div>
                <strong>Skip sleep if any step fails</strong>
                <span>Keeps PC awake so you can inspect logs</span>
              </div>
              <button type="button" class="halcyon-switch" role="switch" aria-checked="true" id="wbi-end-safe" aria-label="Toggle skip on error"></button>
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
        patchWorkbenchInspector();
      });
    }
    patchWorkbenchInspector();
  }

  document.querySelectorAll("[data-wb-node]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tapped = btn.getAttribute("data-wb-node") || "genshin";
      const isMobile = window.innerWidth <= 1120;
      if (isMobile && tapped === wbState.selectedNode) {
        wbState.mobileOpen = !wbState.mobileOpen;
        syncWorkbenchVisuals();
        placeWorkbenchInspector(null);
        return;
      }
      wbState.selectedNode = tapped;
      wbState.mobileOpen = true;
      syncWorkbenchVisuals();
      renderWorkbenchInspector(isMobile ? btn : null);
      // Only nudge gently if the inspector extends below the bottom edge of the viewport
      if (isMobile && wbShell) {
        const rect = wbShell.getBoundingClientRect();
        const overflowBottom = rect.bottom - (window.innerHeight - 16);
        if (overflowBottom > 0) {
          window.scrollBy({
            top: Math.min(overflowBottom, Math.max(0, btn.getBoundingClientRect().top - 84)),
            behavior: prefersReducedMotion ? "auto" : "smooth",
          });
        }
      }
    });
  });

  window.addEventListener("resize", () => {
    placeWorkbenchInspector(null);
    syncWorkbenchVisuals();
    const resinSeg = document.getElementById("wbi-resin-seg");
    if (resinSeg) positionSegThumb(resinSeg, true);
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
      wbState.mobileOpen = true;
      syncWorkbenchVisuals();
      renderWorkbenchInspector(null);
      triggerSignalPulseWave(wbState.resin >= 160);
    });
  });

  if (wbSlider) {
    wbSlider.addEventListener("input", () => {
      wbState.resin = Number(wbSlider.value);
      syncWorkbenchVisuals();
      if (wbState.selectedNode === "condition") patchWorkbenchInspector();
    });
  }
  syncWorkbenchVisuals();
  renderWorkbenchInspector(null);

  /* ========================================================================
     8A. UNIFIED GAME PROFILES & BUILD INSPECTOR + PRE-LAUNCH SETTINGS & PLAYTIME
     Mirrors Halcyon's actual DossierHeaderShell, HoyoMonthlyLedgerCard,
     EndgameCycleGrid, InGameSettingsTab, and GameDetailView components.
     ======================================================================== */
  const profilePanelEl = document.getElementById("profile-panel");
  const profileTabs = Array.from(document.querySelectorAll("[data-profile-game]"));
  let activeProfileGame = "hoyolab";
  let hoyoCycleMode = "current"; // "current" | "previous"
  let nikkeSquadMode = "pinned"; // "pinned" | "top5"

  function wireCopyUidButtons(root) {
    root?.querySelectorAll("[data-copy-uid]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const uid = btn.getAttribute("data-copy-uid") || "";
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(uid).catch(() => {});
        }
        showToast(`Copied UID ${uid}`);
      });
    });
  }

  function renderProfilePanel() {
    if (!profilePanelEl) return;

    if (activeProfileGame === "hoyolab") {
      const isCur = hoyoCycleMode === "current";
      const cycles = isCur
        ? [
            { k: "Spiral Abyss", v: "36 / 36★", sub: "Resets in 6d · 12 battles", accent: "var(--gold)", pct: 100 },
            { k: "MoC · PF · AS", v: "36★ · 12★ · 12★", sub: "Current · Full clear", accent: "var(--violet)", pct: 100 },
            { k: "Shiyu · Assault", v: "7/7 S · 9★", sub: "Current · 142k pts", accent: "var(--zzz-accent)", pct: 100 },
          ]
        : [
            { k: "Spiral Abyss", v: "36 / 36★", sub: "Ended Nov 16 · 12 battles", accent: "var(--gold)", pct: 100 },
            { k: "MoC · PF · AS", v: "36★ · 12★ · 12★", sub: "Previous · 4 cycles", accent: "var(--violet)", pct: 100 },
            { k: "Shiyu · Assault", v: "7/7 S · 9★", sub: "Previous · 138k pts", accent: "var(--zzz-accent)", pct: 100 },
          ];

      profilePanelEl.innerHTML = `<div class="profile-panel-inner" style="--prof-accent: var(--gold)">
        <div class="dossier-shell">
          <div class="dossier-wash" aria-hidden="true"></div>
          <div class="dossier-dither" aria-hidden="true"></div>
          <div class="dossier-backdrop" aria-hidden="true">
            <img src="./assets/banner-genshin.jpg" alt="" style="object-position: 50% 30%" />
          </div>
          <div class="dossier-top">
            <div class="dossier-id">
              <img src="./assets/icon-genshin.jpg" alt="" class="dossier-avatar is-circle" />
              <div style="min-width: 0">
                <div class="dossier-name-row">
                  <span class="dossier-name">Traveler</span>
                  <span class="dossier-badge tabular">AR 60</span>
                </div>
                <div class="dossier-meta-row">
                  <button type="button" class="dossier-uid-btn mono" data-copy-uid="800000001" title="Copy UID">UID 800000001</button>
                  <span>GI · HSR · ZZZ</span>
                </div>
              </div>
            </div>
            <button type="button" class="prof-pill-btn" id="prof-hoyo-cycle-btn" aria-pressed="${!isCur}">
              <span class="prof-pill-dot" aria-hidden="true"></span>
              <span>${isCur ? "Current cycle" : "Previous cycle"}</span>
            </button>
          </div>
          <div class="dossier-stats tabular">
            <div class="dossier-stat"><div class="dossier-stat-k">Active days</div><div class="dossier-stat-v">1,148</div></div>
            <div class="dossier-stat"><div class="dossier-stat-k">Achievements</div><div class="dossier-stat-v">1,312</div></div>
            <div class="dossier-stat"><div class="dossier-stat-k">Characters</div><div class="dossier-stat-v">76</div></div>
            <div class="dossier-stat"><div class="dossier-stat-k">Extra modes</div><div class="dossier-stat-v">TCG · DU · Hollow</div></div>
          </div>
        </div>

        <div class="ledger-split">
          <div class="ledger-left">
            <div class="ledger-head">
              <span>Monthly income</span>
              <span class="ledger-pulls tabular">~71 pulls</span>
            </div>
            <div class="ledger-big-row">
              <span class="ledger-big tabular">11,420</span>
              <span class="ledger-mom tabular">+14% vs last mo</span>
            </div>
            <div class="ledger-head">
              <span>Primogems</span>
              <span class="tabular">Mora · 11.2M</span>
            </div>
          </div>
          <div class="ledger-right">
            <div class="ledger-head">
              <span>Income breakdown</span>
              <span class="ledger-pulls">By source</span>
            </div>
            <div class="prof-ledger-bar" aria-label="Income source breakdown">
              <span style="width: 34%; background: var(--gold)"></span>
              <span style="width: 28%; background: var(--sage)"></span>
              <span style="width: 22%; background: var(--violet)"></span>
              <span style="width: 16%; background: var(--periwinkle)"></span>
            </div>
            <div class="prof-ledger-legend tabular">
              <span class="prof-legend-item"><i style="background: var(--gold)"></i>Events 34%</span>
              <span class="prof-legend-item"><i style="background: var(--sage)"></i>Dailies 28%</span>
              <span class="prof-legend-item"><i style="background: var(--violet)"></i>Endgame 22%</span>
              <span class="prof-legend-item"><i style="background: var(--periwinkle)"></i>World 16%</span>
            </div>
          </div>
        </div>

        <div class="eg-cards eg-cards--3">
          ${cycles
            .map(
              (c) => `
            <div class="eg-card" style="--eg-accent: ${c.accent}">
              <div class="eg-card-k">${c.k}</div>
              <div class="eg-card-v tabular">${c.v}</div>
              <div class="eg-card-bar"><i style="width: ${c.pct}%"></i></div>
              <div class="eg-card-sub">${c.sub}</div>
            </div>
          `
            )
            .join("")}
        </div>

        <div class="prof-list">
          <div class="prof-row is-drawer-accent" style="--row-accent: #d67d6b">
            <div class="prof-row-main">
              <div class="prof-row-title">
                <span>Arlecchino · Whimsy (4pc)</span>
                <span class="prof-pips" aria-label="Constellation C1">
                  <span class="prof-pip-row">
                    ${[1, 2, 3, 4, 5, 6]
                      .map((n) => `<i class="prof-pip ${n <= 1 ? "is-lit" : ""}" style="--pip-color: #d67d6b"></i>`)
                      .join("")}
                  </span>
                </span>
              </div>
              <div class="prof-row-sub tabular">CR 84.2% · CD 216.4% · Auto Crit Value across artifacts, relics &amp; discs</div>
            </div>
            <div class="prof-row-right tabular"><span class="prof-cv-pill">234.8 CV</span></div>
          </div>
        </div>
      </div>`;

      wireCopyUidButtons(profilePanelEl);
      document.getElementById("prof-hoyo-cycle-btn")?.addEventListener("click", () => {
        hoyoCycleMode = hoyoCycleMode === "current" ? "previous" : "current";
        renderProfilePanel();
        document.getElementById("prof-hoyo-cycle-btn")?.focus();
      });
      return;
    }

    if (activeProfileGame === "arknights") {
      profilePanelEl.innerHTML = `<div class="profile-panel-inner" style="--prof-accent: var(--ak-prts)">
        <div class="dossier-shell">
          <div class="dossier-wash" aria-hidden="true"></div>
          <div class="dossier-dither" aria-hidden="true"></div>
          <div class="dossier-backdrop" aria-hidden="true">
            <img src="./assets/banner-arknights.jpg" alt="" style="object-position: 50% 24%" />
          </div>
          <div class="dossier-top">
            <div class="dossier-id">
              <img src="./assets/icon-arknights.jpg" alt="" class="dossier-avatar" />
              <div style="min-width: 0">
                <div class="dossier-name-row">
                  <span class="dossier-name">Doctor</span>
                  <span class="dossier-badge tabular">Lv. 120</span>
                </div>
                <div class="dossier-meta-row">
                  <button type="button" class="dossier-uid-btn mono" data-copy-uid="10000001" title="Copy UID">UID 10000001</button>
                  <span>SKPort synced</span>
                </div>
              </div>
            </div>
          </div>
          <div class="dossier-stats tabular">
            <div class="dossier-stat"><div class="dossier-stat-k">Operators</div><div class="dossier-stat-v">248</div></div>
            <div class="dossier-stat"><div class="dossier-stat-k">Elite 2</div><div class="dossier-stat-v">94</div></div>
            <div class="dossier-stat"><div class="dossier-stat-k">Outfits</div><div class="dossier-stat-v">68</div></div>
            <div class="dossier-stat"><div class="dossier-stat-k">Depot</div><div class="dossier-stat-v">412 items</div></div>
          </div>
        </div>

        <div class="prof-recruit-grid" aria-label="4-slot Public Recruitment timers">
          <div class="prof-recruit-slot is-top-slot">
            <div class="prof-recruit-top">
              <span class="prof-recruit-slot-id">Slot 1</span>
              <span class="prof-recruit-time tabular">4h 12m</span>
            </div>
            <div class="prof-tag-chips">
              <span class="prof-tag-chip is-top">Top Operator</span>
              <span class="prof-tag-chip">Vanguard</span>
            </div>
          </div>
          <div class="prof-recruit-slot is-senior-slot">
            <div class="prof-recruit-top">
              <span class="prof-recruit-slot-id">Slot 2</span>
              <span class="prof-recruit-time tabular">8h 41m</span>
            </div>
            <div class="prof-tag-chips">
              <span class="prof-tag-chip is-senior">Senior Operator</span>
              <span class="prof-tag-chip">Crowd-Control</span>
            </div>
          </div>
          <div class="prof-recruit-slot">
            <div class="prof-recruit-top">
              <span class="prof-recruit-slot-id">Slot 3</span>
              <span class="prof-recruit-time tabular">1h 05m</span>
            </div>
            <div class="prof-tag-chips">
              <span class="prof-tag-chip is-rare">Fast-Redeploy</span>
              <span class="prof-tag-chip">Specialist</span>
            </div>
          </div>
          <div class="prof-recruit-slot">
            <div class="prof-recruit-top">
              <span class="prof-recruit-slot-id">Slot 4</span>
              <span class="prof-recruit-time is-ready">Ready to hire</span>
            </div>
            <div class="prof-tag-chips">
              <span class="prof-tag-chip is-rare">Robot</span>
              <span class="prof-tag-chip">Healing</span>
            </div>
          </div>
        </div>

        <div class="prof-list">
          <div class="prof-row">
            <div class="prof-row-main">
              <div class="prof-row-title"><span>RIIC Base · Drones &amp; Mastery Training</span></div>
              <div class="prof-row-sub">Training Room · Wiš'adel S3 → M3 (6h 14m) · Dorms rested</div>
            </div>
            <div class="prof-row-right tabular" style="color: var(--sage)">184 / 200</div>
          </div>
        </div>

        <div class="prof-foot">
          <span>Resolved <strong>module &amp; skin names</strong> across full roster</span>
          <span>Searchable Depot</span>
        </div>
      </div>`;
      wireCopyUidButtons(profilePanelEl);
      return;
    }

    if (activeProfileGame === "nikke") {
      const isPinned = nikkeSquadMode === "pinned";
      const totalCp = isPinned ? "584,920 CP" : "608,440 CP";
      const rows = isPinned
        ? [
            { name: "Cinderella", skin: "Glass Princess", manuf: "Pilgrim", color: "#b496d6", role: "4× Overload · Arena 118k", cp: "118,420 CP" },
            { name: "Rapi: Red Hood", skin: "Red Flavor", manuf: "Elysion", color: "#7e97b8", role: "4× Overload · Burst III", cp: "115,610 CP" },
            { name: "Crown", skin: "Naked King", manuf: "Pilgrim", color: "#b496d6", role: "4× Overload · Burst II", cp: "112,950 CP" },
          ]
        : [
            { name: "Red Hood", skin: "Nonsense Red", manuf: "Pilgrim", color: "#b496d6", role: "Top 5 CP · 4× Overload", cp: "124,880 CP" },
            { name: "Scarlet: Black Shadow", skin: "Longing Flower", manuf: "Pilgrim", color: "#b496d6", role: "Top 5 CP · 4× Overload", cp: "121,340 CP" },
            { name: "Cinderella", skin: "Glass Princess", manuf: "Pilgrim", color: "#b496d6", role: "Top 5 CP · 4× Overload", cp: "118,420 CP" },
          ];

      profilePanelEl.innerHTML = `<div class="profile-panel-inner" style="--prof-accent: var(--nikke-accent)">
        <div class="dossier-shell">
          <div class="dossier-wash" aria-hidden="true"></div>
          <div class="dossier-dither" aria-hidden="true"></div>
          <div class="dossier-backdrop" aria-hidden="true">
            <img src="./assets/banner-nikke.jpg" alt="" style="object-position: 50% 24%" />
          </div>
          <div class="dossier-top">
            <div class="dossier-id">
              <img src="./assets/icon-nikke.jpg" alt="" class="dossier-avatar" />
              <div style="min-width: 0">
                <div class="dossier-name-row">
                  <span class="dossier-name">Commander</span>
                  <span class="dossier-badge tabular">Sync Lv. 342</span>
                </div>
                <div class="dossier-meta-row">
                  <button type="button" class="dossier-uid-btn mono" data-copy-uid="00000001" title="Copy UID">UID 00000001</button>
                  <span class="tabular">${totalCp}</span>
                </div>
              </div>
            </div>
            <button type="button" class="prof-pill-btn" id="prof-nikke-mode-btn" aria-pressed="${!isPinned}">
              <span class="prof-pill-dot" aria-hidden="true"></span>
              <span>${isPinned ? "Pinned squad" : "Top 5 CP"}</span>
            </button>
          </div>
          <div class="dossier-stats tabular">
            <div class="dossier-stat"><div class="dossier-stat-k">Gems</div><div class="dossier-stat-v" style="color: #cf889f">42.8K</div></div>
            <div class="dossier-stat"><div class="dossier-stat-k">Adv. Vouchers</div><div class="dossier-stat-v" style="color: var(--gold)">45</div></div>
            <div class="dossier-stat"><div class="dossier-stat-k">Gold Mileage</div><div class="dossier-stat-v" style="color: var(--gold)">185</div></div>
            <div class="dossier-stat"><div class="dossier-stat-k">Core Dust</div><div class="dossier-stat-v">64.2K</div></div>
            <div class="dossier-stat"><div class="dossier-stat-k">Credits</div><div class="dossier-stat-v">14.2M</div></div>
          </div>
        </div>

        <div class="prof-list">
          ${rows
            .map(
              (r) => `
            <div class="prof-row is-drawer-accent" style="--row-accent: ${r.color}">
              <div class="prof-row-main">
                <div class="prof-row-title">
                  <span>${r.name} · ${r.skin}</span>
                </div>
                <div class="prof-row-sub">${r.manuf} · ${r.role}</div>
              </div>
              <div class="prof-row-right tabular" style="color: var(--nikke-accent)">${r.cp}</div>
            </div>
          `
            )
            .join("")}
        </div>

        <div class="prof-foot">
          <span>Sim Room Overclock <strong>Ratio 25</strong> · Outpost <strong>Lv. 286</strong></span>
          <span>All 5 Manufacturer Recycling Rooms</span>
        </div>
      </div>`;

      wireCopyUidButtons(profilePanelEl);
      document.getElementById("prof-nikke-mode-btn")?.addEventListener("click", () => {
        nikkeSquadMode = nikkeSquadMode === "pinned" ? "top5" : "pinned";
        renderProfilePanel();
        document.getElementById("prof-nikke-mode-btn")?.focus();
      });
      return;
    }

    if (activeProfileGame === "endfield") {
      profilePanelEl.innerHTML = `<div class="profile-panel-inner" style="--prof-accent: var(--ef-ochre)">
        <div class="dossier-shell">
          <div class="dossier-wash" aria-hidden="true"></div>
          <div class="dossier-dither" aria-hidden="true"></div>
          <div class="dossier-backdrop" aria-hidden="true">
            <img src="./assets/banner-endfield.jpg" alt="" style="object-position: 50% 24%" />
          </div>
          <div class="dossier-top">
            <div class="dossier-id">
              <img src="./assets/icon-endfield.jpg" alt="" class="dossier-avatar" />
              <div style="min-width: 0">
                <div class="dossier-name-row">
                  <span class="dossier-name">Endministrator</span>
                  <span class="dossier-badge tabular">Auth Lv. 60</span>
                </div>
                <div class="dossier-meta-row">
                  <button type="button" class="dossier-uid-btn mono" data-copy-uid="10000001" title="Copy UID">UID 10000001</button>
                  <span>World Lv. 6 · SKPort</span>
                </div>
              </div>
            </div>
          </div>
          <div class="dossier-stats tabular">
            <div class="dossier-stat"><div class="dossier-stat-k">Operators</div><div class="dossier-stat-v">22</div></div>
            <div class="dossier-stat"><div class="dossier-stat-k">Valley IV</div><div class="dossier-stat-v" style="color: var(--sage)">94%</div></div>
            <div class="dossier-stat"><div class="dossier-stat-k">Wuling</div><div class="dossier-stat-v">81%</div></div>
            <div class="dossier-stat"><div class="dossier-stat-k">Check-in</div><div class="dossier-stat-v">28d claimed</div></div>
          </div>
        </div>

        <div class="prof-strip prof-strip--4">
          <div class="prof-cell">
            <div class="prof-cell-k">Field squad</div>
            <div class="prof-cell-v">Perlica</div>
            <div class="prof-cell-sub tabular">Lv. 80 · Caster</div>
          </div>
          <div class="prof-cell">
            <div class="prof-cell-k">Field squad</div>
            <div class="prof-cell-v">Chen Qianyu</div>
            <div class="prof-cell-sub tabular">Lv. 80 · Guard</div>
          </div>
          <div class="prof-cell">
            <div class="prof-cell-k">Field squad</div>
            <div class="prof-cell-v">Ember</div>
            <div class="prof-cell-sub tabular">Lv. 80 · Defender</div>
          </div>
          <div class="prof-cell">
            <div class="prof-cell-k">Field squad</div>
            <div class="prof-cell-v">Lifeng</div>
            <div class="prof-cell-sub tabular">Lv. 75 · Striker</div>
          </div>
        </div>

        <div class="prof-list">
          <div class="prof-row">
            <div class="prof-row-main">
              <div class="prof-row-title"><span>Dijiang · Control Nexus</span></div>
              <div class="prof-row-sub">Stationed crew: Perlica, Chen Qianyu, Ember</div>
            </div>
            <div class="prof-row-right tabular" style="color: var(--sage)">3 / 3 crew</div>
          </div>
          <div class="prof-row">
            <div class="prof-row-main">
              <div class="prof-row-title"><span>Dijiang · Manufacturing Cabin</span></div>
              <div class="prof-row-sub">Stationed crew: Wulfgard, Da Pan, Avywenna, Gilberta</div>
            </div>
            <div class="prof-row-right tabular" style="color: var(--sage)">4 / 4 crew</div>
          </div>
        </div>

        <div class="prof-foot tabular">
          <span><strong>Valley IV</strong> · 142/150 Chests · 28/30 Puzzles · 12/12 Blackboxes</span>
          <span>Per-zone breakdown</span>
        </div>
      </div>`;
      wireCopyUidButtons(profilePanelEl);
      return;
    }

    if (activeProfileGame === "wuwa") {
      profilePanelEl.innerHTML = `<div class="profile-panel-inner" style="--prof-accent: var(--wuwa-accent)">
        <div class="dossier-shell">
          <div class="dossier-wash" aria-hidden="true"></div>
          <div class="dossier-dither" aria-hidden="true"></div>
          <div class="dossier-backdrop" aria-hidden="true">
            <img src="./assets/banner-wuwa.jpg" alt="" style="object-position: 50% 24%" />
          </div>
          <div class="dossier-top">
            <div class="dossier-id">
              <img src="./assets/icon-wuwa.jpg" alt="" class="dossier-avatar" />
              <div style="min-width: 0">
                <div class="dossier-name-row">
                  <span class="dossier-name">Rover</span>
                  <span class="dossier-badge tabular">Union Lv. 80 · SOL3 8</span>
                </div>
                <div class="dossier-meta-row">
                  <button type="button" class="dossier-uid-btn mono" data-copy-uid="500000001" title="Copy UID">UID 500000001</button>
                  <span>Kuro Pass · Global PC</span>
                </div>
              </div>
            </div>
          </div>
          <div class="dossier-stats tabular">
            <div class="dossier-stat"><div class="dossier-stat-k">Waveplates</div><div class="dossier-stat-v" style="color: var(--wuwa-accent)">186 / 240</div></div>
            <div class="dossier-stat"><div class="dossier-stat-k">Crystal Solvent</div><div class="dossier-stat-v">+120 / 480</div></div>
            <div class="dossier-stat"><div class="dossier-stat-k">Daily Activity</div><div class="dossier-stat-v">100 / 100</div></div>
          </div>
        </div>

        <div class="eg-cards eg-cards--2">
          <div class="eg-card" style="--eg-accent: var(--wuwa-accent)">
            <div class="eg-card-k">Waveplates &amp; overflow</div>
            <div class="eg-card-v tabular">186 / 240</div>
            <div class="eg-card-bar"><i style="width: 78%"></i></div>
            <div class="eg-card-sub">+120 Crystal Solvent · Full in 5h 24m</div>
          </div>
          <div class="eg-card" style="--eg-accent: var(--gold)">
            <div class="eg-card-k">Local Convene pity</div>
            <div class="eg-card-v tabular">58 / 80 · Soft at 66</div>
            <div class="eg-card-bar"><i style="width: 73%"></i></div>
            <div class="eg-card-sub">Parsed from Client.log · Zero uploads</div>
          </div>
        </div>

        <div class="prof-list">
          <div class="prof-row">
            <div class="prof-row-main">
              <div class="prof-row-title"><span>Pioneer Podcast &amp; Weekly Bosses</span></div>
              <div class="prof-row-sub">BP Lv. 58 · Weekly Challenges 3 / 3 cleared</div>
            </div>
            <div class="prof-row-right tabular"><span class="prof-row-val" style="color: var(--sage)">Done</span></div>
          </div>
          <div class="prof-row">
            <div class="prof-row-main">
              <div class="prof-row-title"><span>Exploration, Motorbike &amp; Melody Box</span></div>
              <div class="prof-row-sub">Live Kuro Global PC SDK telemetry &amp; Discord RPC</div>
            </div>
            <div class="prof-row-right tabular"><span class="prof-row-val">Synced</span></div>
          </div>
        </div>
      </div>`;
      wireCopyUidButtons(profilePanelEl);
      return;
    }

    if (activeProfileGame === "fgo") {
      const supports = [
        { name: "Altria Caster", cls: "Caster", card: "Arts", color: "#6fa6d6", build: "Skills 10/10/10 · Append 10 · Chaldea Teatime", np: "NP2" },
        { name: "Morgan", cls: "Berserker", card: "Buster", color: "#d67d6b", build: "Skills 10/10/10 · Append 10 · Kaleidoscope", np: "NP3" },
        { name: "Skadi (Ruler)", cls: "Ruler", card: "Quick", color: "#74bfa9", build: "Skills 10/10/10 · Append 9 · Chaldea Lunchtime", np: "NP1" },
      ];

      profilePanelEl.innerHTML = `<div class="profile-panel-inner" style="--prof-accent: var(--fgo-accent)">
        <div class="dossier-shell">
          <div class="dossier-wash" aria-hidden="true"></div>
          <div class="dossier-dither" aria-hidden="true"></div>
          <div class="dossier-backdrop" aria-hidden="true">
            <img src="./assets/banner-fgo.jpg" alt="" style="object-position: 50% 42%" />
          </div>
          <div class="dossier-top">
            <div class="dossier-id">
              <img src="./assets/icon-fgo.jpg" alt="" class="dossier-avatar" />
              <div style="min-width: 0">
                <div class="dossier-name-row">
                  <span class="dossier-name">Chaldea Master</span>
                  <span class="dossier-badge tabular">Lv. 160 · Alpha</span>
                </div>
                <div class="dossier-meta-row">
                  <button type="button" class="dossier-uid-btn mono" data-copy-uid="412,889,301" title="Copy Friend Code">FC 412,889,301</button>
                  <span>Rayshift + Atlas Academy · NA</span>
                </div>
              </div>
            </div>
          </div>
          <div class="dossier-stats tabular">
            <div class="dossier-stat"><div class="dossier-stat-k">Support Decks</div><div class="dossier-stat-v">3</div></div>
            <div class="dossier-stat"><div class="dossier-stat-k">Servant Index</div><div class="dossier-stat-v">410+</div></div>
            <div class="dossier-stat"><div class="dossier-stat-k">Regions</div><div class="dossier-stat-v">NA / JP / CN</div></div>
          </div>
        </div>

        <div class="prof-list">
          ${supports
            .map(
              (s) => `
            <div class="prof-row is-drawer-accent" style="--row-accent: ${s.color}">
              <div class="prof-row-main">
                <div class="prof-row-title">
                  <span>${s.name} · ${s.cls}</span>
                </div>
                <div class="prof-row-sub">${s.build}</div>
              </div>
              <div class="prof-row-right tabular">
                <span class="prof-row-val" style="color: ${s.color}">${s.card} · ${s.np}</span>
              </div>
            </div>
          `
            )
            .join("")}
        </div>

        <div class="eg-cards eg-cards--2">
          <div class="eg-card" style="--eg-accent: var(--fgo-accent)">
            <div class="eg-card-k">MaaFgo Battle Skill Maker</div>
            <div class="eg-card-v">3-Turn Wave Planner</div>
            <div class="eg-card-bar"><i style="width: 100%"></i></div>
            <div class="eg-card-sub">Visual skills, NP chains &amp; Mystic Code</div>
          </div>
          <div class="eg-card" style="--eg-accent: var(--gold)">
            <div class="eg-card-k">Events &amp; Master Missions</div>
            <div class="eg-card-v tabular">7 / 7 Weekly</div>
            <div class="eg-card-bar"><i style="width: 100%"></i></div>
            <div class="eg-card-sub">Live event &amp; weekly reset countdowns</div>
          </div>
        </div>
      </div>`;
      wireCopyUidButtons(profilePanelEl);
      return;
    }

    // Morimens (mirrors KeeperHeaderCard + EnlightenmentPips diamond pips + D-Zone / Phantasmal Dive)
    const awakeners = [
      { name: "Tawil", realm: "Chaos", color: "#d6b46a", build: "Wheel of Destiny · Lv. 80", pips: 3, badge: "E3" },
      { name: "Thais", realm: "Caro", color: "#cf7d84", build: "Covenant +12 · Lv. 80", pips: 2, badge: "E2" },
      { name: "Tulu", realm: "Aequor", color: "#75a3cf", build: "Abyssal Pact · Lv. 80", pips: 2, badge: "E2" },
    ];

    profilePanelEl.innerHTML = `<div class="profile-panel-inner" style="--prof-accent: var(--teal)">
      <div class="dossier-shell">
        <div class="dossier-wash" aria-hidden="true"></div>
        <div class="dossier-dither" aria-hidden="true"></div>
        <div class="dossier-backdrop" aria-hidden="true">
          <img src="./assets/banner-morimens.jpg" alt="" style="object-position: 62% 24%" />
        </div>
        <div class="dossier-top">
          <div class="dossier-id">
            <img src="./assets/icon-morimens.jpg" alt="" class="dossier-avatar" />
            <div style="min-width: 0">
              <div class="dossier-name-row">
                <span class="dossier-name">Keeper</span>
                <span class="dossier-badge tabular">Lv. 65</span>
              </div>
              <div class="dossier-meta-row">
                <button type="button" class="dossier-uid-btn mono" data-copy-uid="100000001" title="Copy UID">UID 100000001</button>
                <span>Eremora lookup · No login</span>
              </div>
            </div>
          </div>
        </div>
        <div class="dossier-stats tabular">
          <div class="dossier-stat"><div class="dossier-stat-k">Collection</div><div class="dossier-stat-v">48</div></div>
          <div class="dossier-stat"><div class="dossier-stat-k">Likes</div><div class="dossier-stat-v">312</div></div>
          <div class="dossier-stat"><div class="dossier-stat-k">Assists</div><div class="dossier-stat-v">84</div></div>
        </div>
      </div>

      <div class="prof-list">
        ${awakeners
          .map(
            (a) => `
          <div class="prof-row is-drawer-accent" style="--row-accent: ${a.color}">
            <div class="prof-row-main">
              <div class="prof-row-title">
                <span>${a.name} · ${a.realm}</span>
              </div>
              <div class="prof-row-sub">${a.build}</div>
            </div>
            <div class="prof-row-right">
              <span class="prof-pips" aria-label="Enlightenment ${a.badge}">
                <span class="prof-pip-row">
                  ${[1, 2, 3, 4]
                    .map((n) => `<i class="prof-pip ${n <= a.pips ? "is-lit" : ""}" style="--pip-color: ${a.color}"></i>`)
                    .join("")}
                </span>
                <span class="prof-pip-lbl tabular" style="--pip-color: ${a.color}">${a.badge}</span>
              </span>
            </div>
          </div>
        `
          )
          .join("")}
      </div>

      <div class="eg-cards eg-cards--2">
        <div class="eg-card" style="--eg-accent: var(--gold)">
          <div class="eg-card-k">D-Zone</div>
          <div class="eg-card-v tabular">Wave 5 · Alert IV</div>
          <div class="eg-card-bar"><i style="width: 100%"></i></div>
          <div class="eg-card-sub">Current cycle cleared</div>
        </div>
        <div class="eg-card" style="--eg-accent: #75a3cf">
          <div class="eg-card-k">Phantasmal Dive</div>
          <div class="eg-card-v tabular">42,800 pts</div>
          <div class="eg-card-bar"><i style="width: 88%"></i></div>
          <div class="eg-card-sub">Full cycle history archived</div>
        </div>
      </div>
    </div>`;
    wireCopyUidButtons(profilePanelEl);
  }

  profileTabs.forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = btn.getAttribute("data-profile-game") || "hoyolab";
      if (next === activeProfileGame) return;
      activeProfileGame = next;
      const seg = btn.closest(".seg-control");
      seg?.querySelectorAll("button").forEach((b) => {
        const on = b === btn;
        b.classList.toggle("is-on", on);
        b.setAttribute("aria-selected", String(on));
      });
      positionSegThumb(seg, false);
      renderProfilePanel();
    });
  });
  renderProfilePanel();

  /* Pre-Launch Game Settings (Mirrors InGameSettingsTab per-game capabilities) */
  const GS_CONFIGS = {
    hsr: {
      name: "Honkai: Star Rail",
      icon: "./assets/icon-hsr.jpg",
      accent: "#a696d6",
      regPath: "HKCU\\Software\\Cognosphere\\Star Rail",
      scope: "12 graphics + DLSS",
      fps: ["30", "60", "120"],
      defaultFps: "120",
      argFlag: "-popupwindow",
      foot: "4 audio sliders · JP / EN language · Collapse CustomArgs",
      extraSelect: {
        label: "NVIDIA DLSS",
        options: ["Off", "Performance", "Balanced", "Quality"],
        value: "Quality",
      },
      extraSelect2: {
        label: "Render scale",
        options: ["0.8", "1.0", "1.2", "1.4", "1.6", "2.0"],
        value: "1.2",
      },
      checks: [
        { id: "vsync", label: "VSync", on: false },
        { id: "halfRes", label: "Half-res transparent", on: false },
        { id: "priority", label: "Boost priority", on: true },
      ],
    },
    genshin: {
      name: "Genshin Impact",
      icon: "./assets/icon-genshin.jpg",
      accent: "#d6b46a",
      regPath: "HKCU\\Software\\miHoYo\\Genshin Impact",
      scope: "18 graphics + HDR",
      fps: ["30", "45", "60"],
      defaultFps: "60",
      argFlag: "-popupwindow",
      foot: "4 audio sliders + Surround · 15 text / 4 voice languages",
      extraSelect: {
        label: "Global illumination",
        options: ["Off", "Medium", "High", "Extreme"],
        value: "Extreme",
      },
      slider: { label: "Gamma", min: 1.4, max: 3.0, step: 0.05, value: 2.2, unit: "" },
      checks: [
        { id: "hdr", label: "Enable HDR", on: true },
        { id: "fog", label: "Volumetric fog", on: true },
        { id: "bloom", label: "Bloom", on: true },
      ],
    },
    zzz: {
      name: "Zenless Zone Zero",
      icon: "./assets/icon-zzz.jpg",
      accent: "#e08e52",
      regPath: "HKCU\\Software\\miHoYo\\ZenlessZoneZero",
      scope: "11 graphics + Unlimited FPS",
      fps: ["30", "60", "Unlimited"],
      defaultFps: "Unlimited",
      argFlag: "-popupwindow",
      foot: "4 audio sliders · JP / EN language · Collapse CustomArgs",
      extraSelect: {
        label: "Render scale",
        options: ["0.8", "1.0", "1.2", "1.4", "1.6"],
        value: "1.2",
      },
      extraSelect2: {
        label: "Anti-aliasing",
        options: ["Off", "TAA", "FXAA / SMAA"],
        value: "TAA",
      },
      checks: [
        { id: "vsync", label: "VSync", on: false },
        { id: "priority", label: "Boost priority", on: true },
      ],
    },
    endfield: {
      name: "Arknights: Endfield",
      icon: "./assets/icon-endfield.jpg",
      accent: "#cfc96c",
      regPath: "HKCU\\Software\\Gryphline\\Endfield",
      scope: "Ultra + Frame Gen",
      fps: ["30", "60", "120"],
      defaultFps: "120",
      argFlag: "-window-mode borderless",
      foot: "4 audio sliders + Spatial audio · Voice & text language",
      extraSelect: {
        label: "Frame generation",
        options: ["Off", "Low / 2×", "Balanced", "On (Default)"],
        value: "Balanced",
      },
      extraSelect2: {
        label: "Overall quality",
        options: ["Medium", "High", "Very High", "Ultra"],
        value: "Ultra",
      },
      checks: [
        { id: "ca", label: "Chromatic aberration", on: false },
        { id: "triggers", label: "Adaptive triggers", on: true },
      ],
    },
    arknights: {
      name: "Arknights (PC Client)",
      icon: "./assets/icon-arknights.jpg",
      accent: "#62a8dc",
      regPath: "HKCU\\Software\\Hypergryph\\Arknights",
      scope: "Performance + Display",
      fps: ["30", "60", "120"],
      defaultFps: "120",
      argFlag: "-popupwindow",
      foot: "BGM / SFX / Voice sliders · Audio language · Unity CLI flags",
      extraSelect: {
        label: "Performance mode",
        options: ["Low", "Medium", "High"],
        value: "High",
      },
      checks: [
        { id: "aa", label: "Anti-aliasing", on: true },
        { id: "bloom", label: "Bloom effects", on: true },
        { id: "pauseVid", label: "Pause video when minimized", on: true },
      ],
    },
    morimens: {
      name: "Morimens",
      icon: "./assets/icon-morimens.jpg",
      accent: "#8fb5b0",
      regPath: "z1_use.cfg & HKCU\\Software\\BIAV\\Morimens",
      scope: "z1_use.cfg + 15 languages",
      fps: null,
      defaultFps: null,
      argFlag: "-screen-fullscreen 0",
      foot: "4 audio sliders · Mute when minimized · z1_use.cfg synced",
      extraSelect: {
        label: "Graphics preset (z1_use.cfg)",
        options: ["Low", "Medium", "High", "Very High", "Custom"],
        value: "Very High",
      },
      extraSelect2: {
        label: "Display language",
        options: ["English", "日本語 (Japanese)", "简体中文", "한국어"],
        value: "English",
      },
      note: "Synced directly with Morimens's z1_use.cfg alongside Unity display PlayerPrefs, priority boost, and custom CLI flags.",
    },
    nikke: {
      name: "NIKKE",
      icon: "./assets/icon-nikke.jpg",
      accent: "#e07589",
      regPath: "Unity CLI flags & Halcyon launcher profile",
      scope: "Display & CLI flags",
      fps: ["30", "60", "120"],
      defaultFps: "120",
      argFlag: "-popupwindow",
      foot: "Applied automatically when launching via Halcyon's Play button",
      checks: [
        { id: "vsync", label: "VSync", on: false },
        { id: "priority", label: "Boost game priority", on: true },
      ],
      note: "NIKKE keeps in-game graphics and audio inside its own client config. Halcyon manages resolution, display mode, Unity CLI start-up flags, and process priority boost.",
    },
    wuwa: {
      name: "Wuthering Waves",
      icon: "./assets/icon-wuwa.jpg",
      accent: "#6db8ae",
      regPath: "Unreal Engine CLI flags & Halcyon launcher profile",
      scope: "Unreal CLI + Priority",
      fps: null,
      defaultFps: null,
      argFlag: "-dx11 -windowed",
      customArgsBuilder: (mode, res) => {
        const [w, h] = res;
        const mFlag = mode === "Fullscreen" ? "-fullscreen" : "-windowed";
        return `-dx11 ${mFlag} -ResX=${w} -ResY=${h}`;
      },
      foot: "Applied automatically when launching Wuthering Waves via Halcyon",
      checks: [
        { id: "dx11", label: "Force DirectX 11 (-dx11)", on: true },
        { id: "priority", label: "Boost game priority", on: true },
      ],
      note: "Wuthering Waves stores in-game graphics and audio presets inside its Unreal Engine config. Custom launch flags (like -dx11, -dx12, or -windowed) and process priority boost apply on launch.",
    },
    fgo: {
      name: "Fate/Grand Order",
      icon: "./assets/icon-fgo.jpg",
      accent: "#86a0d4",
      regPath: "Emulator / shortcut launch profile (Android)",
      scope: "Emulator CLI + Priority",
      displayManaged: false,
      fps: null,
      defaultFps: null,
      argFlag: "-v 0 -p com.aniplex.fategrandorder.en",
      customArgsBuilder: () => "-v 0 -p com.aniplex.fategrandorder.en",
      foot: "Passed to your configured emulator or shortcut executable",
      checks: [
        { id: "customArgs", label: "Pass emulator CLI args", on: true },
        { id: "priority", label: "Boost emulator priority", on: false },
      ],
      note: "Fate/Grand Order runs on Android and emulators, so it has no Windows Registry graphics, audio, or language settings. Set your emulator executable in Games & Paths and optionally pass CLI flags or priority boost here.",
    },
  };

  const gsPaneEl = document.getElementById("pane-game-settings");
  const gsGameSel = document.getElementById("gs-game-select");
  const gsIconEl = document.getElementById("gs-game-icon");
  const gsRegPathEl = document.getElementById("gs-reg-path");
  const gsScopeBadgeEl = document.getElementById("gs-scope-badge");
  const gsDynamicGrid = document.getElementById("gs-dynamic-grid");
  const gsDirtyPill = document.getElementById("gs-dirty-pill");
  const gsApplyBtn = document.getElementById("gs-apply-btn");
  const gsArgsEl = document.getElementById("gs-args-preview");
  const gsFootNoteEl = document.getElementById("gs-foot-note");
  const gsExportBtn = document.getElementById("gs-export-btn");

  const gsState = {
    game: "hsr",
    mode: "Borderless",
    fps: "120",
    res: "2560x1440",
    extra1: "Quality",
    extra2: "1.2",
    sliderVal: 2.2,
    checks: {},
    dirty: false,
  };

  function setGsDirty(dirty) {
    gsState.dirty = dirty;
    if (gsDirtyPill) gsDirtyPill.hidden = !dirty;
    if (gsApplyBtn) {
      gsApplyBtn.disabled = !dirty;
      gsApplyBtn.classList.toggle("is-dirty", dirty);
    }
  }

  function updateGsFooterArgs() {
    const cfg = GS_CONFIGS[gsState.game] || GS_CONFIGS.hsr;
    const res = (gsState.res || "2560x1440").split("x");
    if (gsArgsEl) {
      if (typeof cfg.customArgsBuilder === "function") {
        gsArgsEl.textContent = cfg.customArgsBuilder(gsState.mode, res);
      } else {
        const modeFlag = gsState.mode === "Fullscreen" ? "-screen-fullscreen 1" : cfg.argFlag;
        gsArgsEl.textContent = `${modeFlag} -screen-width ${res[0]} -screen-height ${res[1]}`;
      }
    }
  }

  function renderGameSettingsGrid() {
    if (!gsDynamicGrid) return;
    const cfg = GS_CONFIGS[gsState.game] || GS_CONFIGS.hsr;

    const cells = [];
    if (cfg.displayManaged !== false) {
      // 1) Display mode (PC titles)
      cells.push(`
        <div class="gs-cell">
          <span class="gs-label">Display mode</span>
          <div class="seg-control seg-control--full" id="gs-mode-seg" role="tablist" aria-label="Display mode">
            <span class="seg-thumb" aria-hidden="true"></span>
            ${["Windowed", "Borderless", "Fullscreen"]
              .map((m) => `<button type="button" role="tab" aria-selected="${m === gsState.mode}" class="${m === gsState.mode ? "is-on" : ""}" data-gs-mode="${m}">${m}</button>`)
              .join("")}
          </div>
        </div>
      `);

      // 2) FPS cap (where supported) OR Resolution
      if (cfg.fps) {
        cells.push(`
          <div class="gs-cell">
            <span class="gs-label">FPS limit</span>
            <div class="seg-control seg-control--full" id="gs-fps-seg" role="tablist" aria-label="FPS limit">
              <span class="seg-thumb" aria-hidden="true"></span>
              ${cfg.fps
                .map((f) => `<button type="button" role="tab" aria-selected="${f === gsState.fps}" class="${f === gsState.fps ? "is-on" : ""}" data-gs-fps="${f}">${f}</button>`)
                .join("")}
            </div>
          </div>
        `);
      } else {
        cells.push(`
          <div class="gs-cell">
            <label class="gs-label" for="gs-res-select">Resolution</label>
            <select id="gs-res-select" class="wbi-select">
              ${["1920x1080", "2560x1440", "3440x1440", "3840x2160"]
                .map((r) => `<option value="${r}" ${r === gsState.res ? "selected" : ""}>${r.replace("x", " × ")}</option>`)
                .join("")}
            </select>
          </div>
        `);
      }

      // 3) Per-game primary engine control
      if (cfg.extraSelect) {
        cells.push(`
          <div class="gs-cell">
            <label class="gs-label" for="gs-extra1-select">${cfg.extraSelect.label}</label>
            <select id="gs-extra1-select" class="wbi-select">
              ${cfg.extraSelect.options
                .map((opt) => `<option value="${opt}" ${opt === gsState.extra1 ? "selected" : ""}>${opt}</option>`)
                .join("")}
            </select>
          </div>
        `);
      } else if (cfg.fps) {
        cells.push(`
          <div class="gs-cell">
            <label class="gs-label" for="gs-res-select">Resolution</label>
            <select id="gs-res-select" class="wbi-select">
              ${["1920x1080", "2560x1440", "3440x1440", "3840x2160"]
                .map((r) => `<option value="${r}" ${r === gsState.res ? "selected" : ""}>${r.replace("x", " × ")}</option>`)
                .join("")}
            </select>
          </div>
        `);
      }
    }

    // 4) Per-game secondary engine control (slider, 2nd select, or resolution)
    if (cfg.slider) {
      const pct = Math.round(((gsState.sliderVal - cfg.slider.min) / (cfg.slider.max - cfg.slider.min)) * 100);
      cells.push(`
        <div class="gs-cell">
          <div class="gs-slider-head">
            <label class="gs-label" for="gs-gamma-slider">${cfg.slider.label}</label>
            <span class="gs-val-chip tabular" id="gs-gamma-val">${gsState.sliderVal.toFixed(2)}</span>
          </div>
          <div class="cozy-slider">
            <div class="cozy-slider-track"><i id="gs-gamma-fill" style="width: ${pct}%"></i></div>
            <input type="range" id="gs-gamma-slider" min="${cfg.slider.min}" max="${cfg.slider.max}" step="${cfg.slider.step}" value="${gsState.sliderVal}" />
          </div>
        </div>
      `);
    } else if (cfg.extraSelect2) {
      cells.push(`
        <div class="gs-cell">
          <label class="gs-label" for="gs-extra2-select">${cfg.extraSelect2.label}</label>
          <select id="gs-extra2-select" class="wbi-select">
            ${cfg.extraSelect2.options
              .map((opt) => `<option value="${opt}" ${opt === gsState.extra2 ? "selected" : ""}>${opt}</option>`)
              .join("")}
          </select>
        </div>
      `);
    } else if (cfg.fps && cfg.extraSelect) {
      cells.push(`
        <div class="gs-cell">
          <label class="gs-label" for="gs-res-select">Resolution</label>
          <select id="gs-res-select" class="wbi-select">
            ${["1920x1080", "2560x1440", "3440x1440", "3840x2160"]
              .map((r) => `<option value="${r}" ${r === gsState.res ? "selected" : ""}>${r.replace("x", " × ")}</option>`)
              .join("")}
          </select>
        </div>
      `);
    }

    // 5) Checkboxes row (full width)
    if (cfg.checks && cfg.checks.length > 0) {
      cells.push(`
        <div class="gs-cell is-span-2">
          <div class="gs-check-group">
            ${cfg.checks
              .map((c) => {
                const on = Boolean(gsState.checks[c.id]);
                return `
                  <button type="button" class="gs-check-btn" data-gs-check="${c.id}" aria-pressed="${on}">
                    <span class="gs-check-box" aria-hidden="true">${on ? "✓" : ""}</span>
                    <span>${c.label}</span>
                  </button>
                `;
              })
              .join("")}
          </div>
        </div>
      `);
    }

    // 6) Client config transparency note (Morimens / NIKKE)
    if (cfg.note) {
      cells.push(`
        <div class="gs-cell is-span-2">
          <div class="gs-note-box">${cfg.note}</div>
        </div>
      `);
    }

    gsDynamicGrid.innerHTML = cells.join("");

    // Wire dynamic controls
    const modeSeg = document.getElementById("gs-mode-seg");
    const fpsSeg = document.getElementById("gs-fps-seg");
    if (modeSeg) {
      const mTabs = Array.from(modeSeg.querySelectorAll("[data-gs-mode]"));
      mTabs.forEach((btn, idx) => {
        btn.addEventListener("click", () => {
          const val = btn.getAttribute("data-gs-mode") || "Borderless";
          if (val === gsState.mode) return;
          gsState.mode = val;
          mTabs.forEach((b) => {
            const on = b === btn;
            b.classList.toggle("is-on", on);
            b.setAttribute("aria-selected", String(on));
          });
          positionSegThumb(modeSeg, false);
          setGsDirty(true);
          updateGsFooterArgs();
        });
        btn.addEventListener("keydown", (e) => {
          if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
          e.preventDefault();
          const n = (idx + (e.key === "ArrowRight" ? 1 : -1) + mTabs.length) % mTabs.length;
          mTabs[n].focus();
          mTabs[n].click();
        });
      });
      positionSegThumb(modeSeg, true);
    }

    if (fpsSeg) {
      const fTabs = Array.from(fpsSeg.querySelectorAll("[data-gs-fps]"));
      fTabs.forEach((btn, idx) => {
        btn.addEventListener("click", () => {
          const val = btn.getAttribute("data-gs-fps") || cfg.defaultFps;
          if (val === gsState.fps) return;
          gsState.fps = val;
          fTabs.forEach((b) => {
            const on = b === btn;
            b.classList.toggle("is-on", on);
            b.setAttribute("aria-selected", String(on));
          });
          positionSegThumb(fpsSeg, false);
          setGsDirty(true);
        });
        btn.addEventListener("keydown", (e) => {
          if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
          e.preventDefault();
          const n = (idx + (e.key === "ArrowRight" ? 1 : -1) + fTabs.length) % fTabs.length;
          fTabs[n].focus();
          fTabs[n].click();
        });
      });
      positionSegThumb(fpsSeg, true);
    }

    document.getElementById("gs-res-select")?.addEventListener("change", (e) => {
      gsState.res = e.target.value;
      setGsDirty(true);
      updateGsFooterArgs();
    });
    document.getElementById("gs-extra1-select")?.addEventListener("change", (e) => {
      gsState.extra1 = e.target.value;
      setGsDirty(true);
    });
    document.getElementById("gs-extra2-select")?.addEventListener("change", (e) => {
      gsState.extra2 = e.target.value;
      setGsDirty(true);
    });
    const gammaEl = document.getElementById("gs-gamma-slider");
    gammaEl?.addEventListener("input", () => {
      const v = Number(gammaEl.value);
      gsState.sliderVal = v;
      const valChip = document.getElementById("gs-gamma-val");
      const fillEl = document.getElementById("gs-gamma-fill");
      if (valChip) valChip.textContent = v.toFixed(2);
      if (fillEl && cfg.slider) {
        const pct = Math.round(((v - cfg.slider.min) / (cfg.slider.max - cfg.slider.min)) * 100);
        fillEl.style.width = `${pct}%`;
      }
      setGsDirty(true);
    });

    gsDynamicGrid.querySelectorAll("[data-gs-check]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-gs-check");
        if (!id) return;
        gsState.checks[id] = !gsState.checks[id];
        btn.setAttribute("aria-pressed", String(gsState.checks[id]));
        const box = btn.querySelector(".gs-check-box");
        if (box) box.textContent = gsState.checks[id] ? "✓" : "";
        setGsDirty(true);
      });
    });
  }

  function loadGameSettingsProfile(key) {
    const cfg = GS_CONFIGS[key] || GS_CONFIGS.hsr;
    gsState.game = key;
    gsState.mode = "Borderless";
    gsState.fps = cfg.defaultFps;
    gsState.extra1 = cfg.extraSelect?.value || "";
    gsState.extra2 = cfg.extraSelect2?.value || "";
    gsState.sliderVal = cfg.slider?.value ?? 2.2;
    gsState.checks = {};
    (cfg.checks || []).forEach((c) => {
      gsState.checks[c.id] = c.on;
    });

    if (gsPaneEl) gsPaneEl.style.setProperty("--gs-accent", cfg.accent);
    if (gsIconEl) gsIconEl.src = cfg.icon;
    if (gsRegPathEl) gsRegPathEl.textContent = cfg.regPath;
    if (gsScopeBadgeEl) gsScopeBadgeEl.textContent = cfg.scope;
    if (gsFootNoteEl) gsFootNoteEl.textContent = cfg.foot;
    setGsDirty(false);
    renderGameSettingsGrid();
    updateGsFooterArgs();
  }

  gsGameSel?.addEventListener("change", () => loadGameSettingsProfile(gsGameSel.value));
  gsApplyBtn?.addEventListener("click", () => {
    const cfg = GS_CONFIGS[gsState.game] || GS_CONFIGS.hsr;
    setGsDirty(false);
    const fpsPart = gsState.fps ? ` · ${gsState.fps} FPS` : "";
    showToast(`Applied ${cfg.name} settings (${gsState.mode}${fpsPart}).`);
  });
  gsExportBtn?.addEventListener("click", () => {
    const cfg = GS_CONFIGS[gsState.game] || GS_CONFIGS.hsr;
    showToast(`Exported ${cfg.name} settings backup JSON.`);
  });
  loadGameSettingsProfile("hsr");

  const PLAYTIME_GAMES = [
    { id: "hsr", name: "Honkai: Star Rail", icon: "./assets/icon-hsr.jpg", banner: "./assets/banner-hsr.jpg", pos: "50% 40%", accent: "#a696d6", hours: "142.4h", today: "42m", week: "6h 15m", ratio: 0.72, last: "Today" },
    { id: "genshin", name: "Genshin Impact", icon: "./assets/icon-genshin.jpg", banner: "./assets/banner-genshin.jpg", pos: "50% 30%", accent: "#d6b46a", hours: "318.6h", today: "1h 10m", week: "5h 40m", ratio: 1.0, last: "Yesterday" },
    { id: "zzz", name: "Zenless Zone Zero", icon: "./assets/icon-zzz.jpg", banner: "./assets/banner-zzz.jpg", pos: "55% 22%", accent: "#e08e52", hours: "86.2h", today: "25m", week: "4h 05m", ratio: 0.44, last: "2d ago" },
    { id: "wuwa", name: "Wuthering Waves", icon: "./assets/icon-wuwa.jpg", banner: "./assets/banner-wuwa.jpg", pos: "50% 28%", accent: "#6db8ae", hours: "64.8h", today: "1h 05m", week: "4h 30m", ratio: 0.36, last: "Today" },
    { id: "morimens", name: "Morimens", icon: "./assets/icon-morimens.jpg", banner: "./assets/banner-morimens.jpg", pos: "62% 28%", accent: "#8fb5b0", hours: "29.5h", today: "55m", week: "2h 42m", ratio: 0.24, last: "Today" },
  ];
  const PLAYTIME_WEEK = [
    { day: "Mon", h: 42 },
    { day: "Tue", h: 68 },
    { day: "Wed", h: 35 },
    { day: "Thu", h: 80 },
    { day: "Fri", h: 56 },
    { day: "Sat", h: 95 },
    { day: "Sun", h: 72, today: true },
  ];
  let runningPlaytimeId = "hsr";
  let focusedPlaytimeId = "hsr";
  const ptHeroEl = document.getElementById("pt-hero");
  const ptListEl = document.getElementById("pt-list");
  const ptBarsEl = document.getElementById("pt-bars");

  function renderPlaytimePane() {
    const heroGame = PLAYTIME_GAMES.find((g) => g.id === focusedPlaytimeId) || PLAYTIME_GAMES[0];
    const heroRunning = runningPlaytimeId === heroGame.id;

    if (ptHeroEl) {
      ptHeroEl.style.setProperty("--pt-accent", heroGame.accent);
      ptHeroEl.innerHTML = `
        <div class="pt-hero-bg" aria-hidden="true">
          <img src="${heroGame.banner}" alt="" style="object-position: ${heroGame.pos}" />
        </div>
        <div class="pt-hero-top">
          <div class="pt-hero-id">
            <img src="${heroGame.icon}" alt="" class="pt-hero-icon" />
            <div>
              <div class="pt-hero-title">${heroGame.name}</div>
              <div class="pt-hero-sub" id="pt-live-sub">${heroRunning ? `Playing now · Live session timer active` : "Ready to launch · Local playtime tracker"}</div>
            </div>
          </div>
          <button type="button" class="pt-hero-btn ${heroRunning ? "is-playing" : ""}" id="pt-hero-play-btn">
            <span>${heroRunning ? "Playing" : "Play"}</span>
          </button>
        </div>
        <div class="pt-telemetry tabular">
          <span>Playtime <strong>${heroGame.hours}</strong></span>
          <span>Today <strong>${heroGame.today}</strong></span>
          <span>7d <strong>${heroGame.week}</strong></span>
          <span>Last played <strong>${heroRunning ? "Now" : heroGame.last}</strong></span>
        </div>
      `;
      document.getElementById("pt-hero-play-btn")?.addEventListener("click", () => {
        if (runningPlaytimeId === heroGame.id) {
          runningPlaytimeId = null;
          showToast(`Session logged locally for ${heroGame.name}.`);
        } else {
          runningPlaytimeId = heroGame.id;
          showToast(`Launched ${heroGame.name} with pre-launch settings & live timer.`);
        }
        renderPlaytimePane();
        document.getElementById("pt-hero-play-btn")?.focus();
      });
    }

    if (ptListEl) {
      ptListEl.innerHTML = PLAYTIME_GAMES.map((g) => {
        const isRun = g.id === runningPlaytimeId;
        return `
          <div class="pt-row ${isRun ? "is-running" : ""}">
            <img src="${g.icon}" alt="" class="pt-icon" />
            <div class="pt-mid">
              <div class="pt-row-top">
                <span class="pt-name">${g.name}</span>
                <span class="pt-hours tabular">${g.hours} · ${isRun ? "Now" : g.last}</span>
              </div>
              <div class="pt-bar"><i style="--pt-ratio: ${g.ratio}; background: ${g.accent}"></i></div>
            </div>
            <button type="button" class="pt-play-btn ${isRun ? "is-running" : ""}" data-pt-play="${g.id}" aria-pressed="${isRun}">
              ${isRun ? "Playing" : "Play"}
            </button>
          </div>
        `;
      }).join("");

      ptListEl.querySelectorAll("[data-pt-play]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.getAttribute("data-pt-play");
          const game = PLAYTIME_GAMES.find((x) => x.id === id);
          if (!game) return;
          focusedPlaytimeId = id;
          if (runningPlaytimeId === id) {
            runningPlaytimeId = null;
            showToast(`Session logged locally for ${game.name}.`);
          } else {
            runningPlaytimeId = id;
            showToast(`Launched ${game.name} with pre-launch settings & live timer.`);
          }
          renderPlaytimePane();
          ptListEl.querySelector(`[data-pt-play="${id}"]`)?.focus();
        });
      });
    }

    if (ptBarsEl && ptBarsEl.children.length === 0) {
      ptBarsEl.innerHTML = PLAYTIME_WEEK.map(
        (d) => `<span class="pt-day ${d.today ? "is-today" : ""}" title="${d.day}"><i class="pt-day-bar" style="height: ${Math.round((d.h / 100) * 24)}px"></i></span>`
      ).join("");
    }
  }
  renderPlaytimePane();

  const paneGameSettings = document.getElementById("pane-game-settings");
  const panePlaytime = document.getElementById("pane-playtime");
  const deskTabs = Array.from(document.querySelectorAll("[data-desk-tab]"));
  deskTabs.forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.getAttribute("data-desk-tab");
      const seg = btn.closest(".seg-control");
      seg?.querySelectorAll("button").forEach((b) => {
        const on = b === btn;
        b.classList.toggle("is-on", on);
        b.setAttribute("aria-selected", String(on));
      });
      positionSegThumb(seg, false);
      if (paneGameSettings) paneGameSettings.hidden = tab !== "settings";
      if (panePlaytime) panePlaytime.hidden = tab !== "playtime";
      if (tab === "settings") {
        positionSegThumb(document.getElementById("gs-mode-seg"), true);
        positionSegThumb(document.getElementById("gs-fps-seg"), true);
      }
    });
  });

  /* ========================================================================
     8. PITY +10 SANDBOX, TAP-TO-CLAIM CHECK-INS/CODES, MULTI-FRAME PHONE PEEK
     ======================================================================== */
  const PITY_DEFAULTS = {
    genshin: {
      banner: "Character Event Wish",
      sub: "Synced locally from your wish history",
      pity: 64,
      max: 90,
      softAt: 74,
      guaranteed: true,
      tierLabel: "5★",
      guarText: "50/50 Guaranteed",
      activeText: "50/50 Active",
      accent: "#d6b46a",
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
      guaranteed: false,
      tierLabel: "5★",
      guarText: "50/50 Guaranteed",
      activeText: "50/50 Active",
      accent: "#a696d6",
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
      guaranteed: true,
      tierLabel: "S-Rank",
      guarText: "Guaranteed S-Rank",
      activeText: "50/50 Active",
      accent: "#e08e52",
      endgame: [
        { name: "Shiyu Defense", score: "7 / 7 S", time: "Resets in 9d" },
        { name: "Deadly Assault", score: "9 / 9★", time: "Resets in 5d" },
        { name: "Hollow Zero", score: "8000 / 8000", time: "Weekly done" },
      ],
    },
    wuwa: {
      banner: "Featured Resonator Convene",
      sub: "Synced locally from your Client.log history",
      pity: 58,
      max: 80,
      softAt: 66,
      baseRate: 0.008,
      guaranteed: false,
      tierLabel: "5★",
      guarText: "50/50 Guaranteed",
      activeText: "50/50 Active",
      accent: "#6db8ae",
      endgame: [
        { name: "Waveplates", score: "186 / 240", time: "Full in 5h 24m" },
        { name: "Crystal Solvent", score: "+120 / 480", time: "Overflow active" },
        { name: "Weekly Bosses", score: "3 / 3", time: "Resets Monday" },
      ],
    },
  };

  const pityState = {};
  Object.keys(PITY_DEFAULTS).forEach((k) => {
    pityState[k] = {
      pity: PITY_DEFAULTS[k].pity,
      guaranteed: PITY_DEFAULTS[k].guaranteed,
      lastHit: null,
      touched: false,
    };
  });

  let activePityGame = "genshin";
  let displayedPity = PITY_DEFAULTS.genshin.pity;
  let pityCounterRaf = 0;
  let pityGoldTimer = null;
  const pityPanelEl = document.getElementById("pity-panel");
  const pityStageEl = pityPanelEl?.closest(".chapter-stage") || null;
  let pityRefs = null;

  function initPityPanel() {
    if (!pityPanelEl) return;
    pityPanelEl.innerHTML = `
      <div class="pity-top">
        <div>
          <div class="pity-banner-name"></div>
          <div class="pity-banner-sub"></div>
        </div>
        <span class="pity-status"></span>
      </div>
      <div>
        <div class="pity-counter-row">
          <span class="pity-big tabular"><span id="pity-num-val">64</span> <span class="pity-max">/ 90</span></span>
          <span class="pity-soft-note"></span>
        </div>
        <div class="pity-track" style="margin-top: 8px">
          <div class="pity-fill" id="pity-fill-bar"></div>
          <div class="pity-soft-mark" title="Soft pity starts at 74"></div>
        </div>
      </div>
      <div class="pity-sandbox-bar">
        <span class="pity-rate-note" id="pity-rate-note">Base rate 0.6%</span>
        <div class="pity-sandbox-actions">
          <button type="button" class="text-action" id="pity-reset-btn" hidden>Reset</button>
          <button type="button" class="btn-soft" id="pity-pull-btn">+10 pull</button>
        </div>
      </div>
      <div class="endgame-strip">
        ${[0, 1, 2]
          .map(
            (i) => `
          <div class="eg-cell" style="--idx: ${i}">
            <div class="eg-name"></div>
            <div class="eg-score tabular"></div>
            <div class="eg-time"></div>
          </div>
        `
          )
          .join("")}
      </div>
    `;

    pityRefs = {
      bannerName: pityPanelEl.querySelector(".pity-banner-name"),
      bannerSub: pityPanelEl.querySelector(".pity-banner-sub"),
      status: pityPanelEl.querySelector(".pity-status"),
      numVal: document.getElementById("pity-num-val"),
      maxVal: pityPanelEl.querySelector(".pity-max"),
      softNote: pityPanelEl.querySelector(".pity-soft-note"),
      track: pityPanelEl.querySelector(".pity-track"),
      fill: document.getElementById("pity-fill-bar"),
      softMark: pityPanelEl.querySelector(".pity-soft-mark"),
      rateNote: document.getElementById("pity-rate-note"),
      resetBtn: document.getElementById("pity-reset-btn"),
      pullBtn: document.getElementById("pity-pull-btn"),
      egCells: Array.from(pityPanelEl.querySelectorAll(".eg-cell")),
    };

    pityRefs.pullBtn?.addEventListener("click", handleTenPull);
    pityRefs.resetBtn?.addEventListener("click", () => {
      const def = PITY_DEFAULTS[activePityGame];
      pityState[activePityGame] = {
        pity: def.pity,
        guaranteed: def.guaranteed,
        lastHit: null,
        touched: false,
      };
      updatePityPanel(true, false);
    });
  }

  function animatePityNumber(from, to) {
    window.cancelAnimationFrame(pityCounterRaf);
    if (!pityRefs?.numVal) return;
    if (prefersReducedMotion || from === to) {
      pityRefs.numVal.textContent = String(to);
      displayedPity = to;
      return;
    }
    const start = performance.now();
    const dur = 260;
    function step(now) {
      const p = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      displayedPity = Math.round(from + (to - from) * eased);
      pityRefs.numVal.textContent = String(displayedPity);
      if (p < 1) pityCounterRaf = requestAnimationFrame(step);
      else displayedPity = to;
    }
    pityCounterRaf = requestAnimationFrame(step);
  }

  function handleTenPull() {
    const def = PITY_DEFAULTS[activePityGame];
    const st = pityState[activePityGame];
    st.touched = true;
    let hitAt = null;
    let cur = st.pity;

    const baseRate = def.baseRate || 0.006;
    for (let i = 1; i <= 10; i++) {
      cur += 1;
      const prob = cur >= def.max ? 1 : cur >= def.softAt ? 0.06 + (cur - def.softAt + 1) * 0.075 : baseRate;
      if (Math.random() < prob) {
        hitAt = cur;
        cur = 0;
        st.guaranteed = !st.guaranteed;
      }
    }

    st.pity = cur;
    st.lastHit = hitAt;
    updatePityPanel(true, false, Boolean(hitAt));
  }

  function updatePityPanel(animate = false, swapEndgame = false, wasGoldHit = false) {
    if (!pityRefs) return;
    const def = PITY_DEFAULTS[activePityGame];
    const st = pityState[activePityGame];
    const ratio = Math.max(0.015, st.pity / def.max);
    const softPct = Math.round((def.softAt / def.max) * 100);
    const inSoft = st.pity >= def.softAt;
    const fillColor = inSoft ? "var(--gold)" : def.accent;

    pityRefs.bannerName.textContent = def.banner;
    pityRefs.bannerSub.textContent = def.sub;
    pityRefs.status.textContent = st.guaranteed ? def.guarText : def.activeText;
    pityRefs.status.style.color = st.guaranteed ? "var(--gold)" : def.accent;
    pityRefs.maxVal.textContent = `/ ${def.max}`;

    const toSoft = Math.max(0, def.softAt - st.pity);
    pityRefs.softNote.textContent =
      toSoft > 0 ? `${toSoft} pull${toSoft === 1 ? "" : "s"} until soft pity (${def.softAt})` : `In soft pity (+${st.pity - def.softAt + 1})`;

    pityRefs.softMark.style.left = `${softPct}%`;
    pityRefs.softMark.classList.toggle("is-hot", inSoft);
    pityRefs.fill.classList.toggle("is-reset-roll", wasGoldHit);
    pityRefs.fill.style.background = fillColor;
    pityRefs.fill.style.setProperty("--pity-ratio", ratio.toFixed(4));

    if (st.lastHit) {
      pityRefs.rateNote.textContent = `${def.tierLabel} pulled at ${st.lastHit} · Pity reset`;
      pityRefs.rateNote.className = "pity-rate-note is-hit";
    } else if (inSoft) {
      pityRefs.rateNote.textContent = `Soft pity active · ${def.softAt}+ boosted rate`;
      pityRefs.rateNote.className = "pity-rate-note is-soft";
    } else {
      const pctStr = ((def.baseRate || 0.006) * 100).toFixed(1);
      pityRefs.rateNote.textContent = `Base rate ${pctStr}%`;
      pityRefs.rateNote.className = "pity-rate-note";
    }
    pityRefs.resetBtn.hidden = !st.touched;

    if (wasGoldHit) {
      window.clearTimeout(pityGoldTimer);
      pityRefs.track.classList.remove("is-gold-hit");
      if (pityStageEl) pityStageEl.classList.add("is-gold-rim");
      if (!prefersReducedMotion) {
        requestAnimationFrame(() => pityRefs.track.classList.add("is-gold-hit"));
      }
      pityGoldTimer = window.setTimeout(() => {
        pityRefs.track.classList.remove("is-gold-hit");
        if (pityStageEl) pityStageEl.classList.remove("is-gold-rim");
      }, 620);
    }

    if (animate) animatePityNumber(displayedPity, st.pity);
    else {
      displayedPity = st.pity;
      pityRefs.numVal.textContent = String(st.pity);
    }

    pityRefs.egCells.forEach((cell, i) => {
      const e = def.endgame[i];
      if (!e) return;
      cell.querySelector(".eg-name").textContent = e.name;
      cell.querySelector(".eg-score").textContent = e.score;
      cell.querySelector(".eg-time").textContent = e.time;
      if (swapEndgame && !prefersReducedMotion && typeof cell.animate === "function") {
        cell.animate(
          [{ opacity: 0.2, transform: "translateY(4px)" }, { opacity: 1, transform: "translateY(0)" }],
          { duration: 210, delay: i * 35, easing: "cubic-bezier(0.23, 1, 0.32, 1)", fill: "backwards" }
        );
      }
    });
  }

  initPityPanel();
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
      updatePityPanel(true, true, false);
    });
  });
  updatePityPanel(false, false, false);

  /* Tap-to-Claim Web Check-ins & 1-Click Redeem Codes (Zero-Teardown + SVG Check) */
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

  let checkinTimers = [];
  let codeTimers = [];
  let inputShakeAnim = null;

  function buildCheckinRow(c) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `rw-row ${c.claimed ? "is-claimed" : ""}`;
    btn.setAttribute("data-checkin-id", c.id);
    btn.setAttribute("aria-pressed", String(c.claimed));
    btn.innerHTML = `
      <div class="rw-left">
        <img src="${c.icon}" alt="" class="rw-icon" />
        <div>
          <div class="rw-name">${c.name}</div>
          <div class="rw-sub">${c.portal}</div>
        </div>
      </div>
      <span class="rw-status ${c.claimed ? "is-done" : ""}">${CHECK_SVG}<span class="rw-status-label">${c.claimed ? "Claimed" : "Ready"}</span></span>
    `;
    btn.addEventListener("click", () => {
      c.claimed = !c.claimed;
      syncCheckinRows();
    });
    return btn;
  }

  function initCheckinRows() {
    if (!checkinListEl) return;
    checkinListEl.innerHTML = "";
    CHECKINS.forEach((c) => checkinListEl.appendChild(buildCheckinRow(c)));
    syncCheckinRows();
  }

  function syncCheckinRows() {
    if (!checkinListEl) return;
    CHECKINS.forEach((c) => {
      const row = checkinListEl.querySelector(`[data-checkin-id="${c.id}"]`);
      if (!row) return;
      row.classList.toggle("is-claimed", c.claimed);
      row.setAttribute("aria-pressed", String(c.claimed));
      const st = row.querySelector(".rw-status");
      const lbl = row.querySelector(".rw-status-label");
      if (st) st.classList.toggle("is-done", c.claimed);
      if (lbl) lbl.textContent = c.claimed ? "Claimed" : "Ready";
    });

    const remaining = CHECKINS.filter((c) => !c.claimed).length;
    const allClaimed = remaining === 0;
    if (checkinBtn) {
      checkinBtn.classList.toggle("is-claimed", allClaimed);
      checkinBtn.textContent = allClaimed ? "Reset check-ins" : `Claim all (${remaining})`;
    }
    if (checkinStatus) {
      checkinStatus.textContent = allClaimed
        ? "All 4 daily web rewards collected"
        : "Tap any row or auto-claim daily via HoYoLAB & SKPort";
    }
  }

  function buildCodeRow(c) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `rw-row ${c.redeemed ? "is-claimed" : ""}`;
    btn.setAttribute("data-code-id", c.code);
    btn.setAttribute("aria-pressed", String(c.redeemed));
    btn.innerHTML = `
      <div class="rw-left">
        <img src="${c.icon}" alt="" class="rw-icon" />
        <div>
          <div class="rw-name mono">${c.code}</div>
          <div class="rw-sub">${c.game}</div>
        </div>
      </div>
      <span class="rw-status ${c.redeemed ? "is-done" : ""}">${CHECK_SVG}<span class="rw-status-label">${c.redeemed ? "Redeemed" : "Active"}</span></span>
    `;
    btn.addEventListener("click", () => {
      c.redeemed = !c.redeemed;
      syncCodeRows();
    });
    return btn;
  }

  function initCodeRows() {
    if (!codesListEl) return;
    codesListEl.innerHTML = "";
    CODES.forEach((c) => codesListEl.appendChild(buildCodeRow(c)));
    syncCodeRows();
  }

  function syncCodeRows() {
    if (!codesListEl) return;
    CODES.forEach((c) => {
      const row = codesListEl.querySelector(`[data-code-id="${c.code}"]`);
      if (!row) return;
      row.classList.toggle("is-claimed", c.redeemed);
      row.setAttribute("aria-pressed", String(c.redeemed));
      const st = row.querySelector(".rw-status");
      const lbl = row.querySelector(".rw-status-label");
      if (st) st.classList.toggle("is-done", c.redeemed);
      if (lbl) lbl.textContent = c.redeemed ? "Redeemed" : "Active";
    });

    const remaining = CODES.filter((c) => !c.redeemed).length;
    const allDone = remaining === 0;
    if (redeemAllBtn) {
      redeemAllBtn.classList.toggle("is-claimed", allDone);
      redeemAllBtn.textContent = allDone ? "Reset active codes" : `Redeem all (${remaining})`;
    }
  }

  if (checkinBtn) {
    checkinBtn.addEventListener("click", () => {
      checkinTimers.forEach((t) => window.clearTimeout(t));
      checkinTimers = [];
      const pending = CHECKINS.filter((c) => !c.claimed);
      if (pending.length === 0) {
        CHECKINS.forEach((c) => (c.claimed = false));
        syncCheckinRows();
        return;
      }
      pending.forEach((c, i) => {
        const t = window.setTimeout(() => {
          c.claimed = true;
          syncCheckinRows();
        }, prefersReducedMotion ? 0 : i * 90);
        checkinTimers.push(t);
      });
    });
  }

  if (redeemAllBtn) {
    redeemAllBtn.addEventListener("click", () => {
      codeTimers.forEach((t) => window.clearTimeout(t));
      codeTimers = [];
      const pending = CODES.filter((c) => !c.redeemed);
      if (pending.length === 0) {
        CODES.forEach((c) => (c.redeemed = false));
        syncCodeRows();
        return;
      }
      pending.forEach((c, i) => {
        const t = window.setTimeout(() => {
          c.redeemed = true;
          syncCodeRows();
        }, prefersReducedMotion ? 0 : i * 90);
        codeTimers.push(t);
      });
    });
  }

  if (codeInput) {
    codeInput.addEventListener("input", () => {
      codeInput.classList.remove("is-error");
    });
  }

  if (codeForm && codeInput) {
    codeForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const val = codeInput.value.trim().toUpperCase();
      if (!val) {
        codeInput.classList.add("is-error");
        if (!prefersReducedMotion && typeof codeInput.animate === "function") {
          if (inputShakeAnim) inputShakeAnim.cancel();
          inputShakeAnim = codeInput.animate(
            [
              { transform: "translateX(0)" },
              { transform: "translateX(-5px)" },
              { transform: "translateX(5px)" },
              { transform: "translateX(-3px)" },
              { transform: "translateX(0)" },
            ],
            { duration: 260, easing: "ease-out" }
          );
        }
        codeInput.focus();
        return;
      }
      codeInput.classList.remove("is-error");
      const existing = CODES.find((c) => c.code === val);
      if (existing) {
        existing.redeemed = true;
        syncCodeRows();
      } else {
        const item = {
          code: val,
          game: "Custom code · Sent to linked HoYoLAB accounts",
          icon: "./assets/icon-genshin.jpg",
          redeemed: true,
        };
        CODES.unshift(item);
        const newRow = buildCodeRow(item);
        if (codesListEl) {
          codesListEl.prepend(newRow);
          if (CODES.length > 4) {
            CODES.pop();
            codesListEl.lastElementChild?.remove();
          }
          if (!prefersReducedMotion && typeof newRow.animate === "function") {
            newRow.animate(
              [{ opacity: 0, transform: "translateY(-6px)" }, { opacity: 1, transform: "translateY(0)" }],
              { duration: 220, easing: "cubic-bezier(0.23, 1, 0.32, 1)" }
            );
          }
        }
        syncCodeRows();
      }
      codeInput.value = "";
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

  initCheckinRows();
  initCodeRows();

  /* Discord vs Multi-Frame Phone Peek */
  const PEEK_FRAMES = [
    { src: "./assets/banner-hsr.jpg", label: "Star Rail · Cavern run (2/6)", note: "Zero port forwarding over private WireGuard" },
    { src: "./assets/banner-genshin.jpg", label: "Genshin · Faded Theater", note: "Frame captured over private tailnet" },
    { src: "./assets/banner-zzz.jpg", label: "ZZZ · Random Play & HIA", note: "Monitor synced over Tailscale Serve" },
  ];
  let peekIdx = 0;
  let peekFramesPreloaded = false;
  let peekClipAnim = null;
  let peekScanAnim = null;

  const paneDiscord = document.getElementById("pane-discord");
  const panePhone = document.getElementById("pane-phone");
  const peekSnapBtn = document.getElementById("peek-snap-btn");
  const peekViewport = document.getElementById("peek-viewport");
  const peekImgBack = document.getElementById("peek-img-back");
  const peekImgFront = document.getElementById("peek-img-front");
  const peekScanline = document.getElementById("peek-scanline");
  const peekStamp = document.getElementById("peek-stamp");
  const peekNote = document.getElementById("peek-note");
  const phoneStatus = document.getElementById("phone-status");

  function preloadPeekFrames() {
    if (peekFramesPreloaded) return;
    peekFramesPreloaded = true;
    PEEK_FRAMES.forEach((f) => {
      const img = new Image();
      img.src = f.src;
    });
  }

  const featuresSec = document.getElementById("features");
  if ("IntersectionObserver" in window && featuresSec) {
    const peekPreIO = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          preloadPeekFrames();
          peekPreIO.disconnect();
        }
      },
      { rootMargin: "240px 0px" }
    );
    peekPreIO.observe(featuresSec);
  }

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
      if (tab === "phone") preloadPeekFrames();
    });
  });

  function captureNextPeek() {
    if (!peekViewport || !peekImgBack || !peekImgFront) return;
    const prev = PEEK_FRAMES[peekIdx];
    peekIdx = (peekIdx + 1) % PEEK_FRAMES.length;
    const next = PEEK_FRAMES[peekIdx];
    const now = new Date();

    peekImgBack.src = prev.src;
    peekImgFront.src = next.src;

    if (peekClipAnim) peekClipAnim.cancel();
    if (peekScanAnim) peekScanAnim.cancel();

    if (prefersReducedMotion) {
      if (typeof peekImgFront.animate === "function") {
        peekClipAnim = peekImgFront.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: "ease" });
      }
    } else {
      if (typeof peekImgFront.animate === "function") {
        peekClipAnim = peekImgFront.animate(
          [
            { clipPath: "inset(0 0 100% 0)", filter: "brightness(0.72)" },
            { clipPath: "inset(0 0 0 0)", filter: "brightness(0.84)" },
          ],
          { duration: 240, easing: "cubic-bezier(0.23, 1, 0.32, 1)", fill: "forwards" }
        );
      }
      if (peekScanline && typeof peekScanline.animate === "function") {
        peekScanAnim = peekScanline.animate(
          [
            { transform: "translateY(0)", opacity: 0.9 },
            { transform: "translateY(154px)", opacity: 0 },
          ],
          { duration: 240, easing: "cubic-bezier(0.23, 1, 0.32, 1)" }
        );
      }
    }

    if (peekStamp) peekStamp.textContent = `${next.label} · ${now.toTimeString().slice(0, 8)}`;
    if (peekNote) peekNote.textContent = next.note;
    if (phoneStatus) phoneStatus.textContent = `Tailscale Serve · ${peekIdx + 1}/${PEEK_FRAMES.length}`;
  }

  if (peekSnapBtn) peekSnapBtn.addEventListener("click", captureNextPeek);
  if (peekViewport) {
    peekViewport.addEventListener("click", captureNextPeek);
    peekViewport.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        captureNextPeek();
      }
    });
  }

  /* ========================================================================
     9. FAQ ACCORDION (WITH INERT FOCUS HYGIENE)
     ======================================================================== */
  const faqItems = Array.from(document.querySelectorAll(".faq-item"));
  faqItems.forEach((item) => {
    const btn = item.querySelector(".faq-btn");
    const panel = item.querySelector(".faq-panel");
    if (panel) panel.inert = item.getAttribute("data-open") !== "true";
    if (!btn) return;
    btn.addEventListener("click", () => {
      const nextOpen = item.getAttribute("data-open") !== "true";
      faqItems.forEach((other) => {
        other.setAttribute("data-open", "false");
        const ob = other.querySelector(".faq-btn");
        const op = other.querySelector(".faq-panel");
        if (ob) ob.setAttribute("aria-expanded", "false");
        if (op) op.inert = true;
      });
      item.setAttribute("data-open", String(nextOpen));
      btn.setAttribute("aria-expanded", String(nextOpen));
      if (panel) panel.inert = !nextOpen;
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
    let cachedRect = null;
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
      cachedRect = horizonCanvas.getBoundingClientRect();
      width = Math.max(1, Math.floor(cachedRect.width));
      height = Math.max(1, Math.floor(cachedRect.height));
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
      if (!forceOnce && (!inView || document.hidden || prefersReducedMotion)) {
        rafId = 0;
        return;
      }
      if (!forceOnce && now - lastFrame < 36) {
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

    function maybeStartHorizon() {
      if (inView && !document.hidden && !prefersReducedMotion && !rafId) {
        rafId = requestAnimationFrame((ts) => drawHorizon(ts, false));
      }
    }

    if ("IntersectionObserver" in window) {
      new IntersectionObserver(
        (entries) => {
          inView = Boolean(entries[0]?.isIntersecting);
          if (inView) cachedRect = horizonCanvas.getBoundingClientRect();
          maybeStartHorizon();
        },
        { threshold: 0.02 }
      ).observe(horizonCanvas);
    } else {
      inView = true;
    }

    document.addEventListener("visibilitychange", maybeStartHorizon);
    reducedMotionListeners.push((reduced) => {
      if (reduced) drawHorizon(performance.now(), true);
      else maybeStartHorizon();
    });

    window.addEventListener(
      "pointermove",
      (e) => {
        if (!inView || prefersReducedMotion) return;
        const rect = cachedRect || horizonCanvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        mouse.nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
        mouse.ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
        mouse.active = true;
      },
      { passive: true }
    );

    let horizonResizeTimer = null;
    window.addEventListener("resize", () => {
      window.clearTimeout(horizonResizeTimer);
      horizonResizeTimer = window.setTimeout(resizeHorizon, 100);
    });
    resizeHorizon();
  }

  /* ========================================================================
     11. AUTO-FIT BAYER-DITHERED FOOTER WORDMARK ("halcyon")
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
