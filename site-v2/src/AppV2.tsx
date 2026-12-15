import { memo, useCallback, useEffect, useRef, useState } from "react";
import { MotionConfig } from "motion/react";
import { ThemeProvider } from "@site/lib/theme";
import { useLatestRelease } from "@site/lib/useLatestRelease";
import { StarryNightCanvas } from "@site/components/StarryNightCanvas";
import { SectionBoundary } from "@site/components/ui/SectionBoundary";
import { GamesShowcase } from "@site/components/GamesShowcase";
import type { PityGameId } from "@site/components/slices/PitySlice";
import type { GraphicsGameId } from "@site/components/slices/GraphicsSettingsSlice";
import { GlobalAsciiAurora } from "./components/GlobalAsciiAurora";
import {
  ObservatoryNavbar,
  type ObservatoryChapterId,
} from "./components/ObservatoryNavbar";
import { ObservatoryHero } from "./components/ObservatoryHero";
import { OvernightChapters } from "./components/OvernightChapters";
import { HubAndLedgerChapter } from "./components/HubAndLedgerChapter";
import { DownloadFinale } from "./components/DownloadFinale";

const MemoStarryNightCanvas = memo(StarryNightCanvas);
const MemoGlobalAsciiAurora = memo(GlobalAsciiAurora);
const MemoObservatoryHero = memo(ObservatoryHero);
const MemoGamesShowcase = memo(GamesShowcase);
const MemoOvernightChapters = memo(OvernightChapters);
const MemoHubAndLedgerChapter = memo(HubAndLedgerChapter);
const MemoDownloadFinale = memo(DownloadFinale);

const CHAPTER_ORDER: ReadonlyArray<{ id: ObservatoryChapterId; elementId: string }> = [
  { id: "hero", elementId: "top" },
  { id: "games", elementId: "games" },
  { id: "routines", elementId: "routines" },
  { id: "pity", elementId: "pity" },
  { id: "updates", elementId: "updates" },
  { id: "discord", elementId: "discord" },
  { id: "graphics", elementId: "graphics" },
  { id: "specs", elementId: "specs" },
  { id: "faq", elementId: "faq" },
  { id: "finale", elementId: "download" },
];

export function AppV2() {
  const { downloadUrl, exeSize, msiUrl, msiSize, releaseNotesUrl } = useLatestRelease();
  const [pityGame, setPityGame] = useState<PityGameId>("genshin");
  const [graphicsGame, setGraphicsGame] = useState<GraphicsGameId>("genshin");
  const [activeChapter, setActiveChapter] = useState<ObservatoryChapterId>("hero");

  const mainRef = useRef<HTMLElement | null>(null);
  const chapterRef = useRef<ObservatoryChapterId>("hero");

  useEffect(() => {
    let scrollTick = 0;
    let settleTimer = 0;
    let maxScrollCache = 1;
    let lastWrittenProgress = -1;
    let chapterTops: Array<{ id: ObservatoryChapterId; top: number }> = [];

    // Cache chapter offsetTops on mount + ResizeObserver so scroll never triggers layout reads
    const measureLayout = () => {
      const doc = document.documentElement;
      const y = window.scrollY;
      maxScrollCache = Math.max(1, doc.scrollHeight - window.innerHeight);
      const nextTops: Array<{ id: ObservatoryChapterId; top: number }> = [];
      for (const entry of CHAPTER_ORDER) {
        const el = document.getElementById(entry.elementId);
        if (!el) continue;
        nextTops.push({ id: entry.id, top: el.getBoundingClientRect().top + y });
      }
      chapterTops = nextTops;
    };

    const syncScrollState = (forceProgress = false) => {
      const y = window.scrollY;
      const progress = Math.max(0, Math.min(1, y / maxScrollCache));

      const probeY = y + window.innerHeight * 0.34;
      let nextChapter: ObservatoryChapterId = "hero";
      for (let i = 0; i < chapterTops.length; i++) {
        if (probeY >= chapterTops[i].top - 40) {
          nextChapter = chapterTops[i].id;
        }
      }
      if (progress > 0.94) {
        nextChapter = "finale";
      }

      const chapterChanged = nextChapter !== chapterRef.current;
      const mainEl = mainRef.current;
      if (mainEl) {
        const shouldWriteProgress =
          forceProgress ||
          lastWrittenProgress < 0 ||
          chapterChanged ||
          Math.abs(progress - lastWrittenProgress) >= 0.02 ||
          (progress <= 0.001 && lastWrittenProgress > 0) ||
          (progress >= 0.999 && lastWrittenProgress < 1);
        if (shouldWriteProgress) {
          lastWrittenProgress = progress;
          const pStr = progress.toFixed(3);
          if (mainEl.dataset.sceneProgress !== pStr) {
            mainEl.dataset.sceneProgress = pStr;
          }
        }
        if (mainEl.dataset.sceneChapter !== nextChapter) {
          mainEl.dataset.sceneChapter = nextChapter;
        }
      }

      if (chapterChanged) {
        chapterRef.current = nextChapter;
        setActiveChapter(nextChapter);
      }
    };

    const runRafSync = () => {
      scrollTick = 0;
      syncScrollState(false);
    };

    const scheduleSync = () => {
      if (!scrollTick) {
        scrollTick = requestAnimationFrame(runRafSync);
      }
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        settleTimer = 0;
        syncScrollState(true);
      }, 120);
    };

    const onResizeMeasure = () => {
      measureLayout();
      scheduleSync();
    };

    const ro =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResizeMeasure) : null;
    if (mainRef.current) ro?.observe(mainRef.current);

    measureLayout();
    syncScrollState(true);
    window.addEventListener("scroll", scheduleSync, { passive: true });
    window.addEventListener("resize", onResizeMeasure, { passive: true });

    return () => {
      ro?.disconnect();
      window.removeEventListener("scroll", scheduleSync);
      window.removeEventListener("resize", onResizeMeasure);
      if (scrollTick) cancelAnimationFrame(scrollTick);
      window.clearTimeout(settleTimer);
    };
  }, []);

  const scrollToSection = useCallback((id: string) => {
    const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior: ScrollBehavior = prefersReduced ? "auto" : "smooth";
    if (id === "top") {
      window.scrollTo({ top: 0, behavior });
      return;
    }

    const target = document.getElementById(id);
    if (!target) return;
    const top = Math.max(0, target.getBoundingClientRect().top + window.scrollY - 64);
    window.scrollTo({ top, behavior });
  }, []);

  const handleSelectGame = useCallback(
    (gameId: string) => {
      const isPity = gameId === "genshin" || gameId === "hsr" || gameId === "zzz";
      const isGraphics =
        gameId === "genshin" || gameId === "hsr" || gameId === "zzz" || gameId === "endfield";

      if (isPity) setPityGame(gameId);
      if (isGraphics) setGraphicsGame(gameId);

      if (isPity) {
        scrollToSection("pity");
      } else if (isGraphics) {
        scrollToSection("graphics");
      } else {
        scrollToSection("routines");
      }
    },
    [scrollToSection]
  );

  const handleBackToTop = useCallback(() => {
    scrollToSection("top");
  }, [scrollToSection]);

  return (
    <ThemeProvider>
      <MotionConfig reducedMotion="user">
        <div className="relative min-h-screen overflow-x-clip bg-[var(--bg-canvas)] text-[var(--text-primary)]">
          {/* Living Starfield & Constellations */}
          <MemoStarryNightCanvas />

          {/* Luminous Full-Site Scroll-Weaving WebGL2 + Monospace ASCII Aurora */}
          <MemoGlobalAsciiAurora />

          {/* Flush Top Hairline Navigation */}
          <ObservatoryNavbar
            downloadUrl={downloadUrl}
            exeSize={exeSize}
            msiUrl={msiUrl}
            msiSize={msiSize}
            releaseNotesUrl={releaseNotesUrl}
            activeChapter={activeChapter}
            onJumpTo={scrollToSection}
          />

          <main
            ref={mainRef}
            data-v2-layout="architectural"
            data-scene-chapter={activeChapter}
            data-scene-progress="0.000"
            className="relative z-10"
          >
            {/* Chapter 0: Open-Sky Aurora Hero + Live Halcyon Desktop Showcase */}
            <SectionBoundary label="Hero showcase">
              <MemoObservatoryHero
                downloadUrl={downloadUrl}
                exeSize={exeSize}
                msiUrl={msiUrl}
                releaseNotesUrl={releaseNotesUrl}
              />
            </SectionBoundary>

            {/* Chapter 1: Moving 9-Game Marquee Carousel */}
            <SectionBoundary label="Nine worlds carousel">
              <MemoGamesShowcase onSelectGame={handleSelectGame} />
            </SectionBoundary>

            {/* Chapters 2-6: Five Separate Open-Sky Product Chapters */}
            <SectionBoundary label="Interactive product chapters">
              <MemoOvernightChapters
                pityGame={pityGame}
                onPityGameChange={setPityGame}
                graphicsGame={graphicsGame}
                onGraphicsGameChange={setGraphicsGame}
              />
            </SectionBoundary>

            {/* Chapter 6: Translucent Recessed Performance Band & Hairline FAQ */}
            <SectionBoundary label="Performance & FAQ">
              <MemoHubAndLedgerChapter />
            </SectionBoundary>

            {/* Chapter 7: ASCII Ringed Planet Horizon + Peeking-Wordmark Footer */}
            <SectionBoundary label="Download & footer">
              <MemoDownloadFinale
                downloadUrl={downloadUrl}
                exeSize={exeSize}
                msiUrl={msiUrl}
                msiSize={msiSize}
                releaseNotesUrl={releaseNotesUrl}
                onNavigate={scrollToSection}
                onBackToTop={handleBackToTop}
              />
            </SectionBoundary>
          </main>
        </div>
      </MotionConfig>
    </ThemeProvider>
  );
}

export default AppV2;
