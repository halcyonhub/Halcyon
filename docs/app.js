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
  const RELEASE_MODE = "released"; // "unreleased" | "released"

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
      if (hInView && !document.hidden && !prefersReducedMotion) {
        if (!hRaf) {
          hRaf = requestAnimationFrame((ts) => drawHeroSky(ts, false));
        }
      } else if (hRaf) {
        cancelAnimationFrame(hRaf);
        hRaf = 0;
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
     5. ROLLING DIGIT REEL, RESET CLOCK & ZERO-TEARDOWN MORNING RUN SIMULATOR
     ======================================================================== */
  const DIGIT_STACK_HTML = "<span>0</span><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span><span>6</span><span>7</span><span>8</span><span>9</span>";
  const secondTickListeners = [];

  function createDigitReel(el, initialText = "", options = {}) {
    if (!el) return null;
    const { ariaLabelFn = null, regionDelays = null } = options;
    el.classList.add("digit-reel");

    let currentStr = "";
    let slots = [];

    function setAria(str) {
      el.setAttribute("aria-label", ariaLabelFn ? ariaLabelFn(str) : str);
    }

    function buildSlots(str, instant) {
      const frag = document.createDocumentFragment();
      slots = [];
      let digitIdx = 0;
      for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        if (ch >= "0" && ch <= "9") {
          const wrap = document.createElement("span");
          wrap.className = "odo-digit";
          wrap.setAttribute("aria-hidden", "true");
          const track = document.createElement("span");
          track.className = instant ? "odo-track is-instant" : "odo-track";
          if (regionDelays && regionDelays[digitIdx] != null) {
            track.setAttribute("data-region-delay", `${regionDelays[digitIdx]}ms`);
          }
          track.innerHTML = DIGIT_STACK_HTML;
          track.style.transform = `translate3d(0, -${Number(ch)}em, 0)`;
          wrap.appendChild(track);
          frag.appendChild(wrap);
          slots.push({ type: "digit", el: wrap, track, val: ch });
          digitIdx += 1;
        } else {
          const sep = document.createElement("span");
          sep.className = ch === ":" ? "odo-sep" : "odo-static";
          sep.setAttribute("aria-hidden", "true");
          sep.textContent = ch;
          frag.appendChild(sep);
          slots.push({ type: "sep", el: sep, track: null, val: ch });
        }
      }
      el.textContent = "";
      el.appendChild(frag);
      if (instant) {
        requestAnimationFrame(() => {
          slots.forEach((s) => {
            if (s.track) s.track.classList.remove("is-instant");
          });
        });
      }
      currentStr = str;
      setAria(str);
    }

    function update(nextText, opts = {}) {
      const str = String(nextText);
      const { instant = false, useRegionDelay = false } = opts;
      const sameShape =
        slots.length === str.length &&
        slots.every((s, idx) => {
          const isDigit = str[idx] >= "0" && str[idx] <= "9";
          return (s.type === "digit") === isDigit && (isDigit || s.val === str[idx]);
        });

      if (!sameShape) {
        if (instant || prefersReducedMotion || !currentStr) {
          buildSlots(str, true);
          return;
        }
        const prevDigits = currentStr.replace(/\D/g, "");
        const nextDigits = str.replace(/\D/g, "");
        const seeded = [];
        let dPos = 0;
        const offset = nextDigits.length - prevDigits.length;
        for (let i = 0; i < str.length; i++) {
          const ch = str[i];
          if (ch >= "0" && ch <= "9") {
            const prevIdx = dPos - offset;
            seeded.push(prevIdx >= 0 && prevIdx < prevDigits.length ? prevDigits[prevIdx] : "0");
            dPos += 1;
          } else {
            seeded.push(ch);
          }
        }
        buildSlots(seeded.join(""), true);
        void el.offsetHeight;
        slots.forEach((s, idx) => {
          if (s.type === "digit" && s.track) {
            s.track.classList.remove("is-instant");
            const ch = str[idx];
            s.val = ch;
            s.track.style.setProperty("--odo-d", "0ms");
            s.track.style.transform = `translate3d(0, -${Number(ch)}em, 0)`;
          }
        });
        currentStr = str;
        setAria(str);
        return;
      }

      for (let i = 0; i < slots.length; i++) {
        const s = slots[i];
        const ch = str[i];
        if (s.type === "digit" && s.val !== ch) {
          s.val = ch;
          if (instant || prefersReducedMotion) {
            s.track.classList.add("is-instant");
            s.track.style.setProperty("--odo-d", "0ms");
            s.track.style.transform = `translate3d(0, -${Number(ch)}em, 0)`;
            requestAnimationFrame(() => s.track.classList.remove("is-instant"));
          } else {
            s.track.classList.remove("is-instant");
            const d = useRegionDelay ? s.track.getAttribute("data-region-delay") || "0ms" : "0ms";
            s.track.style.setProperty("--odo-d", d);
            s.track.style.transform = `translate3d(0, -${Number(ch)}em, 0)`;
          }
        }
      }
      currentStr = str;
      setAria(str);
    }

    if (initialText !== "") buildSlots(String(initialText), true);
    return { update };
  }

  function formatDurationHms(totalSec) {
    const safe = Math.max(0, Math.floor(totalSec));
    const h = String(Math.floor(safe / 3600)).padStart(2, "0");
    const m = String(Math.floor((safe % 3600) / 60)).padStart(2, "0");
    const s = String(safe % 60).padStart(2, "0");
    return `${h}:${m}:${s}`;
  }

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
    return formatDurationHms(diff);
  }

  const clockReel = createDigitReel(clockEl, getResetCountdown(REGIONS[activeRegion].offset), {
    ariaLabelFn: (s) => `${s} until server reset`,
    regionDelays: [28, 28, 14, 14, 0, 0],
  });

  let heroWindowInView = true;
  const heroWindowEl = document.querySelector(".halcyon-window");
  if ("IntersectionObserver" in window && heroWindowEl) {
    new IntersectionObserver(
      (entries) => {
        heroWindowInView = Boolean(entries[0]?.isIntersecting);
        if (heroWindowInView && !document.hidden) {
          tickClock(false, true);
        }
      },
      { threshold: 0.02 }
    ).observe(heroWindowEl);
  }

  function tickClock(isRegionChange = false, instant = false) {
    const str = getResetCountdown(REGIONS[activeRegion].offset);
    if (clockReel) {
      clockReel.update(str, { useRegionDelay: isRegionChange, instant });
    }
    if (clockSubEl) clockSubEl.textContent = REGIONS[activeRegion].label;
  }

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
      tickClock(true, false);
    });
  });
  tickClock(false, true);
  window.setInterval(() => {
    if (document.hidden) return;
    if (heroWindowInView) tickClock(false, false);
    for (let i = 0; i < secondTickListeners.length; i++) {
      secondTickListeners[i]();
    }
  }, 1000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && heroWindowInView) {
      tickClock(false, true);
    }
  });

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

  function formatHeroStaminaUnit(g) {
    return g.isPct ? `% ${g.unit}` : `/${g.max} ${g.unit}`;
  }

  const staminaListEl = document.getElementById("hero-stamina-list");
  const runBtnEl = document.getElementById("hero-run-btn");
  const sweepBadgeEl = document.getElementById("hero-sweep-badge");
  const sweepLogEl = document.getElementById("hero-sweep-log");

  const staminaRefs = [];
  let sweepTimer = null;
  let sweepIndex = -1;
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
              <span class="cc-row-val tabular"><span class="cc-row-num">${g.cur}</span><span class="cc-row-unit">${formatHeroStaminaUnit(g)}</span></span>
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
      const g = HERO_STAMINA[idx];
      const numEl = row.querySelector(".cc-row-num");
      staminaRefs[idx] = {
        row,
        valReel: createDigitReel(numEl, String(g.cur)),
        barEl: row.querySelector(".cc-bar i"),
        stateEl: row.querySelector(".cc-row-state"),
        stateTextEl: row.querySelector(".cc-state-text"),
        sweepEl: row.querySelector(".cc-row-sweep"),
      };
    });
  }

  function animateRowDrain(idx) {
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

    ref.valReel?.update(String(g.after));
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
        ref.valReel?.update(String(g.cur));
      } else if (isDone) {
        ref.barEl.classList.remove("is-resetting");
        ref.barEl.style.setProperty("--bar-ratio", (g.after / g.max).toFixed(4));
        ref.valReel?.update(String(g.after));
      }
    });
  }

  function stopSweep(resetToIdle) {
    if (sweepTimer) {
      window.clearInterval(sweepTimer);
      sweepTimer = null;
    }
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
        "Built-in game updates, patch Pre-Download, voiceover pack control, and file repair",
        "Tracks Spiral Abyss, Imaginarium Theater, Stygian Onslaught, and 5★ wish pity",
        "Auto-claims daily HoYoLAB check-ins and redeems livestream codes in one click",
      ],
      tags: ["Built-in updater", "Verify & Repair", "Searchable domain picker", "Auto HDR toggle"],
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
        "Built-in game updates, patch Pre-Download, voiceover control, and Pre-Daily Auto-Update",
        "Supports per-routine overrides (like enabling weekly Divergent Universe on Sundays)",
        "Tracks 5★ warp pity plus Memory of Chaos, Pure Fiction & Apocalyptic Shadow",
      ],
      tags: ["Built-in updater", "Sunday DU override", "Reserved Power tracking", "1-click redeem codes"],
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
        "Built-in game updates, patch Pre-Download, voiceover packs, and fast file repair",
        "Wide Build Studio with special attributes & Wind, LED Polychrome Ledger, and S-Rank pity",
      ],
      tags: ["All 76 stages built-in", "Built-in updater", "Wide Build Studio", "Auto-close on finish"],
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
        "Keeps your Talos-II factory humming and Sanity spent automatically via MaaEnd, paired with live SKPort Sanity tracking and daily web check-ins.",
      meterLabel: "Sanity",
      meterVal: "205 / 240",
      meterPct: 85,
      meterLeft: "AIC Factory · Valley IV online",
      meterRight: "SKPort synced",
      tasks: [
        "Runs MaaEnd dailies automatically for Sanity spending, deliveries, and AIC factory tasks",
        "Built-in game updates, fast file repair, and Pre-Daily Auto-Update",
        "Syncs live Sanity and daily activity progress straight from SKPort with auto web check-ins",
        "Saves completion captures and Discord run summaries automatically",
      ],
      tags: ["MaaEnd integration", "Built-in updater", "SKPort live notes", "Auto web check-in"],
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
        "Full-bleed NIKKE Build Studio with standing art & 2x2 Overload Gear matrix via BlaBlaLink",
      ],
      tags: ["Outpost collection", "Sim Room & Tower", "2x2 Overload Studio", "BlaBlaLink sync"],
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
        "Includes Steam integration, pre-launch graphics and language settings, 1-click Play, and local playtime",
      ],
      tags: ["Eremora UID profile", "Steam integration", "D-Zone & Dive history", "Playtime & settings"],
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
        "Stays strictly launcher-only while giving you a live Rover profile via Kuro Pass, real-time Waveplates and Crystal Solvent tracking, exploration progress, and private local Convene pity tracking.",
      meterLabel: "Waveplates",
      meterVal: "186 / 240",
      meterPct: 78,
      meterLeft: "+120 Crystal Solvent · 100/100 Activity",
      meterRight: "Kuro Pass synced",
      tasks: [
        "Built-in game updates with fast background downloads and file repair",
        "Tracks live Waveplates, Crystal Solvent overflow, Daily Activity, Pioneer Podcast BP, and Weekly Bosses",
        "Tracks 5★ Convene pity locally (soft pity at 66 / hard pity at 80) with zero cloud uploads",
        "Includes direct Play launch, launch options (like DirectX 11/12), Discord status, and local playtime tracking",
      ],
      tags: ["Built-in updater", "Live Waveplates", "Local Convene pity", "Launcher-only & Discord"],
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
        "9-slot Rayshift Support Lineup & Saint Graph Studio with Servant, Append, and CE inspection",
        "Includes active event & Weekly Master Mission timers plus a searchable Atlas Academy Servant index",
      ],
      tags: ["MaaFgo (Alpha)", "Battle Skill Maker", "9-Slot & Saint Graph", "Atlas Servant index"],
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
    elevatedTask: false,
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
    if (trigMeta) trigMeta.textContent = wbState.elevatedTask ? "Scheduled · Admin mode" : "Scheduled · Standard";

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
    if (endMeta) endMeta.textContent = wbState.cancelOnError ? "30s countdown · Skips on error" : "Runs after final game";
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
                <option value="Manual only">Manual run only (no schedule)</option>
              </select>
            </div>
            <div class="wbi-toggle-row">
              <div>
                <strong>Admin Mode (optional)</strong>
                <span>No admin prompts by default · Optional for anti-cheat</span>
              </div>
              <button type="button" class="halcyon-switch" role="switch" aria-checked="false" id="wbi-elev-sw" aria-label="Toggle optional Admin Mode"></button>
            </div>
          </div>
        </div>
        <div class="wbi-foot">Schedules run automatically through Windows with no heavy background process required.</div>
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
     8A. FLAGSHIP GAME PROFILES, FULL-BLEED BUILD STUDIOS & CANVAS LED LEDGER
     Mirrors Halcyon's single-row framed Namecards, gliding underline ProfileTabs,
     Full-Width Live Character Spotlights (with hollow focus ring), flush
     multi-segment Canvas LED Monthly Income Ledger, and 9-game Build Studios.
     ======================================================================== */
  const profilePanelEl = document.getElementById("profile-panel");
  const profileTabs = Array.from(document.querySelectorAll("[data-profile-game]"));
  let activeProfileGame = "genshin";
  let activeSubTabs = {
    genshin: "summary",
    hsr: "summary",
    zzz: "summary",
    wuwa: "summary",
    fgo: "lineup",
    arknights: "summary",
    nikke: "summary",
    endfield: "summary",
    morimens: "summary",
  };
  let activeSpotIdx = {
    genshin: 0,
    hsr: 0,
    zzz: 0,
    wuwa: 0,
    fgo: 5, // Altria Caster (Caster slot in 9-slot lineup)
    arknights: 0,
    nikke: 0,
    endfield: 0,
    morimens: 0,
  };
  let hoyoCycleMode = "current"; // "current" | "previous"
  let nikkeSquadMode = "pinned"; // "pinned" | "top5"
  let fgoDeckMode = "normal"; // "normal" | "event"
  let ledLedgerRafId = null;
  let ledLedgerCleanup = null;
  let activeLightboxEl = null;

  function stopLedLedgerAnim() {
    if (ledLedgerRafId !== null) {
      window.cancelAnimationFrame(ledLedgerRafId);
      ledLedgerRafId = null;
    }
    if (typeof ledLedgerCleanup === "function") {
      ledLedgerCleanup();
      ledLedgerCleanup = null;
    }
  }

  function closeProfileLightbox() {
    if (activeLightboxEl) {
      activeLightboxEl.remove();
      activeLightboxEl = null;
    }
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && activeLightboxEl) {
      closeProfileLightbox();
    }
  });

  function openProfileLightbox({ title, subtitle, src, pos = "50% 28%" }) {
    closeProfileLightbox();
    const el = document.createElement("div");
    el.className = "prof-lightbox";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", `${title} full art lightbox`);
    el.innerHTML = `
      <div class="prof-lightbox-card">
        <div class="prof-lightbox-media">
          <img src="${src}" alt="${title} full artwork" style="object-position: ${pos}" />
        </div>
        <div class="prof-lightbox-bar">
          <div>
            <div class="prof-lightbox-title">${title}</div>
            <div class="prof-lightbox-sub">${subtitle}</div>
          </div>
          <button type="button" class="btn-soft" id="prof-lightbox-close">Close</button>
        </div>
      </div>
    `;
    el.addEventListener("click", (ev) => {
      if (ev.target === el) closeProfileLightbox();
    });
    document.body.appendChild(el);
    activeLightboxEl = el;
    el.querySelector("#prof-lightbox-close")?.addEventListener("click", closeProfileLightbox);
    el.querySelector("#prof-lightbox-close")?.focus();
  }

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

  function renderPipsHtml(filled, total, color, label = "") {
    return `<span class="prof-pips" aria-label="${label || `${filled} of ${total}`}">
      <span class="prof-pip-row">
        ${Array.from({ length: total }, (_, idx) => `<i class="prof-pip ${idx < filled ? "is-lit" : ""}" style="--pip-color: ${color}"></i>`).join("")}
      </span>
      ${label ? `<span class="prof-pip-lbl tabular" style="--pip-color: ${color}">${label}</span>` : ""}
    </span>`;
  }

  function renderNamecardHeader({
    accent,
    banner,
    bannerPos = "50% 30%",
    avatar,
    avatarCircle = false,
    name,
    badge,
    uid,
    uidPrefix = "UID",
    meta,
    metrics,
  }) {
    return `<div class="dossier-shell">
      <div class="dossier-wash" aria-hidden="true"></div>
      <div class="dossier-dither" aria-hidden="true"></div>
      <div class="dossier-backdrop" aria-hidden="true">
        <img src="${banner}" alt="" style="object-position: ${bannerPos}" />
      </div>
      <div class="dossier-top dossier-top--single">
        <div class="dossier-id">
          <img src="${avatar}" alt="" class="dossier-avatar ${avatarCircle ? "is-circle" : ""}" />
          <div style="min-width: 0">
            <div class="dossier-name-row">
              <span class="dossier-name">${name}</span>
              <span class="dossier-badge tabular">${badge}</span>
            </div>
            <div class="dossier-meta-row">
              <button type="button" class="dossier-uid-btn mono" data-copy-uid="${uid}" title="Copy ${uidPrefix}">${uidPrefix} ${uid}</button>
              <span>${meta}</span>
            </div>
          </div>
        </div>
        <div class="dossier-inline-metrics tabular" aria-label="Account summary metrics">
          ${metrics
            .slice(0, 4)
            .map(
              (m) => `<div class="dossier-inline-cell">
                <div class="dossier-inline-k">${m.k}</div>
                <div class="dossier-inline-v" ${m.color ? `style="color: ${m.color}"` : ""}>${m.v}</div>
              </div>`
            )
            .join("")}
        </div>
      </div>
    </div>`;
  }

  function renderSubTabsHtml(tabs, activeId, rightHtml = "") {
    return `<div class="prof-subtabs-bar">
      <div class="prof-subtabs" role="tablist" aria-label="Profile sections" id="prof-subtabs">
        ${tabs
          .map(
            (t) => `<button type="button" class="prof-subtab ${t.id === activeId ? "is-active" : ""}" role="tab" aria-selected="${t.id === activeId}" data-prof-subtab="${t.id}">${t.label}</button>`
          )
          .join("")}
        <span class="prof-subtab-ink" id="prof-subtab-ink" aria-hidden="true"></span>
      </div>
      ${rightHtml ? `<div class="prof-subtabs-right">${rightHtml}</div>` : ""}
    </div>`;
  }

  function positionSubTabInk(instant = false) {
    const bar = document.getElementById("prof-subtabs");
    const ink = document.getElementById("prof-subtab-ink");
    if (!bar || !ink) return;
    const active = bar.querySelector(".prof-subtab.is-active");
    if (!active) return;
    const inset = 6;
    const left = active.offsetLeft + inset;
    const width = Math.max(0, active.offsetWidth - inset * 2);
    if (instant || prefersReducedMotion) {
      ink.style.transition = "none";
      ink.style.width = `${width}px`;
      ink.style.transform = `translate3d(${left}px, 0, 0)`;
      ink.getBoundingClientRect();
      ink.style.transition = "";
    } else {
      ink.style.width = `${width}px`;
      ink.style.transform = `translate3d(${left}px, 0, 0)`;
    }
  }

  function hexToRgbTuple(hex) {
    const h = hex.replace("#", "");
    if (h.length !== 6) return [214, 180, 106];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  function mixRgb(a, b, t) {
    return [
      Math.round(a[0] + (b[0] - a[0]) * t),
      Math.round(a[1] + (b[1] - a[1]) * t),
      Math.round(a[2] + (b[2] - a[2]) * t),
    ];
  }

  function hash3Led(x, y, s) {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 2147483647);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  function renderLedLedgerHtml(ledger) {
    const pulls = ledger.pulls ?? 0;
    const pityGoal = pulls > 90 ? Math.ceil(pulls / 90) * 90 : 90;
    return `<div class="led-ledger" id="prof-led-ledger">
      <div class="led-ledger-head">
        <div style="min-width: 0">
          <div class="led-ledger-total tabular">
            <span class="led-ledger-num">${ledger.total.toLocaleString()}</span>
            <span class="led-ledger-unit">${ledger.currency}</span>
            ${pulls > 0 ? `<span class="led-ledger-pity">· ${pulls} / ${pityGoal} pity</span>` : ""}
          </div>
          <div class="led-ledger-focus tabular" id="led-ledger-focus">
            <span>${ledger.month} income</span>
            <span style="color: var(--sage); font-weight: 600">· ${ledger.mom} vs last mo</span>
            <span>· +${ledger.secondary}</span>
          </div>
        </div>
        <button type="button" class="led-scan-btn" id="led-scan-btn" title="Replay LED income scan">
          <span>Scan</span>
        </button>
      </div>
      <div class="led-trough">
        <canvas class="led-ledger-canvas" id="led-ledger-canvas" aria-label="${ledger.currency} monthly income LED matrix"></canvas>
      </div>
      <div class="led-legend tabular" id="led-legend">
        ${ledger.segments
          .map(
            (s, i) => `<button type="button" class="led-legend-btn" data-led-seg="${i}">
              <span class="led-legend-lbl"><i style="background: ${s.color}"></i><span>${s.label}</span></span>
              <span class="led-legend-amt">${s.shortAmt}</span>
            </button>`
          )
          .join("")}
      </div>
    </div>`;
  }

  function wireLedLedger(ledger) {
    stopLedLedgerAnim();
    const canvas = document.getElementById("led-ledger-canvas");
    const focusEl = document.getElementById("led-ledger-focus");
    const legendBtns = Array.from(document.querySelectorAll("[data-led-seg]"));
    const scanBtn = document.getElementById("led-scan-btn");
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const BAYER4 = [
      0, 8, 2, 10,
      12, 4, 14, 6,
      3, 11, 1, 9,
      15, 7, 13, 5,
    ].map((v) => (v + 0.5) / 16);

    const PITCH = 3;
    const CELL = 2;
    const PAD = 5;
    const pulls = ledger.pulls ?? 0;
    const pityGoal = pulls > 90 ? Math.ceil(pulls / 90) * 90 : 90;
    const troughFillPct =
      pulls > 0 ? Math.max(12, Math.min(100, Math.round((pulls / pityGoal) * 100))) : 100;
    const clampedFill = Math.max(8, Math.min(100, troughFillPct));
    const parsedSegs = ledger.segments
      .map((s, idx) => ({
        idx,
        weight: Math.max(0, s.amount || s.pct || 0),
        rgb: hexToRgbTuple(s.color),
      }))
      .filter((s) => s.weight > 0);
    const totalWeight = parsedSegs.reduce((acc, s) => acc + s.weight, 0);

    let hoveredIdx = null;
    let scanStart = performance.now();
    const scanDuration = 700;
    let lastBoxes = [];

    function drawRoundedRectPath(x, y, w, h, r) {
      const rr = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.lineTo(x + w - rr, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
      ctx.lineTo(x + w, y + h - rr);
      ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
      ctx.lineTo(x + rr, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
      ctx.lineTo(x, y + rr);
      ctx.quadraticCurveTo(x, y, x + rr, y);
      ctx.closePath();
    }

    function updateFocusCopy() {
      if (!focusEl) return;
      if (hoveredIdx === null) {
        focusEl.innerHTML = `<span>${ledger.month} income</span>
          <span style="color: var(--sage); font-weight: 600">· ${ledger.mom} vs last mo</span>
          <span>· +${ledger.secondary}</span>`;
      } else {
        const seg = ledger.segments[hoveredIdx];
        const segPulls = (seg.amount / 160).toFixed(1);
        focusEl.innerHTML = `<span class="led-focus-dot" style="background: ${seg.color}"></span>
          <strong>${seg.label}</strong>
          <span>${seg.amount.toLocaleString()}</span>
          <span>· ${seg.pct}% share (~${segPulls} pulls)</span>`;
      }
      legendBtns.forEach((btn, idx) => {
        btn.classList.toggle("is-focused", hoveredIdx === idx);
        btn.classList.toggle("is-dimmed", hoveredIdx !== null && hoveredIdx !== idx);
      });
    }

    function drawLedger(now) {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(120, Math.round(rect.width));
      const h = Math.max(36, Math.round(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = Math.round(w * dpr);
      const ch = Math.round(h * dpr);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const innerW = Math.max(20, w - PAD * 2);
      const innerH = Math.max(12, h - PAD * 2);
      const cols = Math.floor(innerW / PITCH);
      const rows = Math.floor(innerH / PITCH);
      const gridOffX = PAD + Math.floor((innerW - cols * PITCH) / 2);
      const gridOffY = PAD + Math.floor((innerH - rows * PITCH) / 2);

      // 1. Quiet unlit LED dot-matrix sockets across the full recessed trough
      ctx.fillStyle = "rgba(255, 255, 255, 0.055)";
      for (let r = 0; r < rows; r++) {
        const py = gridOffY + r * PITCH;
        for (let c = 0; c < cols; c++) {
          ctx.fillRect(gridOffX + c * PITCH, py, CELL, CELL);
        }
      }

      if (totalWeight <= 0 || cols <= 0) {
        lastBoxes = [];
        return;
      }

      // 2. Snap every non-zero segment to whole PITCH (3px) LED columns so dividers
      // always fall inside the 1px dark channel between dots, never mid-dot.
      const minSegCols = cols >= parsedSegs.length * 2 ? 2 : 1;
      const targetCols = Math.max(
        Math.min(cols, parsedSegs.length * minSegCols),
        Math.min(cols, Math.round(cols * (clampedFill / 100)))
      );

      const colCounts = new Array(parsedSegs.length).fill(0);
      const locked = new Array(parsedSegs.length).fill(false);
      let colsLeft = targetCols;

      while (true) {
        const unlockedWeight = parsedSegs.reduce(
          (acc, s, i) => (locked[i] ? acc : acc + s.weight),
          0
        );
        if (unlockedWeight <= 0) break;
        let newlyLocked = false;
        for (let i = 0; i < parsedSegs.length; i++) {
          if (locked[i]) continue;
          const exact = (parsedSegs[i].weight / unlockedWeight) * colsLeft;
          if (exact < minSegCols) {
            const grant = Math.min(minSegCols, Math.max(0, colsLeft));
            colCounts[i] = grant;
            locked[i] = true;
            colsLeft -= grant;
            newlyLocked = true;
          }
        }
        if (!newlyLocked) break;
      }

      const unlockedWeight = parsedSegs.reduce(
        (acc, s, i) => (locked[i] ? acc : acc + s.weight),
        0
      );
      const remainders = [];
      let assignedUnlocked = 0;
      for (let i = 0; i < parsedSegs.length; i++) {
        if (locked[i]) continue;
        const exact = unlockedWeight > 0 ? (parsedSegs[i].weight / unlockedWeight) * colsLeft : 0;
        const floored = Math.max(minSegCols, Math.floor(exact));
        colCounts[i] = floored;
        assignedUnlocked += floored;
        remainders.push({ i, frac: exact - Math.floor(exact) });
      }
      let surplus = colsLeft - assignedUnlocked;
      remainders.sort((a, b) => b.frac - a.frac);
      for (let k = 0; k < remainders.length && surplus > 0; k++) {
        colCounts[remainders[k].i] += 1;
        surplus -= 1;
      }
      if (surplus < 0) {
        for (let k = remainders.length - 1; k >= 0 && surplus < 0; k--) {
          const idx = remainders[k].i;
          if (colCounts[idx] > minSegCols) {
            colCounts[idx] -= 1;
            surplus += 1;
          }
        }
      }

      let cursorCol = 0;
      const boxes = [];
      for (let i = 0; i < parsedSegs.length; i++) {
        const spanCols = colCounts[i];
        if (spanCols <= 0) continue;
        const colStart = cursorCol;
        const colEnd = Math.min(cols, colStart + spanCols);
        boxes.push({
          idx: parsedSegs[i].idx,
          colStart,
          colEnd,
          x0: gridOffX + colStart * PITCH,
          x1: gridOffX + colEnd * PITCH,
          rgb: parsedSegs[i].rgb,
        });
        cursorCol = colEnd;
      }
      lastBoxes = boxes;

      const rawScan = prefersReducedMotion
        ? 1
        : Math.min(1, Math.max(0, (now - scanStart) / scanDuration));
      const scanEase = 1 - Math.pow(1 - rawScan, 3);
      const filledTotalW = Math.max(0, cursorCol * PITCH - 1);
      const sweepFrontX = gridOffX + filledTotalW * scanEase;
      const timeSec = prefersReducedMotion ? 0 : now * 0.001;

      ctx.save();
      drawRoundedRectPath(gridOffX, PAD, Math.max(2, sweepFrontX - gridOffX), innerH, 5);
      ctx.clip();

      for (let bi = 0; bi < boxes.length; bi++) {
        const box = boxes[bi];
        if (box.x0 >= sweepFrontX) continue;
        // Stop visual fill at box.x1 - 1 so the trailing 1px channel stays clean
        const segRightX = Math.max(box.x0, box.x1 - 1);
        const visX1 = Math.min(segRightX, sweepFrontX);
        const visW = visX1 - box.x0;
        if (visW < 1) continue;

        const isFocused = hoveredIdx === box.idx;
        const isDimmed = hoveredIdx !== null && hoveredIdx !== box.idx;
        const [r, g, b] = box.rgb;
        const brightRgb = mixRgb(box.rgb, [255, 250, 240], 0.56);
        const sparkleRgb = mixRgb(box.rgb, [255, 252, 246], 0.86);
        const alphaScale = isDimmed ? 0.22 : isFocused ? 1.18 : 1.0;

        // Soft vertical phosphor depth gradient
        const wash = ctx.createLinearGradient(0, PAD, 0, PAD + innerH);
        const baseWash = isFocused ? 0.22 : isDimmed ? 0.035 : 0.11;
        wash.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${(baseWash * 0.55).toFixed(3)})`);
        wash.addColorStop(0.58, `rgba(${r}, ${g}, ${b}, ${baseWash.toFixed(3)})`);
        wash.addColorStop(1, `rgba(${r}, ${g}, ${b}, ${(baseWash * 1.25).toFixed(3)})`);
        ctx.fillStyle = wash;
        ctx.fillRect(box.x0, PAD, visW, innerH);

        for (let row = 0; row < rows; row++) {
          const py = gridOffY + row * PITCH;
          const vNorm = rows > 1 ? row / (rows - 1) : 0.5;
          const verticalDepth = 0.62 + Math.sin(vNorm * Math.PI) * 0.38;

          for (let col = box.colStart; col < box.colEnd; col++) {
            const px = gridOffX + col * PITCH;
            if (px >= visX1) break;

            const seedA = hash3Led(col, row, 19);
            const seedB = hash3Led(col, row, 53);
            const bayer = BAYER4[((row & 3) << 2) | (col & 3)];

            const distFromSweep = rawScan < 1 ? sweepFrontX - px : 999;
            if (distFromSweep >= 0 && distFromSweep < 20 && seedA > 0.32) {
              const hot = 1 - distFromSweep / 20;
              ctx.fillStyle = `rgba(255, 252, 246, ${(0.45 + hot * 0.55).toFixed(3)})`;
              ctx.fillRect(px, py, CELL, CELL);
              continue;
            }

            const speed = 0.9 + seedA * 1.9;
            const pulse = 0.5 + 0.5 * Math.sin(timeSec * speed + seedB * Math.PI * 2);
            const sparklePeak = Math.pow(pulse, 5.5);
            const glintGate = isFocused ? 0.55 : 0.70;
            if (!isDimmed && seedA > 0.42 && sparklePeak > glintGate) {
              const gStrength = (sparklePeak - glintGate) / (1 - glintGate);
              const gAlpha = Math.min(1, (0.58 + gStrength * 0.42) * alphaScale);
              ctx.fillStyle = `rgba(${sparkleRgb[0]}, ${sparkleRgb[1]}, ${sparkleRgb[2]}, ${gAlpha.toFixed(3)})`;
              ctx.fillRect(px, py, CELL, CELL);
              continue;
            }

            const organicDensity = verticalDepth * (0.58 + 0.42 * (0.45 * seedA + 0.55 * pulse));
            if (organicDensity > bayer * 0.88) {
              const lift = Math.max(0, pulse - 0.55) * 0.5;
              const lr = Math.round(r + (brightRgb[0] - r) * lift);
              const lg = Math.round(g + (brightRgb[1] - g) * lift);
              const lb = Math.round(b + (brightRgb[2] - b) * lift);
              const la = Math.min(0.92, (0.30 + organicDensity * 0.48) * alphaScale);
              ctx.fillStyle = `rgba(${lr}, ${lg}, ${lb}, ${la.toFixed(3)})`;
              ctx.fillRect(px, py, CELL, CELL);
            } else {
              const la = Math.min(0.32, 0.14 * alphaScale);
              ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${la.toFixed(3)})`;
              ctx.fillRect(px, py, CELL, CELL);
            }
          }
        }

        // Crisp 1px dark channel separator strictly between LED columns
        if (bi > 0 && box.x0 < sweepFrontX) {
          ctx.fillStyle = "rgba(11, 11, 14, 0.88)";
          ctx.fillRect(box.x0 - 1, PAD, 1, innerH);
        }

        // Subtle crisp top hairline accent only on the actively hovered segment
        if (isFocused) {
          ctx.fillStyle = `rgba(${brightRgb[0]}, ${brightRgb[1]}, ${brightRgb[2]}, 0.88)`;
          ctx.fillRect(box.x0, PAD, visW, 1.5);
        }
      }

      // 3. Soft white-tinted leading scan edge during initial sweep
      if (rawScan < 0.995 && !prefersReducedMotion) {
        const beamGrad = ctx.createLinearGradient(sweepFrontX - 18, 0, sweepFrontX + 2, 0);
        beamGrad.addColorStop(0, "rgba(255, 252, 246, 0)");
        beamGrad.addColorStop(0.78, "rgba(255, 252, 246, 0.34)");
        beamGrad.addColorStop(1, "rgba(255, 252, 246, 0.82)");
        ctx.fillStyle = beamGrad;
        ctx.fillRect(Math.max(gridOffX, sweepFrontX - 18), PAD, 20, innerH);
      }

      ctx.restore();

      if (!prefersReducedMotion && rawScan < 1) {
        ledLedgerRafId = window.requestAnimationFrame(drawLedger);
      } else {
        ledLedgerRafId = null;
      }
    }

    function scheduleStaticRedraw() {
      if (ledLedgerRafId !== null) {
        window.cancelAnimationFrame(ledLedgerRafId);
        ledLedgerRafId = null;
      }
      drawLedger(performance.now());
    }

    canvas.addEventListener("pointermove", (ev) => {
      const rect = canvas.getBoundingClientRect();
      const x = ev.clientX - rect.left;
      const hitBox = lastBoxes.find((b) => x >= b.x0 && x < b.x1);
      const nextHit = hitBox ? hitBox.idx : null;
      if (nextHit !== hoveredIdx) {
        hoveredIdx = nextHit;
        updateFocusCopy();
        scheduleStaticRedraw();
      }
    });

    canvas.addEventListener("pointerleave", () => {
      if (hoveredIdx !== null) {
        hoveredIdx = null;
        updateFocusCopy();
        scheduleStaticRedraw();
      }
    });

    legendBtns.forEach((btn, idx) => {
      const enter = () => {
        hoveredIdx = idx;
        updateFocusCopy();
        scheduleStaticRedraw();
      };
      const leave = () => {
        hoveredIdx = null;
        updateFocusCopy();
        scheduleStaticRedraw();
      };
      btn.addEventListener("mouseenter", enter);
      btn.addEventListener("focus", enter);
      btn.addEventListener("mouseleave", leave);
      btn.addEventListener("blur", leave);
      btn.addEventListener("click", () => {
        hoveredIdx = hoveredIdx === idx ? null : idx;
        updateFocusCopy();
        scheduleStaticRedraw();
      });
    });

    scanBtn?.addEventListener("click", () => {
      scanStart = performance.now();
      if (ledLedgerRafId !== null) {
        window.cancelAnimationFrame(ledLedgerRafId);
        ledLedgerRafId = null;
      }
      drawLedger(scanStart);
    });

    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(() => scheduleStaticRedraw());
      ro.observe(canvas);
      ledLedgerCleanup = () => ro.disconnect();
    }

    drawLedger(scanStart);
  }

  function renderSpotlightSection({
    kicker,
    banner,
    bannerPos = "50% 28%",
    accent,
    units,
    selectedIdx,
    studioTabId,
    studioBtnLabel = "Open Build Studio",
  }) {
    const unit = units[selectedIdx] || units[0];
    return `<div class="prof-spotlight" style="--spot-accent: ${unit.color || accent}">
      <div class="prof-spot-wash" aria-hidden="true"></div>
      <div class="prof-spot-art" aria-hidden="true">
        <img src="${banner}" alt="" style="object-position: ${bannerPos}" />
      </div>
      <div class="prof-spot-body">
        <div class="prof-spot-top">
          <div class="prof-spot-id">
            <div class="prof-spot-kicker">${kicker} · ${unit.role}</div>
            <div class="prof-spot-name-row">
              <span class="prof-spot-name">${unit.name}</span>
              ${unit.pips ? renderPipsHtml(unit.pips.filled, unit.pips.total, unit.color || accent, unit.pips.label) : `<span class="dossier-badge tabular" style="color: ${unit.color || accent}; background: color-mix(in srgb, ${unit.color || accent} 14%, transparent)">${unit.badge}</span>`}
            </div>
            <div class="prof-spot-sub">${unit.headline}</div>
          </div>
          <button type="button" class="btn-soft" data-open-studio="${studioTabId}">${studioBtnLabel}</button>
        </div>
        <div class="prof-spot-metrics tabular">
          ${unit.stats.map((s) => `<span>${s.k} <strong>${s.v}</strong></span>`).join("")}
        </div>
      </div>
      <div class="prof-selector" role="listbox" aria-label="Select spotlight character">
        ${units
          .map(
            (u, idx) => `<button type="button" class="prof-sel-chip ${idx === selectedIdx ? "is-active" : ""}" style="--chip-accent: ${u.color || accent}" data-spot-select="${idx}" role="option" aria-selected="${idx === selectedIdx}">
              <span class="prof-sel-dot" aria-hidden="true"></span>
              <span>${u.shortName || u.name}</span>
            </button>`
          )
          .join("")}
      </div>
    </div>`;
  }

  function renderProfilePanel() {
    if (!profilePanelEl) return;
    stopLedLedgerAnim();

    const g = activeProfileGame;
    const sub = activeSubTabs[g] || "summary";
    const sIdx = activeSpotIdx[g] || 0;

    let html = "";
    let ledgerToWire = null;
    let lightboxPayload = null;

    if (g === "genshin") {
      const units = [
        {
          name: "Arlecchino",
          role: "Pyro · Polearm",
          color: "#d67d6b",
          headline: "Crimson Moon's Semblance R1 · Fragment of Harmonic Whimsy (4pc)",
          pips: { filled: 1, total: 6, label: "C1" },
          stats: [
            { k: "Crit Rate", v: "84.2%" },
            { k: "Crit DMG", v: "216.4%" },
            { k: "ATK", v: "2,418" },
            { k: "Artifact CV", v: "234.8 CV" },
          ],
          slots: [
            { k: "Flower · 41.2 CV", v: "HP 4,780", sub: "CR 11.7% · CD 17.8% · ATK 5.8%" },
            { k: "Plume · 44.6 CV", v: "ATK 311", sub: "CR 10.5% · CD 23.6% · EM 21" },
            { k: "Sands · 39.8 CV", v: "ATK 46.6%", sub: "CR 12.1% · CD 15.6% · ER 5.2%" },
            { k: "Goblet · 36.4 CV", v: "Pyro DMG 46.6%", sub: "CR 7.8% · CD 20.8% · ATK 9.9%" },
            { k: "Circlet · 31.8 CV", v: "Crit DMG 62.2%", sub: "CR 15.9% · ATK 11.1% · EM 40" },
            { k: "Talents · Lv. 90", v: "10 / 9 / 9", sub: "Normal Crowned · Whimsy 4pc active" },
          ],
        },
        {
          name: "Furina",
          role: "Hydro · Sword",
          color: "#6fa6d6",
          headline: "Splendor of Tranquil Waters R1 · Golden Troupe (4pc)",
          pips: { filled: 2, total: 6, label: "C2" },
          stats: [
            { k: "Max HP", v: "41,620" },
            { k: "Crit Rate", v: "78.6%" },
            { k: "Crit DMG", v: "208.1%" },
            { k: "ER", v: "164.2%" },
          ],
          slots: [
            { k: "Flower · 38.4 CV", v: "HP 4,780", sub: "CR 9.7% · CD 19.0% · HP 10.5%" },
            { k: "Plume · 40.2 CV", v: "ATK 311", sub: "CR 10.1% · CD 20.0% · ER 11.7%" },
            { k: "Sands · 34.1 CV", v: "HP 46.6%", sub: "CR 7.4% · CD 19.3% · ER 16.2%" },
            { k: "Goblet · 33.6 CV", v: "HP 46.6%", sub: "CR 10.9% · CD 11.8% · ER 11.0%" },
            { k: "Circlet · 28.4 CV", v: "Crit Rate 31.1%", sub: "CD 28.4% · HP 9.3% · ER 5.8%" },
            { k: "Talents · Lv. 90", v: "6 / 10 / 10", sub: "Skill & Burst Crowned · C2 Fanfare" },
          ],
        },
        {
          name: "Xilonen",
          role: "Geo · Sword",
          color: "#d6b46a",
          headline: "Peak Patrol Song R1 · Scroll of the Hero of Cinder City (4pc)",
          pips: { filled: 0, total: 6, label: "C0" },
          stats: [
            { k: "DEF", v: "3,420" },
            { k: "ER", v: "188.5%" },
            { k: "Healing", v: "+35.9%" },
            { k: "Res Shred", v: "36%" },
          ],
          slots: [
            { k: "Flower · Support", v: "HP 4,780", sub: "DEF 18.2% · ER 16.8% · CR 6.6%" },
            { k: "Plume · Support", v: "ATK 311", sub: "DEF 21.1% · ER 12.3% · CR 7.0%" },
            { k: "Sands · Support", v: "DEF 58.3%", sub: "ER 20.1% · CR 7.4% · HP 9.9%" },
            { k: "Goblet · Support", v: "DEF 58.3%", sub: "ER 17.5% · CR 6.2% · CD 12.4%" },
            { k: "Circlet · Support", v: "Healing 35.9%", sub: "DEF 19.7% · ER 11.0% · CR 3.9%" },
            { k: "Talents · Lv. 90", v: "4 / 10 / 9", sub: "Sample Source Crowned · Cinder City 4pc" },
          ],
        },
      ];
      const ledger = {
        total: 11420,
        currency: "Primogems",
        pulls: 71,
        month: "November",
        mom: "+14%",
        secondary: "11.2M Mora",
        segments: [
          { label: "Events", amount: 3880, shortAmt: "3.9K", pct: 34, color: "#d6b46a" },
          { label: "Dailies", amount: 3200, shortAmt: "3.2K", pct: 28, color: "#82be90" },
          { label: "Abyss & Theater", amount: 2510, shortAmt: "2.5K", pct: 22, color: "#a696d6" },
          { label: "World & Quests", amount: 1830, shortAmt: "1.8K", pct: 16, color: "#7e97b8" },
        ],
      };
      const isCur = hoyoCycleMode === "current";
      const unit = units[sIdx] || units[0];
      const rightBtn =
        sub === "endgame"
          ? `<button type="button" class="prof-pill-btn" id="prof-hoyo-cycle-btn" aria-pressed="${!isCur}"><span class="prof-pill-dot" aria-hidden="true"></span><span>${isCur ? "Current cycle" : "Previous cycle"}</span></button>`
          : "";

      html = `<div class="profile-panel-inner" style="--prof-accent: var(--gold)">
        ${renderNamecardHeader({
          accent: "var(--gold)",
          banner: "./assets/banner-genshin.jpg",
          bannerPos: "50% 30%",
          avatar: "./assets/icon-genshin.jpg",
          avatarCircle: true,
          name: "Traveler",
          badge: "AR 60",
          uid: "800000001",
          meta: "HoYoLAB · Asia",
          metrics: [
            { k: "Active", v: "1,148d" },
            { k: "Achieve", v: "1,312" },
            { k: "Units", v: "76" },
            { k: "Abyss", v: "36 / 36★", color: "var(--gold)" },
          ],
        })}
        ${renderSubTabsHtml(
          [
            { id: "summary", label: "Summary" },
            { id: "studio", label: "Build Studio" },
            { id: "endgame", label: "Endgame" },
          ],
          sub,
          rightBtn
        )}
        ${
          sub === "summary"
            ? `${renderSpotlightSection({
                kicker: "Live Character Spotlight",
                banner: "./assets/banner-genshin.jpg",
                bannerPos: "50% 26%",
                accent: "var(--gold)",
                units,
                selectedIdx: sIdx,
                studioTabId: "studio",
              })}${renderLedLedgerHtml(ledger)}`
            : sub === "studio"
            ? `<div class="prof-studio">
                <div class="prof-studio-hero">
                  <div class="prof-studio-bg" aria-hidden="true"><img src="./assets/banner-genshin.jpg" alt="" style="object-position: 50% 28%" /></div>
                  <div class="prof-studio-head">
                    <div>
                      <div class="prof-studio-title">${unit.name} · Full-Bleed Build Studio</div>
                      <div class="prof-studio-sub">${unit.headline}</div>
                    </div>
                    ${renderPipsHtml(unit.pips.filled, unit.pips.total, unit.color, unit.pips.label)}
                  </div>
                </div>
                <div class="prof-studio-grid prof-studio-grid--3 tabular">
                  ${unit.slots
                    .map(
                      (sl) => `<div class="prof-studio-slot">
                        <div class="prof-studio-slot-k"><span>${sl.k}</span></div>
                        <div class="prof-studio-slot-v">${sl.v}</div>
                        <div class="prof-studio-slot-sub">${sl.sub}</div>
                      </div>`
                    )
                    .join("")}
                </div>
                <div class="prof-selector" role="listbox" aria-label="Switch Build Studio character">
                  ${units
                    .map(
                      (u, idx) => `<button type="button" class="prof-sel-chip ${idx === sIdx ? "is-active" : ""}" style="--chip-accent: ${u.color}" data-spot-select="${idx}" role="option" aria-selected="${idx === sIdx}"><span class="prof-sel-dot" aria-hidden="true"></span><span>${u.name}</span></button>`
                    )
                    .join("")}
                </div>
              </div>`
            : `<div class="eg-cards eg-cards--3">
                <div class="eg-card" style="--eg-accent: var(--gold)">
                  <div class="eg-card-k">Spiral Abyss</div>
                  <div class="eg-card-v tabular">36 / 36★</div>
                  <div class="eg-card-bar"><i style="width: 100%"></i></div>
                  <div class="eg-card-sub">${isCur ? "Resets in 6d · 12 battles" : "Ended Nov 16 · 12 battles"}</div>
                </div>
                <div class="eg-card" style="--eg-accent: #d67d6b">
                  <div class="eg-card-k">Imaginarium Theater</div>
                  <div class="eg-card-v tabular">10 / 10 Acts</div>
                  <div class="eg-card-bar"><i style="width: 100%"></i></div>
                  <div class="eg-card-sub">${isCur ? "Visionary · 10 Stellas" : "Previous · 10 Stellas"}</div>
                </div>
                <div class="eg-card" style="--eg-accent: var(--violet)">
                  <div class="eg-card-k">Stygian Onslaught</div>
                  <div class="eg-card-v tabular">Fearless Clear</div>
                  <div class="eg-card-bar"><i style="width: 100%"></i></div>
                  <div class="eg-card-sub">${isCur ? "Current cycle cleared" : "Previous cycle archived"}</div>
                </div>
              </div>
              <div class="prof-foot">
                <span>Toggle <strong>Current / Previous</strong> cycles with instant NumberFlow transitions</span>
                <span>HoYoLAB live sync</span>
              </div>`
        }
      </div>`;
      if (sub === "summary") ledgerToWire = ledger;
    } else if (g === "hsr") {
      const units = [
        {
          name: "Acheron",
          role: "Lightning · Nihility",
          color: "#ab8fd6",
          headline: "Along the Passing Shore S1 · Pioneer Diver (4pc) + Izumo (2pc)",
          pips: { filled: 2, total: 6, label: "E2" },
          stats: [
            { k: "Crit Rate", v: "74.8%" },
            { k: "Crit DMG", v: "228.5%" },
            { k: "ATK", v: "4,120" },
            { k: "SPD", v: "105" },
          ],
          slots: [
            { k: "Head · Pioneer", v: "HP 705", sub: "CR 8.7% · CD 18.1% · ATK 8.2%" },
            { k: "Hands · Pioneer", v: "ATK 352", sub: "CR 9.0% · CD 17.4% · SPD 2" },
            { k: "Body · Pioneer", v: "Crit DMG 64.8%", sub: "CR 11.6% · ATK 11.2% · SPD 4" },
            { k: "Feet · Pioneer", v: "ATK 43.2%", sub: "CR 8.4% · CD 19.4% · BE 5.8%" },
            { k: "Sphere · Izumo", v: "Lightning 38.8%", sub: "CR 6.1% · CD 22.6% · ATK 7.7%" },
            { k: "Rope · Izumo", v: "ATK 43.2%", sub: "CR 8.7% · CD 17.4% · EHR 4.3%" },
          ],
        },
        {
          name: "Castorice",
          role: "Quantum · Remembrance",
          color: "#818cd6",
          headline: "Make Farewells More Beautiful S1 · Poet of Mourning Collapse (4pc)",
          pips: { filled: 1, total: 6, label: "E1" },
          stats: [
            { k: "Max HP", v: "9,140" },
            { k: "Crit Rate", v: "62.4%" },
            { k: "Crit DMG", v: "214.0%" },
            { k: "SPD", v: "92" },
          ],
          slots: [
            { k: "Head · Poet", v: "HP 705", sub: "CR 8.4% · CD 19.4% · HP 8.6%" },
            { k: "Hands · Poet", v: "ATK 352", sub: "CR 9.3% · CD 18.7% · HP 11.2%" },
            { k: "Body · Poet", v: "Crit DMG 64.8%", sub: "CR 10.3% · HP 12.1%" },
            { k: "Feet · Poet", v: "HP 43.2%", sub: "CR 6.4% · CD 23.3% · Res 4.3%" },
            { k: "Sphere · Bone", v: "Quantum 38.8%", sub: "CR 8.1% · CD 18.1% · HP 7.7%" },
            { k: "Rope · Bone", v: "HP 43.2%", sub: "CR 9.0% · CD 16.8% · DEF 4.8%" },
          ],
        },
        {
          name: "Sunday",
          role: "Imaginary · Harmony",
          color: "#d6be6a",
          headline: "A Grounded Ascent S1 · Sacerdos' Relived Ordeal (4pc) + Lushaka",
          pips: { filled: 0, total: 6, label: "E0" },
          stats: [
            { k: "SPD", v: "134.2" },
            { k: "Crit DMG", v: "218.4%" },
            { k: "Effect RES", v: "44.8%" },
            { k: "ERR", v: "124.4%" },
          ],
          slots: [
            { k: "Head · Sacerdos", v: "HP 705", sub: "CD 18.1% · SPD 6 · Res 7.7%" },
            { k: "Hands · Sacerdos", v: "ATK 352", sub: "CD 22.0% · SPD 4 · HP 8.2%" },
            { k: "Body · Sacerdos", v: "Crit DMG 64.8%", sub: "SPD 7 · Res 11.6% · DEF 8.6%" },
            { k: "Feet · Sacerdos", v: "SPD 25", sub: "CD 17.4% · Res 10.8% · HP 7.3%" },
            { k: "Sphere · Lushaka", v: "HP 43.2%", sub: "CD 18.7% · SPD 4 · Res 7.3%" },
            { k: "Rope · Lushaka", v: "ERR 19.4%", sub: "CD 16.2% · SPD 4 · DEF 5.4%" },
          ],
        },
      ];
      const ledger = {
        total: 14680,
        currency: "Stellar Jade",
        pulls: 91,
        month: "November",
        mom: "+18%",
        secondary: "8.4M Credits",
        segments: [
          { label: "Events", amount: 4700, shortAmt: "4.7K", pct: 32, color: "#a696d6" },
          { label: "Endgame", amount: 3820, shortAmt: "3.8K", pct: 26, color: "#d6b46a" },
          { label: "Daily Training", amount: 3230, shortAmt: "3.2K", pct: 22, color: "#82be90" },
          { label: "SU / DU & Other", amount: 2930, shortAmt: "2.9K", pct: 20, color: "#78a9c4" },
        ],
      };
      const isCur = hoyoCycleMode === "current";
      const unit = units[sIdx] || units[0];
      const rightBtn =
        sub === "endgame"
          ? `<button type="button" class="prof-pill-btn" id="prof-hoyo-cycle-btn" aria-pressed="${!isCur}"><span class="prof-pill-dot" aria-hidden="true"></span><span>${isCur ? "Current cycle" : "Previous cycle"}</span></button>`
          : "";

      html = `<div class="profile-panel-inner" style="--prof-accent: var(--violet)">
        ${renderNamecardHeader({
          accent: "var(--violet)",
          banner: "./assets/banner-hsr.jpg",
          bannerPos: "50% 40%",
          avatar: "./assets/icon-hsr.jpg",
          avatarCircle: true,
          name: "Trailblazer",
          badge: "TL 70",
          uid: "800000042",
          meta: "HoYoLAB · Asia",
          metrics: [
            { k: "Active", v: "624d" },
            { k: "Achieve", v: "918" },
            { k: "Units", v: "58" },
            { k: "MoC", v: "36 / 36★", color: "var(--violet)" },
          ],
        })}
        ${renderSubTabsHtml(
          [
            { id: "summary", label: "Summary" },
            { id: "studio", label: "Build Studio" },
            { id: "endgame", label: "Endgame" },
          ],
          sub,
          rightBtn
        )}
        ${
          sub === "summary"
            ? `${renderSpotlightSection({
                kicker: "Live Character Spotlight",
                banner: "./assets/banner-hsr.jpg",
                bannerPos: "50% 38%",
                accent: "var(--violet)",
                units,
                selectedIdx: sIdx,
                studioTabId: "studio",
              })}${renderLedLedgerHtml(ledger)}`
            : sub === "studio"
            ? `<div class="prof-studio">
                <div class="prof-studio-hero">
                  <div class="prof-studio-bg" aria-hidden="true"><img src="./assets/banner-hsr.jpg" alt="" style="object-position: 50% 38%" /></div>
                  <div class="prof-studio-head">
                    <div>
                      <div class="prof-studio-title">${unit.name} · Relic &amp; Light Cone Studio</div>
                      <div class="prof-studio-sub">${unit.headline}</div>
                    </div>
                    ${renderPipsHtml(unit.pips.filled, unit.pips.total, unit.color, unit.pips.label)}
                  </div>
                </div>
                <div class="prof-studio-grid prof-studio-grid--3 tabular">
                  ${unit.slots
                    .map(
                      (sl) => `<div class="prof-studio-slot">
                        <div class="prof-studio-slot-k"><span>${sl.k}</span></div>
                        <div class="prof-studio-slot-v">${sl.v}</div>
                        <div class="prof-studio-slot-sub">${sl.sub}</div>
                      </div>`
                    )
                    .join("")}
                </div>
                <div class="prof-selector" role="listbox" aria-label="Switch Build Studio character">
                  ${units
                    .map(
                      (u, idx) => `<button type="button" class="prof-sel-chip ${idx === sIdx ? "is-active" : ""}" style="--chip-accent: ${u.color}" data-spot-select="${idx}" role="option" aria-selected="${idx === sIdx}"><span class="prof-sel-dot" aria-hidden="true"></span><span>${u.name}</span></button>`
                    )
                    .join("")}
                </div>
              </div>`
            : `<div class="eg-cards eg-cards--3">
                <div class="eg-card" style="--eg-accent: var(--violet)">
                  <div class="eg-card-k">Memory of Chaos</div>
                  <div class="eg-card-v tabular">36 / 36★</div>
                  <div class="eg-card-bar"><i style="width: 100%"></i></div>
                  <div class="eg-card-sub">${isCur ? "4 cycles · Resets in 11d" : "Previous · 5 cycles"}</div>
                </div>
                <div class="eg-card" style="--eg-accent: #74bfa9">
                  <div class="eg-card-k">Pure Fiction</div>
                  <div class="eg-card-v tabular">12 / 12★</div>
                  <div class="eg-card-bar"><i style="width: 100%"></i></div>
                  <div class="eg-card-sub">${isCur ? "76,400 pts · Full clear" : "Previous · 74,200 pts"}</div>
                </div>
                <div class="eg-card" style="--eg-accent: var(--gold)">
                  <div class="eg-card-k">Apocalyptic Shadow</div>
                  <div class="eg-card-v tabular">12 / 12★</div>
                  <div class="eg-card-bar"><i style="width: 100%"></i></div>
                  <div class="eg-card-sub">${isCur ? "7,310 pts · Full clear" : "Previous · 7,190 pts"}</div>
                </div>
              </div>
              <div class="prof-foot">
                <span>Divergent Universe Synchronicity <strong>Lv. 80</strong></span>
                <span>HoYoLAB live sync</span>
              </div>`
        }
      </div>`;
      if (sub === "summary") ledgerToWire = ledger;
    } else if (g === "zzz") {
      const units = [
        {
          name: "Hoshimi Miyabi",
          shortName: "Miyabi",
          role: "Frost (Void Hunter) · Anomaly",
          color: "#8be6f8",
          headline: "Hailstorm Shrine W5 · Branch & Blade Song (4pc) + Woodpecker (2pc)",
          pips: { filled: 2, total: 6, label: "M2" },
          stats: [
            { k: "Crit Rate", v: "82.6%" },
            { k: "Crit DMG", v: "168.4%" },
            { k: "ATK", v: "3,142" },
            { k: "Proficiency", v: "268" },
          ],
          slots: [
            { k: "Disc [1] · Branch", v: "HP 2,200", sub: "CR +7.2% · CD +14.4% · ATK +6%" },
            { k: "Disc [2] · Branch", v: "ATK 316", sub: "CR +9.6% · CD +9.6% · AP +18" },
            { k: "Disc [3] · Woodpecker", v: "DEF 184", sub: "CR +7.2% · CD +19.2% · ATK +3%" },
            { k: "Disc [4] · Branch", v: "Crit DMG 48%", sub: "CR +9.6% · ATK +9% · AP +9" },
            { k: "Disc [5] · Woodpecker", v: "Ice DMG 30%", sub: "CR +7.2% · CD +14.4% · PEN +9" },
            { k: "Disc [6] · Branch", v: "ATK 30%", sub: "CR +4.8% · CD +19.2% · AP +18" },
          ],
        },
        {
          name: "Yixuan",
          shortName: "Yixuan",
          role: "Auric Ink · Rupture",
          color: "#e8b858",
          headline: "Qingming Birdcage · Yunkui Tales (4pc) + Branch & Blade (2pc)",
          pips: { filled: 1, total: 6, label: "M1" },
          stats: [
            { k: "Sheer Force", v: "2,680" },
            { k: "Crit Rate", v: "76.2%" },
            { k: "Crit DMG", v: "184.0%" },
            { k: "Max HP", v: "18,920" },
          ],
          slots: [
            { k: "Disc [1] · Yunkui", v: "HP 2,200", sub: "CR +7.2% · CD +14.4% · HP +6%" },
            { k: "Disc [2] · Yunkui", v: "ATK 316", sub: "CR +9.6% · CD +14.4% · HP +3%" },
            { k: "Disc [3] · Branch", v: "DEF 184", sub: "CR +7.2% · CD +19.2% · HP +6%" },
            { k: "Disc [4] · Yunkui", v: "Crit DMG 48%", sub: "CR +9.6% · HP +9% · ATK +3%" },
            { k: "Disc [5] · Branch", v: "Ether DMG 30%", sub: "CR +7.2% · CD +14.4% · HP +6%" },
            { k: "Disc [6] · Yunkui", v: "HP 30%", sub: "CR +7.2% · CD +14.4% · ATK +6%" },
          ],
        },
        {
          name: "Astra Yao",
          shortName: "Astra Yao",
          role: "Ether · Support",
          color: "#bf82c7",
          headline: "Elegant Vanity · Astral Voice (4pc) + Swing Jazz (2pc)",
          pips: { filled: 0, total: 6, label: "M0" },
          stats: [
            { k: "ATK", v: "3,468" },
            { k: "Energy Regen", v: "3.14 / s" },
            { k: "Core Skill", v: "F (Max)" },
            { k: "Buff Cap", v: "100%" },
          ],
          slots: [
            { k: "Disc [1] · Astral", v: "HP 2,200", sub: "ATK +12% · ATK +38 · AP +9" },
            { k: "Disc [2] · Astral", v: "ATK 316", sub: "ATK +9% · CR +4.8% · CD +9.6%" },
            { k: "Disc [3] · Swing", v: "DEF 184", sub: "ATK +12% · ATK +19 · HP +3%" },
            { k: "Disc [4] · Astral", v: "ATK 30%", sub: "ATK +38 · CR +4.8% · CD +4.8%" },
            { k: "Disc [5] · Swing", v: "ATK 30%", sub: "ATK +57 · AP +9 · HP +3%" },
            { k: "Disc [6] · Astral", v: "Energy Regen 60%", sub: "ATK +9% · ATK +19 · CR +4.8%" },
          ],
        },
      ];
      const ledger = {
        total: 13920,
        currency: "Polychromes",
        pulls: 87,
        month: "November",
        mom: "+11%",
        secondary: "6.8M Dennies",
        segments: [
          { label: "Events", amount: 4450, shortAmt: "4.5K", pct: 32, color: "#e08e52" },
          { label: "Shiyu & Assault", amount: 3480, shortAmt: "3.5K", pct: 25, color: "#8be6f8" },
          { label: "Errands & Scratch", amount: 3060, shortAmt: "3.1K", pct: 22, color: "#82be90" },
          { label: "Hollow Zero", amount: 2930, shortAmt: "2.9K", pct: 21, color: "#bf82c7" },
        ],
      };
      const unit = units[sIdx] || units[0];
      const zzzSpecialAttrs = [
        { name: "Frost", color: "#8be6f8" },
        { name: "Auric Ink", color: "#e8b858" },
        { name: "Honed Edge", color: "#c6d5e6" },
        { name: "Lumiflux", color: "#f08cc4" },
        { name: "Genesis Flare", color: "#ff7a45" },
        { name: "Wind", color: "#6ad1b3" },
      ];

      html = `<div class="profile-panel-inner" style="--prof-accent: var(--zzz-accent)">
        ${renderNamecardHeader({
          accent: "var(--zzz-accent)",
          banner: "./assets/banner-zzz.jpg",
          bannerPos: "55% 22%",
          avatar: "./assets/icon-zzz.jpg",
          avatarCircle: true,
          name: "Proxy",
          badge: "IK 60",
          uid: "130000009",
          meta: "HoYoLAB · Asia",
          metrics: [
            { k: "Active", v: "340d" },
            { k: "Agents", v: "38" },
            { k: "Shiyu", v: "7 / 7 S", color: "var(--zzz-accent)" },
            { k: "Assault", v: "9 / 9★", color: "#8be6f8" },
          ],
        })}
        ${renderSubTabsHtml(
          [
            { id: "summary", label: "Summary" },
            { id: "studio", label: "Wide Build Studio" },
            { id: "endgame", label: "Endgame" },
          ],
          sub
        )}
        ${
          sub === "summary"
            ? `${renderSpotlightSection({
                kicker: "Live Agent Spotlight",
                banner: "./assets/banner-zzz.jpg",
                bannerPos: "55% 20%",
                accent: "var(--zzz-accent)",
                units,
                selectedIdx: sIdx,
                studioTabId: "studio",
                studioBtnLabel: "Open Wide Studio",
              })}${renderLedLedgerHtml(ledger)}`
            : sub === "studio"
            ? `<div class="prof-studio prof-studio--wide">
                <div class="prof-studio-hero">
                  <div class="prof-studio-bg" aria-hidden="true"><img src="./assets/banner-zzz.jpg" alt="" style="object-position: 55% 22%" /></div>
                  <div class="prof-studio-head">
                    <div>
                      <div class="prof-studio-title">${unit.name} · Wide Build Studio</div>
                      <div class="prof-studio-sub">${unit.headline}</div>
                    </div>
                    ${renderPipsHtml(unit.pips.filled, unit.pips.total, unit.color, unit.pips.label)}
                  </div>
                </div>
                <div class="zzz-attr-strip" aria-label="ZZZ special attributes and Wind palette">
                  ${zzzSpecialAttrs.map((a) => `<span class="zzz-attr-chip" style="--attr-color: ${a.color}"><i></i>${a.name}</span>`).join("")}
                </div>
                <div class="prof-studio-grid prof-studio-grid--3 tabular">
                  ${unit.slots
                    .map(
                      (sl) => `<div class="prof-studio-slot">
                        <div class="prof-studio-slot-k"><span>${sl.k}</span></div>
                        <div class="prof-studio-slot-v">${sl.v}</div>
                        <div class="prof-studio-slot-sub">${sl.sub}</div>
                      </div>`
                    )
                    .join("")}
                </div>
                <div class="prof-selector" role="listbox" aria-label="Switch Wide Build Studio agent">
                  ${units
                    .map(
                      (u, idx) => `<button type="button" class="prof-sel-chip ${idx === sIdx ? "is-active" : ""}" style="--chip-accent: ${u.color}" data-spot-select="${idx}" role="option" aria-selected="${idx === sIdx}"><span class="prof-sel-dot" aria-hidden="true"></span><span>${u.shortName}</span></button>`
                    )
                    .join("")}
                </div>
              </div>`
            : `<div class="eg-cards eg-cards--2">
                <div class="eg-card" style="--eg-accent: var(--zzz-accent)">
                  <div class="eg-card-k">Shiyu Defense · Critical Node</div>
                  <div class="eg-card-v tabular">7 / 7 S-Rank</div>
                  <div class="eg-card-bar"><i style="width: 100%"></i></div>
                  <div class="eg-card-sub">Fastest clear 1m 42s · Resets in 8d</div>
                </div>
                <div class="eg-card" style="--eg-accent: #8be6f8">
                  <div class="eg-card-k">Deadly Assault</div>
                  <div class="eg-card-v tabular">9 / 9★ · 142,800 pts</div>
                  <div class="eg-card-bar"><i style="width: 100%"></i></div>
                  <div class="eg-card-sub">3 Bosses cleared · Top 2.4%</div>
                </div>
              </div>
              <div class="prof-foot">
                <span>Supports all <strong>Void Hunter special attributes &amp; Wind</strong> natively</span>
                <span>HoYoLAB live sync</span>
              </div>`
        }
      </div>`;
      if (sub === "summary") ledgerToWire = ledger;
    } else if (g === "wuwa") {
      const units = [
        {
          name: "Carlotta",
          role: "Glacio · Pistols",
          color: "#7eb5d6",
          headline: "The Last Dance R1 · Frosty Resolve (5pc) · 4-3-3-1-1",
          pips: { filled: 1, total: 6, label: "S1" },
          stats: [
            { k: "Crit Rate", v: "76.4%" },
            { k: "Crit DMG", v: "294.2%" },
            { k: "ATK", v: "2,284" },
            { k: "Skill DMG", v: "+46.2%" },
          ],
          slots: [
            { k: "4-Cost · Sentry Construct", v: "Crit Rate 22.0%", sub: "CR 8.1% · CD 18.6% · Skill 9.4%" },
            { k: "3-Cost · Glacio DMG", v: "Glacio 30.0%", sub: "CR 7.5% · CD 17.4% · ATK 8.6%" },
            { k: "3-Cost · Glacio DMG", v: "Glacio 30.0%", sub: "CR 6.9% · CD 19.8% · ER 9.2%" },
            { k: "1-Cost · ATK%", v: "ATK 18.0%", sub: "CR 8.7% · CD 16.2% · Skill 8.6%" },
            { k: "1-Cost · ATK%", v: "ATK 18.0%", sub: "CR 7.5% · CD 18.6% · ATK 7.9%" },
            { k: "Forte Skills · Lv. 90", v: "10 / 10 / 10", sub: "Resonance Skill, Forte & Lib Maxed" },
          ],
        },
        {
          name: "Shorekeeper",
          role: "Spectro · Rectifier",
          color: "#6db8ae",
          headline: "Stellar Symphony R1 · Rejuvenating Glow (5pc)",
          pips: { filled: 2, total: 6, label: "S2" },
          stats: [
            { k: "Energy Regen", v: "252.4%" },
            { k: "Max HP", v: "39,840" },
            { k: "Crit DMG", v: "218.0%" },
            { k: "S2 ATK Buff", v: "+40%" },
          ],
          slots: [
            { k: "4-Cost · Fallacy", v: "Healing 26.4%", sub: "ER 11.6% · HP 9.4% · CD 15.0%" },
            { k: "3-Cost · Energy Regen", v: "ER 32.0%", sub: "ER 10.0% · HP 8.6% · CD 17.4%" },
            { k: "3-Cost · Energy Regen", v: "ER 32.0%", sub: "ER 9.2% · HP 10.1% · CD 16.2%" },
            { k: "1-Cost · HP%", v: "HP 22.8%", sub: "ER 10.8% · CD 18.6% · HP 420" },
            { k: "1-Cost · HP%", v: "HP 22.8%", sub: "ER 9.2% · CD 15.0% · HP 390" },
            { k: "Forte Skills · Lv. 90", v: "6 / 10 / 10", sub: "Stellarealm Crit & S2 ATK active" },
          ],
        },
      ];
      const unit = units[sIdx] || units[0];
      html = `<div class="profile-panel-inner" style="--prof-accent: var(--wuwa-accent)">
        ${renderNamecardHeader({
          accent: "var(--wuwa-accent)",
          banner: "./assets/banner-wuwa.jpg",
          bannerPos: "50% 24%",
          avatar: "./assets/icon-wuwa.jpg",
          avatarCircle: true,
          name: "Rover",
          badge: "Union 80 · SOL3 8",
          uid: "500000001",
          meta: "Kuro Pass · Global PC",
          metrics: [
            { k: "Waveplates", v: "186 / 240", color: "var(--wuwa-accent)" },
            { k: "Solvent", v: "+120 / 480" },
            { k: "Activity", v: "100 / 100" },
            { k: "Convene", v: "58 / 80", color: "var(--gold)" },
          ],
        })}
        ${renderSubTabsHtml(
          [
            { id: "summary", label: "Summary" },
            { id: "studio", label: "Build Studio" },
            { id: "world", label: "World & BP" },
          ],
          sub
        )}
        ${
          sub === "summary"
            ? `${renderSpotlightSection({
                kicker: "Live Resonator Spotlight",
                banner: "./assets/banner-wuwa.jpg",
                bannerPos: "50% 26%",
                accent: "var(--wuwa-accent)",
                units,
                selectedIdx: sIdx,
                studioTabId: "studio",
              })}
              <div class="eg-cards eg-cards--2">
                <div class="eg-card" style="--eg-accent: var(--wuwa-accent)">
                  <div class="eg-card-k">Waveplates &amp; Crystal Solvent</div>
                  <div class="eg-card-v tabular">186 / 240</div>
                  <div class="eg-card-bar"><i style="width: 78%"></i></div>
                  <div class="eg-card-sub">+120 Crystal Solvent · Full in 5h 24m</div>
                </div>
                <div class="eg-card" style="--eg-accent: var(--gold)">
                  <div class="eg-card-k">Local Convene pity</div>
                  <div class="eg-card-v tabular">58 / 80 · Soft at 66</div>
                  <div class="eg-card-bar"><i style="width: 73%"></i></div>
                  <div class="eg-card-sub">Read from local history · Zero uploads</div>
                </div>
              </div>`
            : sub === "studio"
            ? `<div class="prof-studio">
                <div class="prof-studio-hero">
                  <div class="prof-studio-bg" aria-hidden="true"><img src="./assets/banner-wuwa.jpg" alt="" style="object-position: 50% 24%" /></div>
                  <div class="prof-studio-head">
                    <div>
                      <div class="prof-studio-title">${unit.name} · Echo &amp; Weapon Studio</div>
                      <div class="prof-studio-sub">${unit.headline}</div>
                    </div>
                    ${renderPipsHtml(unit.pips.filled, unit.pips.total, unit.color, unit.pips.label)}
                  </div>
                </div>
                <div class="prof-studio-grid prof-studio-grid--3 tabular">
                  ${unit.slots
                    .map(
                      (sl) => `<div class="prof-studio-slot">
                        <div class="prof-studio-slot-k"><span>${sl.k}</span></div>
                        <div class="prof-studio-slot-v">${sl.v}</div>
                        <div class="prof-studio-slot-sub">${sl.sub}</div>
                      </div>`
                    )
                    .join("")}
                </div>
                <div class="prof-selector" role="listbox" aria-label="Switch Resonator">
                  ${units
                    .map(
                      (u, idx) => `<button type="button" class="prof-sel-chip ${idx === sIdx ? "is-active" : ""}" style="--chip-accent: ${u.color}" data-spot-select="${idx}" role="option" aria-selected="${idx === sIdx}"><span class="prof-sel-dot" aria-hidden="true"></span><span>${u.name}</span></button>`
                    )
                    .join("")}
                </div>
              </div>`
            : `<div class="prof-list">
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
                    <div class="prof-row-sub">Live Kuro Pass progress · Strictly launcher-only</div>
                  </div>
                  <div class="prof-row-right tabular"><span class="prof-row-val">Synced</span></div>
                </div>
              </div>`
        }
      </div>`;
    } else if (g === "fgo") {
      const lineup =
        fgoDeckMode === "normal"
          ? [
              { cls: "All", name: "Koyanskaya (Light)", card: "Buster", color: "#d67d6b", np: "NP2", lv: "Lv. 90", ce: "Chaldea Teatime", skills: "10 / 10 / 10", append: "0 / 10 / 0", cc: "Crimson Spear · Da Vinci" },
              { cls: "Saber", name: "Muramasa", card: "Arts", color: "#6fa6d6", np: "NP3", lv: "Lv. 100", ce: "Black Grail (MLB)", skills: "10 / 10 / 10", append: "10 / 10 / 0", cc: "Art of Death · Magus" },
              { cls: "Archer", name: "Gilgamesh", card: "Buster", color: "#d67d6b", np: "NP2", lv: "Lv. 100", ce: "Cranking (MLB)", skills: "10 / 10 / 10", append: "0 / 10 / 0", cc: "Babylonia · White Vessel" },
              { cls: "Lancer", name: "Melusine", card: "Buster", color: "#d67d6b", np: "NP3", lv: "Lv. 110", ce: "Black Grail (MLB)", skills: "10 / 10 / 10", append: "10 / 10 / 0", cc: "Dragon Slayer · Fairy" },
              { cls: "Rider", name: "Habetrot", card: "Arts", color: "#6fa6d6", np: "NP5", lv: "Lv. 90", ce: "Bella Lisa (MLB)", skills: "10 / 10 / 10", append: "0 / 10 / 0", cc: "Bride's Blessing" },
              { cls: "Caster", name: "Altria Caster", card: "Arts", color: "#6fa6d6", np: "NP2", lv: "Lv. 100", ce: "Chaldea Teatime", skills: "10 / 10 / 10", append: "0 / 10 / 0", cc: "Lady of Avalon · Star" },
              { cls: "Assassin", name: "Kama", card: "Quick", color: "#74bfa9", np: "NP2", lv: "Lv. 100", ce: "Traces of Christmases", skills: "10 / 10 / 10", append: "0 / 10 / 0", cc: "Lover's Arrow" },
              { cls: "Berserker", name: "Morgan", card: "Buster", color: "#d67d6b", np: "NP3", lv: "Lv. 120", ce: "Kaleidoscope (MLB)", skills: "10 / 10 / 10", append: "10 / 10 / 10", cc: "Queen's Crown · Seal" },
              { cls: "Extra", name: "Oberon", card: "Buster", color: "#a696d6", np: "NP2", lv: "Lv. 90", ce: "Chaldea Lunchtime", skills: "10 / 10 / 10", append: "0 / 10 / 0", cc: "Blanca · Midsummer" },
            ]
          : [
              { cls: "All", name: "Arcueid", card: "Buster", color: "#d6b46a", np: "NP3", lv: "Lv. 110", ce: "Event Bonus (MLB)", skills: "10 / 10 / 10", append: "0 / 10 / 0", cc: "Millennium Castle" },
              { cls: "Saber", name: "Ibuki-Douji", card: "Buster", color: "#d67d6b", np: "NP2", lv: "Lv. 100", ce: "Event Drop +2", skills: "10 / 10 / 10", append: "0 / 10 / 0", cc: "Divine Blade" },
              { cls: "Archer", name: "Space Ishtar", card: "Arts", color: "#6fa6d6", np: "NP3", lv: "Lv. 100", ce: "Event Drop +2", skills: "10 / 10 / 10", append: "0 / 10 / 0", cc: "Ashtart" },
              { cls: "Lancer", name: "Percival", card: "Arts", color: "#6fa6d6", np: "NP5", lv: "Lv. 90", ce: "Event Drop +1", skills: "10 / 10 / 10", append: "0 / 10 / 0", cc: "Holy Lance" },
              { cls: "Rider", name: "Taigong Wang", card: "Quick", color: "#74bfa9", np: "NP2", lv: "Lv. 90", ce: "Event Drop +2", skills: "10 / 10 / 10", append: "0 / 10 / 0", cc: "Tactics Scroll" },
              { cls: "Caster", name: "Altria Caster", card: "Arts", color: "#6fa6d6", np: "NP2", lv: "Lv. 100", ce: "Event Bond +20%", skills: "10 / 10 / 10", append: "0 / 10 / 0", cc: "Lady of Avalon" },
              { cls: "Assassin", name: "Koyanskaya (Light)", card: "Buster", color: "#d67d6b", np: "NP2", lv: "Lv. 90", ce: "Event Drop +2", skills: "10 / 10 / 10", append: "0 / 10 / 0", cc: "Crimson Spear" },
              { cls: "Berserker", name: "Arjuna (Alter)", card: "Buster", color: "#d67d6b", np: "NP2", lv: "Lv. 100", ce: "Event Damage +200%", skills: "10 / 10 / 10", append: "0 / 10 / 0", cc: "Pashupata" },
              { cls: "Extra", name: "Skadi (Ruler)", card: "Quick", color: "#74bfa9", np: "NP1", lv: "Lv. 90", ce: "Event Bond +20%", skills: "10 / 10 / 10", append: "0 / 9 / 0", cc: "Rune of Ice" },
            ];
      const fgoIdx = Math.min(sIdx, lineup.length - 1);
      const svt = lineup[fgoIdx] || lineup[5];
      const deckBtn =
        sub === "lineup"
          ? `<button type="button" class="prof-pill-btn" id="prof-fgo-deck-btn" aria-pressed="${fgoDeckMode === "event"}"><span class="prof-pill-dot" aria-hidden="true"></span><span>${fgoDeckMode === "normal" ? "Normal deck" : "Event deck"}</span></button>`
          : "";

      html = `<div class="profile-panel-inner" style="--prof-accent: var(--fgo-accent)">
        ${renderNamecardHeader({
          accent: "var(--fgo-accent)",
          banner: "./assets/banner-fgo.jpg",
          bannerPos: "50% 42%",
          avatar: "./assets/icon-fgo.jpg",
          name: "Chaldea Master",
          badge: "Lv. 160 · Alpha",
          uid: "412,889,301",
          uidPrefix: "FC",
          meta: "Rayshift + Atlas · NA",
          metrics: [
            { k: "Slots", v: "9 / 9", color: "var(--fgo-accent)" },
            { k: "Decks", v: "3 Normal · 3 Ev" },
            { k: "Index", v: "410+ Svts" },
            { k: "Regions", v: "NA / JP / CN" },
          ],
        })}
        ${renderSubTabsHtml(
          [
            { id: "lineup", label: "9-Slot Lineup" },
            { id: "studio", label: "Saint Graph Studio" },
            { id: "events", label: "MaaFgo & Events" },
          ],
          sub,
          deckBtn
        )}
        ${
          sub === "lineup"
            ? `<div class="fgo-support-grid" role="listbox" aria-label="FGO 9-slot Support Lineup">
                ${lineup
                  .map(
                    (s, idx) => `<button type="button" class="fgo-slot-btn ${idx === fgoIdx ? "is-active" : ""}" style="--slot-accent: ${s.color}" data-spot-select="${idx}" role="option" aria-selected="${idx === fgoIdx}">
                      <div class="fgo-slot-cls"><span>${s.cls}</span><span class="tabular" style="color: ${s.color}">${s.np}</span></div>
                      <div class="fgo-slot-name">${s.name}</div>
                      <div class="fgo-slot-ce">${s.ce}</div>
                    </button>`
                  )
                  .join("")}
              </div>
              <div class="prof-foot">
                <span>Selected: <strong>${svt.name}</strong> (${svt.cls} · ${svt.skills})</span>
                <button type="button" class="btn-soft" data-open-studio="studio">Inspect Saint Graph</button>
              </div>`
            : sub === "studio"
            ? `<div class="prof-studio">
                <div class="prof-studio-hero">
                  <div class="prof-studio-bg" aria-hidden="true"><img src="./assets/banner-fgo.jpg" alt="" style="object-position: 50% 38%" /></div>
                  <div class="prof-studio-head">
                    <div>
                      <div class="prof-studio-title">${svt.name} · Saint Graph Studio</div>
                      <div class="prof-studio-sub">${svt.cls} · ${svt.lv} · ${svt.card} Noble Phantasm (${svt.np})</div>
                    </div>
                    <span class="dossier-badge tabular" style="color: ${svt.color}; background: color-mix(in srgb, ${svt.color} 15%, transparent)">${svt.card} · ${svt.np}</span>
                  </div>
                </div>
                <div class="prof-studio-grid tabular">
                  <div class="prof-studio-slot">
                    <div class="prof-studio-slot-k"><span>Active Skills</span><span>Maxed</span></div>
                    <div class="prof-studio-slot-v">${svt.skills}</div>
                    <div class="prof-studio-slot-sub">Synced from Rayshift Support List</div>
                  </div>
                  <div class="prof-studio-slot">
                    <div class="prof-studio-slot-k"><span>Append Skills</span><span>Mana Loading</span></div>
                    <div class="prof-studio-slot-v">${svt.append}</div>
                    <div class="prof-studio-slot-sub">Extra Attack · Mana Loading · Class</div>
                  </div>
                  <div class="prof-studio-slot">
                    <div class="prof-studio-slot-k"><span>Craft Essence</span><span>Equipped</span></div>
                    <div class="prof-studio-slot-v">${svt.ce}</div>
                    <div class="prof-studio-slot-sub">Resolved via Atlas Academy DB</div>
                  </div>
                  <div class="prof-studio-slot">
                    <div class="prof-studio-slot-k"><span>Command Codes</span><span>Engraved</span></div>
                    <div class="prof-studio-slot-v">${svt.cc}</div>
                    <div class="prof-studio-slot-sub">Full Saint Graph &amp; Ascension stage</div>
                  </div>
                </div>
              </div>`
            : `<div class="eg-cards eg-cards--2">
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
              </div>`
        }
      </div>`;
    } else if (g === "arknights") {
      const units = [
        {
          name: "Wis'adel",
          role: "Assistant · 6★ Sniper",
          color: "#d69b62",
          badge: "E2 Lv. 90",
          headline: "S3 Explosive Dawn M3 · Module Δ Lv. 3 · Potential 3",
          stats: [
            { k: "Elite", v: "E2 Lv. 90" },
            { k: "Mastery", v: "S2 M3 · S3 M3" },
            { k: "Module", v: "Stage 3" },
            { k: "Trust", v: "200%" },
          ],
          slots: [
            { k: "Skill 3 · Equipped", v: "Explosive Dawn (M3)", sub: "SP 50 · Massive splash burst + Revenant" },
            { k: "Module · Equipped", v: "Ancestral Relic Δ (Lv. 3)", sub: "ATK +105 · Fling splash DMG upgraded" },
            { k: "Outfit · Active", v: "E2 Promotion Art", sub: "Click cropped portrait for Full-Art Lightbox" },
            { k: "RIIC Specialty", v: "Training Room +60%", sub: "Sniper Mastery speed up" },
          ],
        },
        {
          name: "Logos",
          role: "Support · 6★ Caster",
          color: "#ab8fd6",
          badge: "E2 Lv. 90",
          headline: "S1 & S3 M3 · Module Δ Lv. 3 · Potential 2",
          stats: [
            { k: "Elite", v: "E2 Lv. 90" },
            { k: "Mastery", v: "S1 M3 · S3 M3" },
            { k: "Module", v: "Stage 3" },
            { k: "Trust", v: "200%" },
          ],
          slots: [
            { k: "Skill 3 · Equipped", v: "Extending Incantation (M3)", sub: "Multi-target Arts + Necrosis burst" },
            { k: "Module · Equipped", v: "Banshee Bone Pen Δ (Lv. 3)", sub: "Elemental Necrosis + RES shred" },
            { k: "Outfit · Active", v: "E2 Promotion Art", sub: "Click cropped portrait for Full-Art Lightbox" },
            { k: "RIIC Specialty", v: "Control Center", sub: "Morale preservation & Clue boost" },
          ],
        },
        {
          name: "Shu",
          role: "Support · 6★ Defender",
          color: "#82be90",
          badge: "E2 Lv. 90",
          headline: "S3 Transcendence M3 · Module X Lv. 3 · Potential 1",
          stats: [
            { k: "Elite", v: "E2 Lv. 90" },
            { k: "Mastery", v: "S1 M3 · S3 M3" },
            { k: "Module", v: "Stage 3" },
            { k: "Trust", v: "200%" },
          ],
          slots: [
            { k: "Skill 3 · Equipped", v: "Greening the Fields (M3)", sub: "Teleport loop + ATK & ASPD aura" },
            { k: "Module · Equipped", v: "Sown Tiles X (Lv. 3)", sub: "Enhanced healing & Sanctuary field" },
            { k: "Outfit · Active", v: "E2 Promotion Art", sub: "Click cropped portrait for Full-Art Lightbox" },
            { k: "RIIC Specialty", v: "Trading Post +35%", sub: "Sui sibling synergy" },
          ],
        },
      ];
      const unit = units[sIdx] || units[0];
      lightboxPayload = {
        title: `${unit.name} · Full Operator Artwork`,
        subtitle: `${unit.role} · ${unit.headline}`,
        src: "./assets/banner-arknights.jpg",
        pos: "50% 24%",
      };

      html = `<div class="profile-panel-inner" style="--prof-accent: var(--ak-prts)">
        ${renderNamecardHeader({
          accent: "var(--ak-prts)",
          banner: "./assets/banner-arknights.jpg",
          bannerPos: "50% 24%",
          avatar: "./assets/icon-arknights.jpg",
          name: "Doctor",
          badge: "Lv. 120",
          uid: "10000001",
          meta: "SKPort · Global",
          metrics: [
            { k: "Operators", v: "248" },
            { k: "Elite 2", v: "94", color: "var(--ak-prts)" },
            { k: "Outfits", v: "68" },
            { k: "Depot", v: "412 items" },
          ],
        })}
        ${renderSubTabsHtml(
          [
            { id: "summary", label: "Summary" },
            { id: "studio", label: "Artbook Studio" },
            { id: "base", label: "Recruitment & RIIC" },
          ],
          sub
        )}
        ${
          sub === "summary"
            ? `${renderSpotlightSection({
                kicker: "Live Assistant Spotlight",
                banner: "./assets/banner-arknights.jpg",
                bannerPos: "50% 26%",
                accent: "var(--ak-prts)",
                units,
                selectedIdx: sIdx,
                studioTabId: "studio",
                studioBtnLabel: "Open Artbook Studio",
              })}
              <div class="prof-foot">
                <span>Cropped portrait + <strong>Full-Art Lightbox</strong>, resolved skins &amp; searchable Depot</span>
                <span>SKPort live sync</span>
              </div>`
            : sub === "studio"
            ? `<div class="prof-studio">
                <div class="ak-studio-split">
                  <button type="button" class="ak-crop-btn" id="ak-lightbox-trigger" title="Open Full-Art Lightbox">
                    <img src="./assets/banner-arknights.jpg" alt="${unit.name} cropped portrait" />
                    <span class="ak-crop-badge">View full art</span>
                  </button>
                  <div class="prof-studio-grid tabular" style="border-bottom: 0">
                    ${unit.slots
                      .map(
                        (sl) => `<div class="prof-studio-slot">
                          <div class="prof-studio-slot-k"><span>${sl.k}</span></div>
                          <div class="prof-studio-slot-v">${sl.v}</div>
                          <div class="prof-studio-slot-sub">${sl.sub}</div>
                        </div>`
                      )
                      .join("")}
                  </div>
                </div>
                <div class="prof-selector" role="listbox" aria-label="Switch Operator">
                  ${units
                    .map(
                      (u, idx) => `<button type="button" class="prof-sel-chip ${idx === sIdx ? "is-active" : ""}" style="--chip-accent: ${u.color}" data-spot-select="${idx}" role="option" aria-selected="${idx === sIdx}"><span class="prof-sel-dot" aria-hidden="true"></span><span>${u.name}</span></button>`
                    )
                    .join("")}
                </div>
              </div>`
            : `<div class="prof-recruit-grid" aria-label="4-slot Public Recruitment timers">
                <div class="prof-recruit-slot is-top-slot">
                  <div class="prof-recruit-top"><span class="prof-recruit-slot-id">Slot 1</span><span class="prof-recruit-time tabular">4h 12m</span></div>
                  <div class="prof-tag-chips"><span class="prof-tag-chip is-top">Top Operator</span><span class="prof-tag-chip">Vanguard</span></div>
                </div>
                <div class="prof-recruit-slot is-senior-slot">
                  <div class="prof-recruit-top"><span class="prof-recruit-slot-id">Slot 2</span><span class="prof-recruit-time tabular">8h 41m</span></div>
                  <div class="prof-tag-chips"><span class="prof-tag-chip is-senior">Senior Operator</span><span class="prof-tag-chip">Crowd-Control</span></div>
                </div>
                <div class="prof-recruit-slot">
                  <div class="prof-recruit-top"><span class="prof-recruit-slot-id">Slot 3</span><span class="prof-recruit-time tabular">1h 05m</span></div>
                  <div class="prof-tag-chips"><span class="prof-tag-chip is-rare">Fast-Redeploy</span><span class="prof-tag-chip">Specialist</span></div>
                </div>
                <div class="prof-recruit-slot">
                  <div class="prof-recruit-top"><span class="prof-recruit-slot-id">Slot 4</span><span class="prof-recruit-time is-ready">Ready to hire</span></div>
                  <div class="prof-tag-chips"><span class="prof-tag-chip is-rare">Robot</span><span class="prof-tag-chip">Healing</span></div>
                </div>
              </div>
              <div class="prof-list">
                <div class="prof-row">
                  <div class="prof-row-main">
                    <div class="prof-row-title"><span>RIIC Base · Drones &amp; Mastery Training</span></div>
                    <div class="prof-row-sub">Training Room · Wis'adel S3 to M3 (6h 14m) · Dorms rested</div>
                  </div>
                  <div class="prof-row-right tabular" style="color: var(--sage)">184 / 200</div>
                </div>
              </div>`
        }
      </div>`;
    } else if (g === "nikke") {
      const isPinned = nikkeSquadMode === "pinned";
      const units = isPinned
        ? [
            {
              name: "Cinderella",
              role: "Pilgrim · Burst III · Electric",
              color: "#b496d6",
              badge: "118,420 CP",
              headline: "Glass Princess · 4/4 Overload · Skills 10/10/10 · Bastion Lv. 11",
              stats: [
                { k: "Combat Power", v: "118,420" },
                { k: "Overload", v: "4 / 4 T10" },
                { k: "Elem DMG", v: "+84.6%" },
                { k: "ATK", v: "+38.2%" },
              ],
              overload: [
                { slot: "Head", lv: "OL Lv. 5", lines: [{ t: "Elem DMG +23.4%", black: true }, { t: "ATK +11.8%", black: false }, { t: "Max Ammo +68.9%", black: false }] },
                { slot: "Torso", lv: "OL Lv. 5", lines: [{ t: "Elem DMG +21.1%", black: true }, { t: "Crit Rate +9.2%", black: false }, { t: "ATK +9.7%", black: false }] },
                { slot: "Arms", lv: "OL Lv. 5", lines: [{ t: "Elem DMG +19.8%", black: false }, { t: "ATK +12.5%", black: true }, { t: "Charge Speed +4.9%", black: false }] },
                { slot: "Legs", lv: "OL Lv. 5", lines: [{ t: "Elem DMG +20.3%", black: false }, { t: "Max Ammo +60.7%", black: false }, { t: "Crit DMG +16.4%", black: false }] },
              ],
            },
            {
              name: "Rapi: Red Hood",
              role: "Elysion · Burst I / III · Fire",
              color: "#7e97b8",
              badge: "115,610 CP",
              headline: "Red Flavor · 4/4 Overload · Skills 10/10/10 · Resilience Lv. 10",
              stats: [
                { k: "Combat Power", v: "115,610" },
                { k: "Overload", v: "4 / 4 T10" },
                { k: "Elem DMG", v: "+79.2%" },
                { k: "ATK", v: "+41.5%" },
              ],
              overload: [
                { slot: "Head", lv: "OL Lv. 5", lines: [{ t: "ATK +13.2%", black: true }, { t: "Elem DMG +20.4%", black: false }, { t: "Max Ammo +64.8%", black: false }] },
                { slot: "Torso", lv: "OL Lv. 5", lines: [{ t: "Elem DMG +22.9%", black: true }, { t: "ATK +10.4%", black: false }, { t: "Crit Rate +7.9%", black: false }] },
                { slot: "Arms", lv: "OL Lv. 5", lines: [{ t: "ATK +11.8%", black: false }, { t: "Elem DMG +18.3%", black: false }, { t: "Hit Rate +11.1%", black: false }] },
                { slot: "Legs", lv: "OL Lv. 5", lines: [{ t: "Elem DMG +17.6%", black: false }, { t: "ATK +6.1%", black: false }, { t: "Max Ammo +56.6%", black: false }] },
              ],
            },
            {
              name: "Crown",
              role: "Pilgrim · Burst II · Iron",
              color: "#d6b46a",
              badge: "112,950 CP",
              headline: "Naked King · 4/4 Overload · Skills 10/10/10 · Bastion Lv. 11",
              stats: [
                { k: "Combat Power", v: "112,950" },
                { k: "Overload", v: "4 / 4 T10" },
                { k: "Max Ammo", v: "+192%" },
                { k: "ATK", v: "+32.4%" },
              ],
              overload: [
                { slot: "Head", lv: "OL Lv. 5", lines: [{ t: "Max Ammo +73.0%", black: true }, { t: "ATK +11.1%", black: false }, { t: "Elem DMG +15.2%", black: false }] },
                { slot: "Torso", lv: "OL Lv. 5", lines: [{ t: "Max Ammo +64.8%", black: false }, { t: "ATK +10.4%", black: false }, { t: "DEF +9.7%", black: false }] },
                { slot: "Arms", lv: "OL Lv. 5", lines: [{ t: "Max Ammo +54.2%", black: false }, { t: "ATK +10.9%", black: false }, { t: "Hit Rate +9.2%", black: false }] },
                { slot: "Legs", lv: "OL Lv. 5", lines: [{ t: "Elem DMG +19.1%", black: false }, { t: "Crit DMG +15.0%", black: false }, { t: "Charge DMG +8.2%", black: false }] },
              ],
            },
          ]
        : [
            {
              name: "Red Hood",
              role: "Pilgrim · Burst I/II/III · Iron",
              color: "#e07589",
              badge: "124,880 CP",
              headline: "Nonsense Red · 4/4 Overload · Core +7 · Skills 10/10/10",
              stats: [
                { k: "Combat Power", v: "124,880" },
                { k: "Overload", v: "4 / 4 T10" },
                { k: "Elem DMG", v: "+88.4%" },
                { k: "ATK", v: "+46.1%" },
              ],
              overload: [
                { slot: "Head", lv: "OL Lv. 5", lines: [{ t: "Elem DMG +24.8%", black: true }, { t: "ATK +13.2%", black: true }, { t: "Charge SPD +5.5%", black: false }] },
                { slot: "Torso", lv: "OL Lv. 5", lines: [{ t: "Elem DMG +22.1%", black: true }, { t: "ATK +11.8%", black: false }, { t: "Max Ammo +60.7%", black: false }] },
                { slot: "Arms", lv: "OL Lv. 5", lines: [{ t: "ATK +12.5%", black: true }, { t: "Elem DMG +21.3%", black: false }, { t: "Charge DMG +11.1%", black: false }] },
                { slot: "Legs", lv: "OL Lv. 5", lines: [{ t: "Elem DMG +20.2%", black: false }, { t: "ATK +8.6%", black: false }, { t: "Charge SPD +4.9%", black: false }] },
              ],
            },
            {
              name: "Scarlet: Black Shadow",
              shortName: "Scarlet: BS",
              role: "Pilgrim · Burst III · Wind",
              color: "#b496d6",
              badge: "121,340 CP",
              headline: "Longing Flower · 4/4 Overload · Skills 10/7/10",
              stats: [
                { k: "Combat Power", v: "121,340" },
                { k: "Overload", v: "4 / 4 T10" },
                { k: "Elem DMG", v: "+85.2%" },
                { k: "Charge SPD", v: "+14.4%" },
              ],
              overload: [
                { slot: "Head", lv: "OL Lv. 5", lines: [{ t: "Elem DMG +23.4%", black: true }, { t: "ATK +11.8%", black: false }, { t: "Charge SPD +4.9%", black: false }] },
                { slot: "Torso", lv: "OL Lv. 5", lines: [{ t: "Elem DMG +21.8%", black: true }, { t: "Max Ammo +68.9%", black: false }, { t: "ATK +9.7%", black: false }] },
                { slot: "Arms", lv: "OL Lv. 5", lines: [{ t: "Elem DMG +20.4%", black: false }, { t: "Charge SPD +4.9%", black: false }, { t: "ATK +10.4%", black: false }] },
                { slot: "Legs", lv: "OL Lv. 5", lines: [{ t: "Elem DMG +19.6%", black: false }, { t: "Charge SPD +4.6%", black: false }, { t: "Max Ammo +56.6%", black: false }] },
              ],
            },
          ];
      const nIdx = Math.min(sIdx, units.length - 1);
      const unit = units[nIdx] || units[0];
      const modeBtn = `<button type="button" class="prof-pill-btn" id="prof-nikke-mode-btn" aria-pressed="${!isPinned}"><span class="prof-pill-dot" aria-hidden="true"></span><span>${isPinned ? "Pinned squad" : "Top 5 CP"}</span></button>`;

      html = `<div class="profile-panel-inner" style="--prof-accent: var(--nikke-accent)">
        ${renderNamecardHeader({
          accent: "var(--nikke-accent)",
          banner: "./assets/banner-nikke.jpg",
          bannerPos: "50% 24%",
          avatar: "./assets/icon-nikke.jpg",
          name: "Commander",
          badge: "Sync Lv. 342",
          uid: "00000001",
          meta: `BlaBlaLink · ${isPinned ? "584,920 CP" : "608,440 CP"}`,
          metrics: [
            { k: "Gems", v: "42.8K", color: "#cf889f" },
            { k: "Vouchers", v: "45", color: "var(--gold)" },
            { k: "Mileage", v: "185", color: "var(--gold)" },
            { k: "Core Dust", v: "64.2K" },
          ],
        })}
        ${renderSubTabsHtml(
          [
            { id: "summary", label: "Summary" },
            { id: "studio", label: "Build Studio" },
            { id: "outpost", label: "Outpost & Sim" },
          ],
          sub,
          modeBtn
        )}
        ${
          sub === "summary"
            ? `${renderSpotlightSection({
                kicker: isPinned ? "Pinned Squad Spotlight" : "Top 5 CP Spotlight",
                banner: "./assets/banner-nikke.jpg",
                bannerPos: "50% 24%",
                accent: "var(--nikke-accent)",
                units,
                selectedIdx: nIdx,
                studioTabId: "studio",
                studioBtnLabel: "Open Overload Studio",
              })}
              <div class="prof-foot">
                <span>Full-height standing art + <strong>2x2 Overload Gear matrix</strong> with black-line highlights</span>
                <span>BlaBlaLink sync</span>
              </div>`
            : sub === "studio"
            ? `<div class="prof-studio">
                <div class="nikke-studio-split">
                  <div class="nikke-standing-stage">
                    <img src="./assets/banner-nikke.jpg" alt="${unit.name} standing art stage" />
                    <div class="nikke-standing-caption">
                      <div class="prof-studio-title">${unit.name}</div>
                      <div class="prof-studio-sub">${unit.role}</div>
                      <div class="prof-studio-sub tabular" style="color: var(--nikke-accent); font-weight: 600">${unit.badge}</div>
                    </div>
                  </div>
                  <div class="nikke-ol-grid tabular" aria-label="2x2 Overload Gear matrix">
                    ${unit.overload
                      .map(
                        (ol) => `<div class="nikke-ol-card">
                          <div class="nikke-ol-head"><span>${ol.slot}</span><span class="nikke-ol-tag">${ol.lv}</span></div>
                          ${ol.lines.map((ln) => `<div class="nikke-ol-line ${ln.black ? "is-blackline" : ""}">${ln.t}</div>`).join("")}
                        </div>`
                      )
                      .join("")}
                  </div>
                </div>
                <div class="prof-selector" role="listbox" aria-label="Switch NIKKE Build Studio">
                  ${units
                    .map(
                      (u, idx) => `<button type="button" class="prof-sel-chip ${idx === nIdx ? "is-active" : ""}" style="--chip-accent: ${u.color}" data-spot-select="${idx}" role="option" aria-selected="${idx === nIdx}"><span class="prof-sel-dot" aria-hidden="true"></span><span>${u.shortName || u.name}</span></button>`
                    )
                    .join("")}
                </div>
              </div>`
            : `<div class="eg-cards eg-cards--2">
                <div class="eg-card" style="--eg-accent: var(--nikke-accent)">
                  <div class="eg-card-k">Sim Room Overclock</div>
                  <div class="eg-card-v tabular">Ratio 25</div>
                  <div class="eg-card-bar"><i style="width: 100%"></i></div>
                  <div class="eg-card-sub">Outpost Defense Lv. 286 · 14.2M Credits</div>
                </div>
                <div class="eg-card" style="--eg-accent: #b496d6">
                  <div class="eg-card-k">Recycling Rooms</div>
                  <div class="eg-card-v tabular">All 5 Manufacturers</div>
                  <div class="eg-card-bar"><i style="width: 92%"></i></div>
                  <div class="eg-card-sub">Elysion · Missilis · Tetra · Pilgrim · Abnormal</div>
                </div>
              </div>`
        }
      </div>`;
    } else if (g === "endfield") {
      const units = [
        {
          name: "Perlica",
          role: "Field Squad · Caster",
          color: "#cfc96c",
          badge: "Lv. 80",
          headline: "Arc Staff Protocol · Arts Mastery Lv. 9 · Valley IV Vanguard",
          stats: [
            { k: "Level", v: "Lv. 80" },
            { k: "Role", v: "Caster" },
            { k: "Weapon", v: "Lv. 80" },
            { k: "Potency", v: "P2" },
          ],
          slots: [
            { k: "Weapon · Signature", v: "Protocol Arc Staff", sub: "Lv. 80 · Electric Arts +24%" },
            { k: "Gear Set · 3pc", v: "Aether Conductive", sub: "Arts Intensity +18% · Skill Haste" },
            { k: "Combat Skills", v: "9 / 9 / 8", sub: "Combo Trigger · Chain Lightning" },
            { k: "Dijiang Assignment", v: "Control Nexus", sub: "Factory efficiency +15%" },
          ],
        },
        {
          name: "Chen Qianyu",
          role: "Field Squad · Guard",
          color: "#d67d6b",
          badge: "Lv. 80",
          headline: "Crimson Edge · Physical Break · Lv. 80",
          stats: [
            { k: "Level", v: "Lv. 80" },
            { k: "Role", v: "Guard" },
            { k: "Weapon", v: "Lv. 80" },
            { k: "Potency", v: "P3" },
          ],
          slots: [
            { k: "Weapon · Equipped", v: "Redblade Protocol", sub: "Lv. 80 · Stagger DMG +22%" },
            { k: "Gear Set · 3pc", v: "Frontier Vanguard", sub: "Physical ATK +20% · Crit +12%" },
            { k: "Combat Skills", v: "9 / 8 / 9", sub: "Rapid Slash · Break Finisher" },
            { k: "Dijiang Assignment", v: "Control Nexus", sub: "Squad dispatch ready" },
          ],
        },
        {
          name: "Ember",
          role: "Field Squad · Defender",
          color: "#e08e52",
          badge: "Lv. 80",
          headline: "Aegis Greatsword · Heat Shield · Lv. 80",
          stats: [
            { k: "Level", v: "Lv. 80" },
            { k: "Role", v: "Defender" },
            { k: "Weapon", v: "Lv. 80" },
            { k: "Potency", v: "P1" },
          ],
          slots: [
            { k: "Weapon · Equipped", v: "Bastion Claymore", sub: "Lv. 80 · Shield Strength +26%" },
            { k: "Gear Set · 3pc", v: "Talos Bulwark", sub: "DEF +24% · Team Barrier" },
            { k: "Combat Skills", v: "8 / 9 / 8", sub: "Guard Counter · Flame Aegis" },
            { k: "Dijiang Assignment", v: "Control Nexus", sub: "Base defense active" },
          ],
        },
      ];
      const unit = units[sIdx] || units[0];
      html = `<div class="profile-panel-inner" style="--prof-accent: var(--ef-ochre)">
        ${renderNamecardHeader({
          accent: "var(--ef-ochre)",
          banner: "./assets/banner-endfield.jpg",
          bannerPos: "50% 24%",
          avatar: "./assets/icon-endfield.jpg",
          name: "Endministrator",
          badge: "Auth Lv. 60",
          uid: "10000001",
          meta: "World Lv. 6 · SKPort",
          metrics: [
            { k: "Operators", v: "22" },
            { k: "Valley IV", v: "94%", color: "var(--sage)" },
            { k: "Wuling", v: "81%" },
            { k: "Check-in", v: "28d" },
          ],
        })}
        ${renderSubTabsHtml(
          [
            { id: "summary", label: "Summary" },
            { id: "studio", label: "Build Studio" },
            { id: "dijiang", label: "Dijiang & Zones" },
          ],
          sub
        )}
        ${
          sub === "summary"
            ? `${renderSpotlightSection({
                kicker: "Live Field Squad Spotlight",
                banner: "./assets/banner-endfield.jpg",
                bannerPos: "50% 28%",
                accent: "var(--ef-ochre)",
                units,
                selectedIdx: sIdx,
                studioTabId: "studio",
              })}
              <div class="prof-foot tabular">
                <span><strong>Valley IV</strong> · 142/150 Chests · 28/30 Puzzles · 12/12 Blackboxes</span>
                <span>SKPort live sync</span>
              </div>`
            : sub === "studio"
            ? `<div class="prof-studio">
                <div class="prof-studio-hero">
                  <div class="prof-studio-bg" aria-hidden="true"><img src="./assets/banner-endfield.jpg" alt="" style="object-position: 50% 28%" /></div>
                  <div class="prof-studio-head">
                    <div>
                      <div class="prof-studio-title">${unit.name} · Operator Build Studio</div>
                      <div class="prof-studio-sub">${unit.headline}</div>
                    </div>
                    <span class="dossier-badge tabular">${unit.badge}</span>
                  </div>
                </div>
                <div class="prof-studio-grid tabular">
                  ${unit.slots
                    .map(
                      (sl) => `<div class="prof-studio-slot">
                        <div class="prof-studio-slot-k"><span>${sl.k}</span></div>
                        <div class="prof-studio-slot-v">${sl.v}</div>
                        <div class="prof-studio-slot-sub">${sl.sub}</div>
                      </div>`
                    )
                    .join("")}
                </div>
                <div class="prof-selector" role="listbox" aria-label="Switch Endfield Operator">
                  ${units
                    .map(
                      (u, idx) => `<button type="button" class="prof-sel-chip ${idx === sIdx ? "is-active" : ""}" style="--chip-accent: ${u.color}" data-spot-select="${idx}" role="option" aria-selected="${idx === sIdx}"><span class="prof-sel-dot" aria-hidden="true"></span><span>${u.name}</span></button>`
                    )
                    .join("")}
                </div>
              </div>`
            : `<div class="prof-list">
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
              </div>`
        }
      </div>`;
    } else {
      // Morimens
      const units = [
        {
          name: "Tawil",
          role: "Chaos · Awakener",
          color: "#d6b46a",
          headline: "Wheel of Destiny · Lv. 80 · Covenant +12",
          pips: { filled: 3, total: 4, label: "E3" },
          stats: [
            { k: "Enlightenment", v: "E3" },
            { k: "Realm", v: "Chaos" },
            { k: "Wheel", v: "+12 Max" },
            { k: "Level", v: "Lv. 80" },
          ],
          slots: [
            { k: "Wheel of Destiny", v: "Endless Cycle +12", sub: "Keyflare Regen +24% · Crit DMG" },
            { k: "Covenant · 4pc", v: "Rite of Chaos", sub: "Aliemus Gain +18% · Strike DMG" },
            { k: "Enlightenment", v: "E3 Unlocked", sub: "Rotated diamond progression pips" },
            { k: "D-Zone Clear", v: "Wave 5 · Alert IV", sub: "Archived in Keeper dossier" },
          ],
        },
        {
          name: "Thais",
          role: "Caro · Awakener",
          color: "#cf7d84",
          headline: "Covenant +12 · Lv. 80 · Embryo Fusion",
          pips: { filled: 2, total: 4, label: "E2" },
          stats: [
            { k: "Enlightenment", v: "E2" },
            { k: "Realm", v: "Caro" },
            { k: "Wheel", v: "+12 Max" },
            { k: "Level", v: "Lv. 80" },
          ],
          slots: [
            { k: "Wheel of Destiny", v: "Crimson Cradle +12", sub: "Embryo Generation · Max HP" },
            { k: "Covenant · 4pc", v: "Flesh & Covenant", sub: "Card Copy + Crit Rate buff" },
            { k: "Enlightenment", v: "E2 Unlocked", sub: "Rotated diamond progression pips" },
            { k: "Phantasmal Dive", v: "42,800 pts", sub: "Top Caro support setup" },
          ],
        },
        {
          name: "Tulu",
          role: "Aequor · Awakener",
          color: "#75a3cf",
          headline: "Abyssal Pact · Lv. 80 · Tentacle Swarm",
          pips: { filled: 2, total: 4, label: "E2" },
          stats: [
            { k: "Enlightenment", v: "E2" },
            { k: "Realm", v: "Aequor" },
            { k: "Wheel", v: "+12 Max" },
            { k: "Level", v: "Lv. 80" },
          ],
          slots: [
            { k: "Wheel of Destiny", v: "Abyssal Pact +12", sub: "Tentacle DMG +32% · Shield" },
            { k: "Covenant · 4pc", v: "Deep Tide", sub: "Aequor resonance & Aliemus" },
            { k: "Enlightenment", v: "E2 Unlocked", sub: "Rotated diamond progression pips" },
            { k: "D-Zone Clear", v: "Wave 5 · Alert IV", sub: "Archived via Eremora UID" },
          ],
        },
      ];
      const unit = units[sIdx] || units[0];
      html = `<div class="profile-panel-inner" style="--prof-accent: var(--teal)">
        ${renderNamecardHeader({
          accent: "var(--teal)",
          banner: "./assets/banner-morimens.jpg",
          bannerPos: "62% 24%",
          avatar: "./assets/icon-morimens.jpg",
          avatarCircle: true,
          name: "Keeper",
          badge: "Lv. 65",
          uid: "100000001",
          meta: "Eremora UID · No login",
          metrics: [
            { k: "Collection", v: "48" },
            { k: "Likes", v: "312" },
            { k: "Assists", v: "84" },
            { k: "D-Zone", v: "Wave 5", color: "var(--gold)" },
          ],
        })}
        ${renderSubTabsHtml(
          [
            { id: "summary", label: "Summary" },
            { id: "studio", label: "Build Studio" },
            { id: "cycles", label: "D-Zone & Dive" },
          ],
          sub
        )}
        ${
          sub === "summary"
            ? `${renderSpotlightSection({
                kicker: "Live Awakener Spotlight",
                banner: "./assets/banner-morimens.jpg",
                bannerPos: "62% 26%",
                accent: "var(--teal)",
                units,
                selectedIdx: sIdx,
                studioTabId: "studio",
              })}
              <div class="prof-foot">
                <span>Keeper dossier fetched via <strong>Eremora UID</strong> · No account login required</span>
                <span>Steam integrated</span>
              </div>`
            : sub === "studio"
            ? `<div class="prof-studio">
                <div class="prof-studio-hero">
                  <div class="prof-studio-bg" aria-hidden="true"><img src="./assets/banner-morimens.jpg" alt="" style="object-position: 62% 26%" /></div>
                  <div class="prof-studio-head">
                    <div>
                      <div class="prof-studio-title">${unit.name} · Awakener Build Studio</div>
                      <div class="prof-studio-sub">${unit.headline}</div>
                    </div>
                    ${renderPipsHtml(unit.pips.filled, unit.pips.total, unit.color, unit.pips.label)}
                  </div>
                </div>
                <div class="prof-studio-grid tabular">
                  ${unit.slots
                    .map(
                      (sl) => `<div class="prof-studio-slot">
                        <div class="prof-studio-slot-k"><span>${sl.k}</span></div>
                        <div class="prof-studio-slot-v">${sl.v}</div>
                        <div class="prof-studio-slot-sub">${sl.sub}</div>
                      </div>`
                    )
                    .join("")}
                </div>
                <div class="prof-selector" role="listbox" aria-label="Switch Awakener">
                  ${units
                    .map(
                      (u, idx) => `<button type="button" class="prof-sel-chip ${idx === sIdx ? "is-active" : ""}" style="--chip-accent: ${u.color}" data-spot-select="${idx}" role="option" aria-selected="${idx === sIdx}"><span class="prof-sel-dot" aria-hidden="true"></span><span>${u.name}</span></button>`
                    )
                    .join("")}
                </div>
              </div>`
            : `<div class="eg-cards eg-cards--2">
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
              </div>`
        }
      </div>`;
    }

    // Capture previous sub-tab underline position so switching sub-tabs glides cleanly
    const prevInk = document.getElementById("prof-subtab-ink");
    const prevInkState =
      prevInk && prevInk.style.width
        ? { width: prevInk.style.width, transform: prevInk.style.transform }
        : null;

    profilePanelEl.innerHTML = html;
    wireCopyUidButtons(profilePanelEl);
    if (prevInkState && !prefersReducedMotion) {
      const nextInk = document.getElementById("prof-subtab-ink");
      if (nextInk) {
        nextInk.style.transition = "none";
        nextInk.style.width = prevInkState.width;
        nextInk.style.transform = prevInkState.transform;
        nextInk.getBoundingClientRect();
        nextInk.style.transition = "";
      }
      positionSubTabInk(false);
    } else {
      positionSubTabInk(true);
    }

    // Wire gliding underline sub-tabs
    profilePanelEl.querySelectorAll("[data-prof-subtab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextSub = btn.getAttribute("data-prof-subtab");
        if (!nextSub || nextSub === activeSubTabs[g]) return;
        activeSubTabs[g] = nextSub;
        renderProfilePanel();
        profilePanelEl.querySelector(`[data-prof-subtab="${nextSub}"]`)?.focus();
      });
    });

    // Wire Live Character Spotlight & Build Studio selectors (hollow focus ring)
    profilePanelEl.querySelectorAll("[data-spot-select]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextIdx = Number(btn.getAttribute("data-spot-select"));
        if (Number.isNaN(nextIdx) || nextIdx === activeSpotIdx[g]) return;
        activeSpotIdx[g] = nextIdx;
        renderProfilePanel();
        profilePanelEl.querySelector(`[data-spot-select="${nextIdx}"]`)?.focus();
      });
    });

    // Wire "Open Build Studio" CTA from Live Spotlight / 9-Slot Lineup
    profilePanelEl.querySelectorAll("[data-open-studio]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetTab = btn.getAttribute("data-open-studio") || "studio";
        activeSubTabs[g] = targetTab;
        renderProfilePanel();
      });
    });

    // Wire game-specific toggles & Lightbox
    document.getElementById("prof-hoyo-cycle-btn")?.addEventListener("click", () => {
      hoyoCycleMode = hoyoCycleMode === "current" ? "previous" : "current";
      renderProfilePanel();
      document.getElementById("prof-hoyo-cycle-btn")?.focus();
    });
    document.getElementById("prof-nikke-mode-btn")?.addEventListener("click", () => {
      nikkeSquadMode = nikkeSquadMode === "pinned" ? "top5" : "pinned";
      activeSpotIdx.nikke = 0;
      renderProfilePanel();
      document.getElementById("prof-nikke-mode-btn")?.focus();
    });
    document.getElementById("prof-fgo-deck-btn")?.addEventListener("click", () => {
      fgoDeckMode = fgoDeckMode === "normal" ? "event" : "normal";
      renderProfilePanel();
      document.getElementById("prof-fgo-deck-btn")?.focus();
    });
    if (lightboxPayload) {
      document.getElementById("ak-lightbox-trigger")?.addEventListener("click", () => {
        openProfileLightbox(lightboxPayload);
      });
    }
    if (ledgerToWire) {
      wireLedLedger(ledgerToWire);
    }
  }

  profileTabs.forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = btn.getAttribute("data-profile-game") || "genshin";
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
  window.addEventListener("resize", () => positionSubTabInk(true), { passive: true });
  renderProfilePanel();

  /* ========================================================================
     8A-2. NATIVE MULTI-GAME UPDATER, VERIFY & REPAIR & PERSISTENT DOWNLOADS
     ======================================================================== */
  const featuresSectionEl = document.getElementById("features");
  let featuresInView = true;
  if ("IntersectionObserver" in window && featuresSectionEl) {
    new IntersectionObserver(
      (entries) => {
        featuresInView = Boolean(entries[0]?.isIntersecting);
      },
      { threshold: 0.02 }
    ).observe(featuresSectionEl);
  }

  const UPDATER_ENGINES = [
    {
      name: "Genshin · Star Rail · ZZZ",
      icon: "./assets/icon-genshin.jpg",
      engine: "Built-in updates · Pre-Download, voiceover packs & file repair",
      state: "Pre-DL ready",
      cls: "is-predl",
    },
    {
      name: "Wuthering Waves",
      icon: "./assets/icon-wuwa.jpg",
      engine: "Built-in updates · Fast background downloads & file check",
      state: "Up to date",
      cls: "is-ready",
    },
    {
      name: "Arknights: Endfield",
      icon: "./assets/icon-endfield.jpg",
      engine: "Built-in updates · Smart patches & file repair",
      state: "Up to date",
      cls: "is-ready",
    },
    {
      name: "Morimens",
      icon: "./assets/icon-morimens.jpg",
      engine: "Steam integration · Direct launch & update check",
      state: "Synced",
      cls: "is-ready",
    },
  ];

  const paneUpdaterEngines = document.getElementById("pane-updater-engines");
  const paneUpdaterTray = document.getElementById("pane-updater-tray");
  const updEngineListEl = document.getElementById("upd-engine-list");
  const updPreDailySw = document.getElementById("upd-predaily-sw");
  const updPreDailySub = document.getElementById("upd-predaily-sub");
  const updVerifyBtn = document.getElementById("upd-verify-btn");
  const updVerifyStatus = document.getElementById("upd-verify-status");
  const updVerifyPctEl = document.getElementById("upd-verify-pct");
  const updVerifyReel = createDigitReel(updVerifyPctEl, "100");

  let preDailyUpdateOn = true;
  let verifyTimer = null;
  let verifyProgress = 100;

  if (updEngineListEl) {
    updEngineListEl.innerHTML = UPDATER_ENGINES.map(
      (u) => `
      <div class="upd-row">
        <img src="${u.icon}" alt="" class="upd-icon" />
        <div class="upd-mid">
          <div class="upd-name">${u.name}</div>
          <div class="upd-engine">${u.engine}</div>
        </div>
        <span class="upd-state ${u.cls}">${u.state}</span>
      </div>
    `
    ).join("");
  }

  updPreDailySw?.addEventListener("click", () => {
    preDailyUpdateOn = !preDailyUpdateOn;
    updPreDailySw.setAttribute("aria-checked", String(preDailyUpdateOn));
    if (updPreDailySub) {
      updPreDailySub.textContent = preDailyUpdateOn
        ? "Patches queued games before morning bots run"
        : "Manual updates only (bots launch immediately)";
    }
    showToast(preDailyUpdateOn ? "Pre-Daily Auto-Update enabled." : "Pre-Daily Auto-Update paused.");
  });

  updVerifyBtn?.addEventListener("click", () => {
    if (verifyTimer) return;
    verifyProgress = 12;
    updVerifyReel?.update("12", { instant: true });
    updVerifyBtn.disabled = true;
    updVerifyBtn.textContent = "Verifying...";
    verifyTimer = window.setInterval(() => {
      verifyProgress = Math.min(100, verifyProgress + 22);
      updVerifyReel?.update(String(verifyProgress));
      if (verifyProgress >= 100) {
        window.clearInterval(verifyTimer);
        verifyTimer = null;
        updVerifyBtn.disabled = false;
        updVerifyBtn.textContent = "Verify & Repair";
        if (updVerifyStatus) {
          updVerifyStatus.innerHTML = `Built-in file check &amp; repair · <span id="upd-verify-pct">100</span>% healthy`;
          createDigitReel(document.getElementById("upd-verify-pct"), "100");
        }
        showToast("File check passed: all game files look healthy.");
      }
    }, prefersReducedMotion ? 80 : 280);
  });

  // Persistent Background Downloads & Timestamped Activity Log
  const dlPctEl = document.getElementById("dl-pct-val");
  const dlSpeedEl = document.getElementById("dl-speed-val");
  const dlStateText = document.getElementById("dl-state-text");
  const dlBarFill = document.getElementById("dl-bar-fill");
  const dlMetaNote = document.getElementById("dl-meta-note");
  const dlPauseBtn = document.getElementById("dl-pause-btn");
  const dlCancelBtn = document.getElementById("dl-cancel-btn");
  const actLogListEl = document.getElementById("act-log-list");

  const dlPctReel = createDigitReel(dlPctEl, "68");
  const dlSpeedReel = createDigitReel(dlSpeedEl, "48");

  let dlPct = 68;
  let dlPaused = false;
  let dlCancelled = false;
  const activityLogs = [
    { time: "04:01:12", msg: "Pre-Daily Auto-Update checked all 4 games for patches" },
    { time: "04:01:18", msg: "Genshin Pre-Download queued (EN & JP voice packs)" },
    { time: "04:02:04", msg: "Game file verification passed · 0 repairs needed" },
  ];

  function renderActivityLog() {
    if (!actLogListEl) return;
    actLogListEl.innerHTML = activityLogs
      .slice(0, 4)
      .map(
        (entry) => `
      <div class="act-log-row">
        <span class="act-log-msg">${entry.msg}</span>
        <span class="act-log-time mono tabular">${entry.time}</span>
      </div>
    `
      )
      .join("");
  }

  function pushActivityLog(msg) {
    const stamp = new Date().toTimeString().slice(0, 8);
    activityLogs.unshift({ time: stamp, msg });
    if (activityLogs.length > 4) activityLogs.pop();
    renderActivityLog();
  }

  function syncDownloadUI() {
    const isDone = dlPct >= 100;
    dlPctReel?.update(String(dlPct));
    const speed = dlCancelled || dlPaused || isDone ? 0 : 44 + ((dlPct * 7) % 14);
    dlSpeedReel?.update(String(speed));

    if (dlBarFill) {
      dlBarFill.style.setProperty("--dl-ratio", (dlPct / 100).toFixed(2));
      dlBarFill.classList.toggle("is-paused", dlPaused || dlCancelled);
      dlBarFill.classList.toggle("is-done", isDone);
    }
    if (dlStateText) {
      dlStateText.classList.toggle("is-paused", dlPaused || dlCancelled);
      dlStateText.classList.toggle("is-done", isDone);
    }
    if (dlPauseBtn) {
      dlPauseBtn.textContent = dlCancelled || isDone ? "Restart preview" : dlPaused ? "Resume" : "Pause";
    }
    if (dlCancelBtn) {
      dlCancelBtn.hidden = dlCancelled || isDone;
    }
    if (dlMetaNote) {
      dlMetaNote.textContent = dlCancelled
        ? "Cancelled · Temporary files cleaned up automatically"
        : isDone
        ? "Pre-Download complete · Ready for patch day"
        : dlPaused
        ? "Paused · Resume anytime from the downloads tray"
        : "Keeps downloading quietly while you browse";
    }
  }

  dlPauseBtn?.addEventListener("click", () => {
    if (dlCancelled || dlPct >= 100) {
      dlCancelled = false;
      dlPaused = false;
      dlPct = 24;
      pushActivityLog("Restarted Genshin patch Pre-Download");
      syncDownloadUI();
      return;
    }
    dlPaused = !dlPaused;
    pushActivityLog(dlPaused ? "Paused Genshin Pre-Download at " + dlPct + "%" : "Resumed Genshin Pre-Download");
    syncDownloadUI();
  });

  dlCancelBtn?.addEventListener("click", () => {
    dlCancelled = true;
    dlPaused = false;
    dlPct = 0;
    pushActivityLog("Cancelled download & cleaned up temporary files");
    syncDownloadUI();
    showToast("Download cancelled and temporary files cleaned up.");
  });

  renderActivityLog();
  syncDownloadUI();

  secondTickListeners.push(() => {
    if (!featuresInView || !paneUpdaterTray || paneUpdaterTray.hidden) return;
    if (dlPaused || dlCancelled || dlPct >= 100) return;
    dlPct = Math.min(100, dlPct + 2);
    if (dlPct === 100) {
      pushActivityLog("Genshin Pre-Download finished and verified");
    }
    syncDownloadUI();
  });

  document.querySelectorAll("[data-updater-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.getAttribute("data-updater-tab");
      const seg = btn.closest(".seg-control");
      seg?.querySelectorAll("button").forEach((b) => {
        const on = b === btn;
        b.classList.toggle("is-on", on);
        b.setAttribute("aria-selected", String(on));
      });
      positionSegThumb(seg, false);
      if (paneUpdaterEngines) paneUpdaterEngines.hidden = tab !== "engines";
      if (paneUpdaterTray) paneUpdaterTray.hidden = tab !== "tray";
    });
  });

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
      foot: "4 audio sliders · JP / EN language · Custom launch options",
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
      foot: "4 audio sliders · JP / EN language · Custom launch options",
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
      foot: "BGM / SFX / Voice sliders · Audio language · Launch options",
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
      scope: "Config file + 15 languages",
      fps: null,
      defaultFps: null,
      argFlag: "-screen-fullscreen 0",
      foot: "4 audio sliders · Mute when minimized · Config synced",
      extraSelect: {
        label: "Graphics preset",
        options: ["Low", "Medium", "High", "Very High", "Custom"],
        value: "Very High",
      },
      extraSelect2: {
        label: "Display language",
        options: ["English", "日本語 (Japanese)", "简体中文", "한국어"],
        value: "English",
      },
      note: "Synced directly with Morimens's config file alongside display settings, priority boost, and custom launch options.",
    },
    nikke: {
      name: "NIKKE",
      icon: "./assets/icon-nikke.jpg",
      accent: "#e07589",
      regPath: "Launch options & Halcyon profile",
      scope: "Display & launch options",
      fps: ["30", "60", "120"],
      defaultFps: "120",
      argFlag: "-popupwindow",
      foot: "Applied automatically when launching via Halcyon's Play button",
      checks: [
        { id: "vsync", label: "VSync", on: false },
        { id: "priority", label: "Boost game priority", on: true },
      ],
      note: "NIKKE keeps in-game graphics and audio inside its own client. Halcyon manages resolution, display mode, launch options, and game priority boost.",
    },
    wuwa: {
      name: "Wuthering Waves",
      icon: "./assets/icon-wuwa.jpg",
      accent: "#6db8ae",
      regPath: "Launch options & Halcyon profile",
      scope: "DirectX & priority",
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
      note: "Wuthering Waves stores graphics and audio presets inside the game. Custom launch options (like DirectX 11 or 12 and windowed mode) and priority boost apply automatically on launch.",
    },
    fgo: {
      name: "Fate/Grand Order",
      icon: "./assets/icon-fgo.jpg",
      accent: "#86a0d4",
      regPath: "Emulator / shortcut launch profile (Android)",
      scope: "Emulator & priority",
      displayManaged: false,
      fps: null,
      defaultFps: null,
      argFlag: "-v 0 -p com.aniplex.fategrandorder.en",
      customArgsBuilder: () => "-v 0 -p com.aniplex.fategrandorder.en",
      foot: "Passed to your configured emulator or shortcut executable",
      checks: [
        { id: "customArgs", label: "Pass custom emulator flags", on: true },
        { id: "priority", label: "Boost emulator priority", on: false },
      ],
      note: "Fate/Grand Order runs on Android emulators, so graphics and audio stay inside your emulator. Pick your emulator path in Halcyon and optionally add launch flags or priority boost here.",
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
    showToast(`Exported ${cfg.name} settings backup.`);
  });
  loadGameSettingsProfile("hsr");

  const PLAYTIME_GAMES = [
    {
      id: "hsr",
      name: "Honkai: Star Rail",
      icon: "./assets/icon-hsr.jpg",
      banner: "./assets/banner-hsr.jpg",
      pos: "50% 40%",
      accent: "#a696d6",
      hours: "142.4h",
      today: "42m",
      week: "6h 15m",
      ratio: 0.72,
      last: "Today",
      resetOffset: 8,
      staminaLabel: "Trailblaze Power",
      staminaVal: "214 / 300",
      staminaPct: 71,
      sub1K: "Reserved Power",
      sub1V: "1,420 / 2,400",
      sub2K: "Full recovery",
      sub2V: "8h 36m",
      checklist: [
        { k: "Daily Training", v: "500 / 500", ok: true },
        { k: "Assignments", v: "4 / 4 active", ok: true },
        { k: "Divergent Universe", v: "14,000 / 14,000", ok: true },
      ],
    },
    {
      id: "genshin",
      name: "Genshin Impact",
      icon: "./assets/icon-genshin.jpg",
      banner: "./assets/banner-genshin.jpg",
      pos: "50% 30%",
      accent: "#d6b46a",
      hours: "318.6h",
      today: "1h 10m",
      week: "5h 40m",
      ratio: 1.0,
      last: "Yesterday",
      resetOffset: 8,
      staminaLabel: "Original Resin",
      staminaVal: "148 / 200",
      staminaPct: 74,
      sub1K: "Realm Currency",
      sub1V: "2,180 / 2,400",
      sub2K: "Full recovery",
      sub2V: "6h 56m",
      checklist: [
        { k: "Daily Commissions", v: "4 / 4 claimed", ok: true },
        { k: "Expeditions", v: "5 / 5 dispatched", ok: true },
        { k: "Parametric Transformer", v: "Ready", ok: true },
      ],
    },
    {
      id: "zzz",
      name: "Zenless Zone Zero",
      icon: "./assets/icon-zzz.jpg",
      banner: "./assets/banner-zzz.jpg",
      pos: "55% 22%",
      accent: "#e08e52",
      hours: "86.2h",
      today: "25m",
      week: "4h 05m",
      ratio: 0.44,
      last: "2d ago",
      resetOffset: 8,
      staminaLabel: "Battery Charge",
      staminaVal: "182 / 240",
      staminaPct: 76,
      sub1K: "Backup Battery",
      sub1V: "1,120 / 2,400",
      sub2K: "Full recovery",
      sub2V: "5h 48m",
      checklist: [
        { k: "Daily Engagement", v: "400 / 400", ok: true },
        { k: "Random Play Video Store", v: "Open", ok: true },
        { k: "Scratch Card & Coffee", v: "Claimed", ok: true },
      ],
    },
    {
      id: "wuwa",
      name: "Wuthering Waves",
      icon: "./assets/icon-wuwa.jpg",
      banner: "./assets/banner-wuwa.jpg",
      pos: "50% 28%",
      accent: "#6db8ae",
      hours: "64.8h",
      today: "1h 05m",
      week: "4h 30m",
      ratio: 0.36,
      last: "Today",
      resetOffset: 8,
      staminaLabel: "Waveplates",
      staminaVal: "186 / 240",
      staminaPct: 78,
      sub1K: "Crystal Solvent",
      sub1V: "+120 / 480",
      sub2K: "Full recovery",
      sub2V: "5h 24m",
      checklist: [
        { k: "Daily Activity", v: "100 / 100", ok: true },
        { k: "Pioneer Podcast", v: "BP Lv. 58", ok: false },
        { k: "Weekly Challenges", v: "3 / 3 cleared", ok: true },
      ],
    },
    {
      id: "morimens",
      name: "Morimens",
      icon: "./assets/icon-morimens.jpg",
      banner: "./assets/banner-morimens.jpg",
      pos: "62% 28%",
      accent: "#8fb5b0",
      hours: "29.5h",
      today: "55m",
      week: "2h 42m",
      ratio: 0.24,
      last: "Today",
      resetOffset: 8,
      staminaLabel: "D-Zone & Dive",
      staminaVal: "Wave 5 · Alert IV",
      staminaPct: 92,
      sub1K: "Phantasmal Dive",
      sub1V: "42,800 pts",
      sub2K: "Profile source",
      sub2V: "Eremora UID",
      checklist: [
        { k: "Keeper Dossier", v: "48 Awakeners", ok: false },
        { k: "Launch Engine", v: "Steam + z1_use.cfg", ok: true },
        { k: "Discord Rich Presence", v: "Active", ok: true },
      ],
    },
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
  let playtimeSessionSec = 2538; // 00:42:18
  let ptSessionReel = null;
  const ptHeroEl = document.getElementById("pt-hero");
  const ptOverviewEl = document.getElementById("pt-overview-grid");
  const ptListEl = document.getElementById("pt-list");
  const ptBarsEl = document.getElementById("pt-bars");
  const paneGameSettings = document.getElementById("pane-game-settings");
  const panePlaytime = document.getElementById("pane-playtime");

  function syncPtResetClock() {
    const el = document.getElementById("pt-reset-clock");
    if (!el) return;
    const heroGame = PLAYTIME_GAMES.find((g) => g.id === focusedPlaytimeId) || PLAYTIME_GAMES[0];
    el.textContent = getResetCountdown(heroGame.resetOffset ?? 8).str;
  }

  function renderPlaytimePane() {
    const heroGame = PLAYTIME_GAMES.find((g) => g.id === focusedPlaytimeId) || PLAYTIME_GAMES[0];
    const heroRunning = runningPlaytimeId === heroGame.id;
    ptSessionReel = null;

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
              <div class="pt-hero-sub" id="pt-live-sub">${heroRunning ? `Playing now · <span class="mono tabular pt-session-clock" id="pt-session-clock"></span>` : "Ready to launch · Live Game Detail Overview"}</div>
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
          <span>Daily reset <strong class="mono pt-reset-val" id="pt-reset-clock">${getResetCountdown(heroGame.resetOffset ?? 8).str}</strong></span>
        </div>
      `;
      if (heroRunning) {
        const sessionClockEl = document.getElementById("pt-session-clock");
        ptSessionReel = createDigitReel(sessionClockEl, formatDurationHms(playtimeSessionSec), {
          ariaLabelFn: (s) => `Live session ${s}`,
        });
      }
      document.getElementById("pt-hero-play-btn")?.addEventListener("click", () => {
        if (runningPlaytimeId === heroGame.id) {
          runningPlaytimeId = null;
          showToast(`Session logged locally for ${heroGame.name}.`);
        } else {
          runningPlaytimeId = heroGame.id;
          playtimeSessionSec = 0;
          showToast(`Launched ${heroGame.name} with pre-launch settings & live timer.`);
        }
        renderPlaytimePane();
        document.getElementById("pt-hero-play-btn")?.focus();
      });
    }

    if (ptOverviewEl) {
      ptOverviewEl.style.setProperty("--pt-accent", heroGame.accent);
      ptOverviewEl.innerHTML = `
        <div class="pt-ov-left">
          <div>
            <div class="pt-ov-head">
              <span class="pt-ov-label">${heroGame.staminaLabel}</span>
              <span class="pt-ov-val tabular">${heroGame.staminaVal}</span>
            </div>
            <div class="pt-ov-bar" style="margin-top: 8px"><i style="width: ${heroGame.staminaPct}%"></i></div>
          </div>
          <div class="pt-ov-subgrid tabular">
            <div class="pt-ov-subcell">
              <div class="pt-ov-subk">${heroGame.sub1K}</div>
              <div class="pt-ov-subv">${heroGame.sub1V}</div>
            </div>
            <div class="pt-ov-subcell">
              <div class="pt-ov-subk">${heroGame.sub2K}</div>
              <div class="pt-ov-subv">${heroGame.sub2V}</div>
            </div>
          </div>
        </div>
        <div class="pt-ov-right tabular">
          ${heroGame.checklist
            .map(
              (item) => `<div class="pt-ov-row">
                <span class="pt-ov-row-k">${item.k}</span>
                <span class="pt-ov-row-v ${item.ok ? "is-sage" : ""}">${item.v}</span>
              </div>`
            )
            .join("")}
        </div>
      `;
    }

    if (ptListEl) {
      ptListEl.innerHTML = PLAYTIME_GAMES.map((g) => {
        const isRun = g.id === runningPlaytimeId;
        const isFocused = g.id === focusedPlaytimeId;
        return `
          <div class="pt-row ${isRun ? "is-running" : ""}" data-pt-focus="${g.id}" style="${isFocused ? "background: rgba(255, 248, 235, 0.035)" : ""}">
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

      ptListEl.querySelectorAll("[data-pt-focus]").forEach((row) => {
        row.addEventListener("click", (ev) => {
          if (ev.target.closest("[data-pt-play]")) return;
          const id = row.getAttribute("data-pt-focus");
          if (!id || id === focusedPlaytimeId) return;
          focusedPlaytimeId = id;
          renderPlaytimePane();
        });
      });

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
            playtimeSessionSec = 0;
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
  secondTickListeners.push(() => {
    if (featuresInView && panePlaytime && !panePlaytime.hidden) {
      syncPtResetClock();
    }
    if (!runningPlaytimeId) return;
    playtimeSessionSec += 1;
    if (featuresInView && ptSessionReel && panePlaytime && !panePlaytime.hidden) {
      ptSessionReel.update(formatDurationHms(playtimeSessionSec));
    }
  });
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
      sub: "Synced locally from your Convene history",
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
  let pityReel = null;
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

    pityReel = createDigitReel(pityRefs.numVal, String(pityState[activePityGame].pity));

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

    if (pityReel) {
      pityReel.update(String(st.pity), { instant: !animate });
    } else if (pityRefs.numVal) {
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
    { src: "./assets/banner-hsr.jpg", label: "Star Rail · Cavern run (2/6)", note: "Optional private remote access · No open ports" },
    { src: "./assets/banner-genshin.jpg", label: "Genshin · Faded Theater", note: "Live snapshot sent over your private link" },
    { src: "./assets/banner-zzz.jpg", label: "ZZZ · Random Play & HIA", note: "Check progress or pause runs from your phone" },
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
  const peekStampLabel = document.getElementById("peek-stamp-label");
  const peekStampTime = document.getElementById("peek-stamp-time");
  const peekTimeReel = createDigitReel(peekStampTime, "04:08:19");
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

    if (peekStampLabel) peekStampLabel.textContent = next.label;
    if (peekTimeReel) peekTimeReel.update(now.toTimeString().slice(0, 8));
    if (peekNote) peekNote.textContent = next.note;
    if (phoneStatus) phoneStatus.textContent = `Private link · ${peekIdx + 1}/${PEEK_FRAMES.length}`;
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
    const isLittleEndian = new Uint8Array(new Uint32Array([0x0a0b0c0d]).buffer)[0] === 0x0d;
    const packRgba = (r, g, b, a) =>
      isLittleEndian
        ? ((a << 24) | (b << 16) | (g << 8) | r) >>> 0
        : ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
    const PALETTE32 = new Uint32Array(PALETTE.map(([r, g, b, a]) => packRgba(r, g, b, a)));
    const SOLID_DARK32 = packRgba(14, 13, 17, 242);
    const PIXEL = 3;
    let width = 0, height = 0, gw = 1, gh = 1;
    let imgData = null, data32 = null;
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
      data32 = new Uint32Array(imgData.data.buffer);
      drawHorizon(performance.now(), true);
    }

    function drawHorizon(now, forceOnce = false) {
      if (!imgData || !data32 || !ctx || !bctx) return;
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
      const maxStop = PALETTE32.length - 1;

      let pIdx = 0;
      for (let gy = 0; gy < gh; gy++) {
        const dy = gy - cy, ny = gy / gh, bRow = (gy & 7) << 3;
        for (let gx = 0; gx < gw; gx++, pIdx++) {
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

          data32[pIdx] = solid && idx === 0 ? SOLID_DARK32 : PALETTE32[idx];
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
      if (inView && !document.hidden && !prefersReducedMotion) {
        if (!rafId) {
          rafId = requestAnimationFrame((ts) => drawHorizon(ts, false));
        }
      } else if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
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
