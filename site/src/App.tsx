import { memo, useCallback, useState } from "react";
import { MotionConfig } from "motion/react";
import { ThemeProvider } from "./lib/theme";
import { useLatestRelease } from "./lib/useLatestRelease";
import { StarryNightCanvas } from "./components/StarryNightCanvas";
import { Navbar } from "./components/Navbar";
import { ChapterRail } from "./components/ChapterRail";
import { HeroSection } from "./components/HeroSection";
import { GamesShowcase } from "./components/GamesShowcase";
import { VerticalSlices } from "./components/VerticalSlices";
import { LocalFirstPerformance } from "./components/LocalFirstPerformance";
import { DownloadHorizonFooter } from "./components/DownloadHorizonFooter";
import { IrregularDitherField } from "./components/ui/IrregularDitherField";
import { SectionBoundary } from "./components/ui/SectionBoundary";
import type { PityGameId } from "./components/slices/PitySlice";
import type { GraphicsGameId } from "./components/slices/GraphicsSettingsSlice";

const MemoStarryNightCanvas = memo(StarryNightCanvas);
const MemoNavbar = memo(Navbar);
const MemoChapterRail = memo(ChapterRail);
const MemoHeroSection = memo(HeroSection);
const MemoGamesShowcase = memo(GamesShowcase);
const MemoVerticalSlices = memo(VerticalSlices);
const MemoLocalFirstPerformance = memo(LocalFirstPerformance);
const MemoDownloadHorizonFooter = memo(DownloadHorizonFooter);

export function App() {
  const { version, downloadUrl } = useLatestRelease();
  const [pityGame, setPityGame] = useState<PityGameId>("genshin");
  const [graphicsGame, setGraphicsGame] = useState<GraphicsGameId>("genshin");

  const handleSelectGame = useCallback((gameId: string) => {
    const isPity = gameId === "genshin" || gameId === "hsr" || gameId === "zzz";
    const isGraphics =
      gameId === "genshin" || gameId === "hsr" || gameId === "zzz" || gameId === "endfield";

    if (isPity) setPityGame(gameId);
    if (isGraphics) {
      setGraphicsGame(gameId);
      document.getElementById("graphics")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      document.getElementById("routines")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, []);

  return (
    <ThemeProvider>
      <MotionConfig reducedMotion="user">
        <div className="relative min-h-screen overflow-x-clip bg-[var(--bg-canvas)] text-[var(--text-primary)]">
          {/* Theme-adaptive atmospheric sky washes along the scroll journey */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 z-0 h-[1260px]"
            style={{ background: "var(--sky-wash-1)" }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-[30%] z-0 h-[1150px]"
            style={{ background: "var(--sky-wash-2)" }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-[62%] z-0 h-[1180px]"
            style={{ background: "var(--sky-wash-3)" }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-[280px] z-0 h-[1160px]"
            style={{ background: "var(--sky-wash-4)" }}
          />

          {/* Subtle outer-gutter ASCII aurora wisps on wide desktop viewports (zero copy collision) */}
          <IrregularDitherField
            seed={11}
            anchor="right"
            opacity={0.24}
            className="absolute top-[14%] right-0 z-[1] hidden h-[460px] w-[min(260px,14vw)] 2xl:block"
          />
          <IrregularDitherField
            seed={23}
            anchor="left"
            opacity={0.22}
            className="absolute top-[44%] left-0 z-[1] hidden h-[480px] w-[min(260px,14vw)] 2xl:block"
          />
          <IrregularDitherField
            seed={37}
            anchor="right"
            opacity={0.25}
            className="absolute top-[74%] right-0 z-[1] hidden h-[460px] w-[min(260px,14vw)] 2xl:block"
          />

          <MemoStarryNightCanvas />
          <MemoNavbar version={version} downloadUrl={downloadUrl} />
          <MemoChapterRail />

          <main className="relative z-10">
            {/* Full-bleed Hero with edge-to-edge Celestial Bayer-Dithered Aurora Crest */}
            <SectionBoundary label="Hero showcase">
              <MemoHeroSection version={version} downloadUrl={downloadUrl} />
            </SectionBoundary>

            {/* Full-bleed viewport-spanning Games Gallery Marquee (aligned to 1280px Swiss rail) */}
            <SectionBoundary label="Supported worlds gallery">
              <MemoGamesShowcase onSelectGame={handleSelectGame} />
            </SectionBoundary>

            {/* Full-bleed chapter canvas: individual chapters manage their own 1280px inner rail */}
            <MemoVerticalSlices
              pityGame={pityGame}
              onPityGameChange={setPityGame}
              graphicsGame={graphicsGame}
              onGraphicsGameChange={setGraphicsGame}
            />
            <SectionBoundary label="Performance & FAQ">
              <MemoLocalFirstPerformance />
            </SectionBoundary>

            {/* Open sky flowing seamlessly into the dawn planet horizon & restored footer */}
            <SectionBoundary label="Download & footer">
              <MemoDownloadHorizonFooter version={version} downloadUrl={downloadUrl} />
            </SectionBoundary>
          </main>
        </div>
      </MotionConfig>
    </ThemeProvider>
  );
}

export default App;
