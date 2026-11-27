/* ==========================================================================
   HALCYON V2 — Interactive Gacha Companion Showcase
   Live Reset Clock, Morning Run Simulator, 6-Game Visual Spotlight,
   Pity/Endgame Switcher, Smart Resin Rule Demo, and Accordion FAQ.
   ========================================================================== */

(() => {
  /* 1. STICKY TOPBAR & MOBILE MENU */
  const topbar = document.getElementById("topbar");
  const burgerBtn = document.getElementById("burger-btn");
  const mobileMenu = document.getElementById("mobile-menu");

  function setMenu(open) {
    if (!topbar || !burgerBtn) return;
    topbar.classList.toggle("is-open", open);
    burgerBtn.setAttribute("aria-expanded", String(open));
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

  function updateTopbar() {
    if (!topbar) return;
    topbar.classList.toggle("is-top", window.scrollY < 20);
  }
  updateTopbar();
  window.addEventListener("scroll", updateTopbar, { passive: true });

  /* 2. LIVE SERVER RESET CLOCK + INTERACTIVE HERO MORNING RUN */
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
      Date.UTC(
        serverNow.getUTCFullYear(),
        serverNow.getUTCMonth(),
        serverNow.getUTCDate(),
        4,
        0,
        0
      )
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
      document.querySelectorAll("[data-region]").forEach((b) => {
        b.classList.toggle("is-on", b === btn);
      });
      tickClock();
    });
  });
  tickClock();
  window.setInterval(tickClock, 1000);

  const HERO_STAMINA = [
    {
      id: "genshin",
      name: "Genshin Impact",
      thumb: "./assets/genshin.jpg",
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
      thumb: "./assets/hsr.jpg",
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
      thumb: "./assets/zzz.jpg",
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
      thumb: "./assets/endfield.jpg",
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
  let sweepIndex = -1; // -1 idle, 0..3 running, 4 done

  function renderHeroStamina() {
    if (!staminaListEl) return;
    staminaListEl.innerHTML = HERO_STAMINA.map((g, idx) => {
      const isRunning = sweepIndex === idx;
      const isDone = sweepIndex > idx || sweepIndex === 4;
      const val = isDone ? g.after : g.cur;
      const pct = Math.round((val / g.max) * 100);
      const stateLabel = isRunning ? "Running" : isDone ? "✓ Done" : "Queued";
      const stateClass = isRunning ? "is-run" : isDone ? "is-done" : "";

      return `
        <div class="cc-row ${isRunning ? "is-active" : ""}">
          <img src="${g.thumb}" alt="" class="cc-row-thumb" />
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
      runBtnEl.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg><span>${sweepIndex === 4 ? "Run again" : "Try morning run"}</span>`;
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
          if (sweepLogEl) sweepLogEl.textContent = "Discord summary sent · 4 screenshots saved";
          stopSweep(false);
          return;
        }
        if (sweepLogEl) sweepLogEl.textContent = HERO_STAMINA[sweepIndex].task;
        renderHeroStamina();
      }, 1350);
    });
  }
  renderHeroStamina();

  /* 3. ILLUSTRATED 6-GAME GALLERY & SPOTLIGHT */
  const GAMES = [
    {
      id: "genshin",
      name: "Genshin Impact",
      bot: "BetterGI",
      accent: "#d6b46a",
      art: "./assets/genshin.jpg",
      shortLine: "Artifact domains, Katheryne rewards, expeditions & HoYoLAB check-ins.",
      pill: "Original Resin · 148 / 200",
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
      tags: ["Searchable domain picker", "Auto-pick & salvage", "UID mask for screenshots", "Auto HDR toggle"],
    },
    {
      id: "hsr",
      name: "Honkai: Star Rail",
      bot: "March7thAssistant",
      accent: "#a696d6",
      art: "./assets/hsr.jpg",
      shortLine: "Cavern of Corrosion, Calyx farming, assignments & Divergent Universe.",
      pill: "Trailblaze Power · 214 / 300",
      blurb:
        "Clear Trailblaze Power every morning, run weekly Divergent Universe on Sundays only, and track Memory of Chaos, Pure Fiction, and Apocalyptic Shadow resets.",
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
      art: "./assets/zzz.jpg",
      shortLine: "Coffee, scratch card, video store, HIA farming & Routine Cleanup.",
      pill: "Battery Charge · 182 / 240",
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
        "Can optionally use Backup Battery or Ether Batteries when you want extra runs",
      ],
      tags: ["All 76 stages built-in", "Daily coffee & scratch", "Backup Battery control", "Auto-close on finish"],
    },
    {
      id: "endfield",
      name: "Arknights: Endfield",
      bot: "MaaEnd",
      accent: "#7e97b8",
      art: "./assets/endfield.jpg",
      shortLine: "AIC Factory collection, Sanity spending, Battle Pass & SKPort check-ins.",
      pill: "Sanity · 205 / 240",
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
      art: "./assets/arknights.jpg",
      shortLine: "RIIC base rotation, Sanity stages, Recruitment & Annihilation.",
      pill: "Sanity · 118 / 135",
      blurb:
        "Rotates your Rhodes Island base shifts, clears 1-7 or current event stages, handles Recruitment tags, and wraps up weekly Annihilation with MAA.",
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
      art: "./assets/nikke-bg.jpg",
      doro: "./assets/doro.png",
      shortLine: "Outpost Defense, Simulation Room, Interception, Arena & Advise.",
      pill: "Outpost · 92% full",
      blurb:
        "Collects Outpost Defense loot before it caps, clears Simulation Room, Tribe Tower, and Rookie Arena, and sends squad gifts through NIKKEAutoScript.",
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
      tags: ["Outpost collection", "Sim Room & Tower", "Rookie Arena", "Doro approved"],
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
          data-game-id="${g.id}"
          style="--card-accent: ${g.accent}"
        >
          <img src="${g.art}" alt="" class="game-card-art" loading="lazy" />
          <div class="game-card-scrim"></div>
          ${g.doro ? `<img src="${g.doro}" alt="" class="game-card-doro" loading="lazy" />` : ""}
          <span class="game-card-top"><i></i><span>${g.bot}</span></span>
          <div class="game-card-body">
            <h3 class="game-card-title">${g.name}</h3>
            <p class="game-card-line">${g.shortLine}</p>
            <div class="game-card-foot">
              <span class="mono tabular">${g.pill}</span>
              <span>${selected ? "✓ Selected" : "Inspect ›"}</span>
            </div>
          </div>
        </button>
      `;
    }).join("");

    gameGridEl.querySelectorAll("[data-game-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedGameId = btn.getAttribute("data-game-id") || "genshin";
        renderGameGrid();
        renderSpotlight();
      });
    });
  }

  function renderSpotlight() {
    if (!spotlightEl) return;
    const g = GAMES.find((x) => x.id === selectedGameId) || GAMES[0];
    spotlightEl.innerHTML = `
      <div class="spot-visual">
        <img src="${g.art}" alt="${g.name}" class="spot-art" />
        <div class="spot-scrim"></div>
        ${g.doro ? `<img src="${g.doro}" alt="" class="game-card-doro" style="width: 68px; top: 18px; right: 18px" />` : ""}
        <div class="spot-top">
          <span class="spot-bot-pill">
            <span style="width: 7px; height: 7px; border-radius: 50%; background: ${g.accent}"></span>
            <span>Powered by ${g.bot}</span>
          </span>
          <h3 class="spot-title">${g.fullName || g.name}</h3>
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
              .map(
                (t) =>
                  `<li><span class="spot-check" aria-hidden="true">✓</span><span>${t}</span></li>`
              )
              .join("")}
          </ul>
        </div>
        <div class="spot-tags">
          ${g.tags.map((tag) => `<span>${tag}</span>`).join("")}
        </div>
      </div>
    `;
  }

  renderGameGrid();
  renderSpotlight();

  /* 4. INTERACTIVE PITY & ENDGAME TRACKER */
  const PITY_DATA = {
    genshin: {
      banner: "Character Event Wish",
      sub: "Synced automatically from your game history",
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
      sub: "Synced automatically from your game history",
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
      sub: "Synced automatically from your game history",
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
          <span class="pity-big mono tabular">${d.pity} <span style="font-size: 16px; color: var(--muted)">/ ${d.max}</span></span>
          <span class="pity-soft-note">${d.softNote}</span>
        </div>
        <div class="pity-track" style="margin-top: 8px">
          <div class="pity-fill" style="width: ${pct}%; background: ${d.accent}"></div>
          <div class="pity-soft-mark" style="left: ${softPct}%" title="Soft pity starts at 74"></div>
        </div>
      </div>
      <div class="endgame-grid">
        ${d.endgame
          .map(
            (e) => `
            <div class="eg-box">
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
      document.querySelectorAll("[data-pity-game]").forEach((b) => {
        b.classList.toggle("is-on", b === btn);
      });
      renderPityPanel();
    });
  });
  renderPityPanel();

  /* 1-Click Check-in Preview */
  const checkinBtn = document.getElementById("checkin-btn");
  const checkinStatus = document.getElementById("checkin-status");
  if (checkinBtn) {
    checkinBtn.addEventListener("click", () => {
      const claimed = checkinBtn.classList.toggle("is-claimed");
      checkinBtn.textContent = claimed ? "✓ Claimed all 4" : "Claim all (4)";
      if (checkinStatus) {
        checkinStatus.textContent = claimed
          ? "Genshin, Star Rail, ZZZ & Endfield daily rewards collected!"
          : "HoYoLAB + SKPort · Ready to claim";
      }
    });
  }

  /* 5. INTERACTIVE RESIN ROUTINE RULE DEMO */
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

  /* 6. FAQ ACCORDION */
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
})();
