import { useEffect, useLayoutEffect, useRef } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "motion/react";
import { BENCHMARK_URL, COMMUNITY_BOTS, RELEASES_URL, REPO_URL } from "../data/halcyonData";
import {
  mountBayerPlanetCanvas,
  mountBayerWordmarkCanvas,
  type BayerCanvasHandle,
} from "../lib/bayerHorizonEngine";
import { useTheme } from "../lib/theme";
import {
  ArrowUpIcon,
  ArrowUpRightIcon,
  HalcyonMark,
  TactileDownloadButton,
} from "./ui/Primitives";
import { ScrollReveal } from "./ui/ScrollReveal";

interface DownloadHorizonFooterProps {
  version: string;
  downloadUrl: string;
}

/**
 * #download ("Calm mornings start here." + Bayer 8x8 rising ringed planet)
 * with sky stars unified into StarryNightCanvas (zero seam) and planet bottom
 * Bayer-dithered smoothly into the restored HEAD footer layout (--bg-canvas-deep).
 */
export function DownloadHorizonFooter({
  version,
  downloadUrl,
}: DownloadHorizonFooterProps) {
  const downloadSectionRef = useRef<HTMLElement | null>(null);
  const horizonRef = useRef<HTMLCanvasElement | null>(null);
  const wordmarkRef = useRef<HTMLCanvasElement | null>(null);
  const horizonHandleRef = useRef<BayerCanvasHandle | null>(null);
  const wordmarkHandleRef = useRef<BayerCanvasHandle | null>(null);
  const reducedMotion = useReducedMotion();
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";

  // Synchronously repaint both Bayer canvases inside React flushSync during circular View Transitions
  useLayoutEffect(() => {
    const isLight = theme === "light";
    horizonHandleRef.current?.repaint(isLight);
    wordmarkHandleRef.current?.repaint(isLight);
  }, [theme]);

  const { scrollYProgress } = useScroll({
    target: downloadSectionRef,
    offset: ["start end", "end start"],
  });
  const horizonParallaxY = useTransform(scrollYProgress, [0, 1], reducedMotion ? [0, 0] : [-24, 24]);

  useEffect(() => {
    const canvas = horizonRef.current;
    if (!canvas) return;
    const handle = mountBayerPlanetCanvas(canvas, "classic");
    horizonHandleRef.current = handle;
    return () => {
      horizonHandleRef.current = null;
      handle?.dispose();
    };
  }, []);

  useEffect(() => {
    const canvas = wordmarkRef.current;
    if (!canvas) return;
    const handle = mountBayerWordmarkCanvas(canvas, "centered");
    wordmarkHandleRef.current = handle;
    return () => {
      wordmarkHandleRef.current = null;
      handle.dispose();
    };
  }, []);

  return (
    <>
      {/* #download rising ringed planet horizon: 60 FPS LUT Bayer planet + smooth scroll parallax */}
      <section
        ref={downloadSectionRef}
        id="download"
        aria-labelledby="download-heading"
        className="relative z-10 min-h-[470px] overflow-hidden sm:min-h-[550px] lg:min-h-[640px]"
        style={{
          background: "var(--download-horizon-bg)",
        }}
      >
        <motion.div
          aria-hidden="true"
          style={{ y: horizonParallaxY }}
          className="pointer-events-none absolute -inset-y-7 inset-x-0 will-change-transform"
        >
          <canvas
            ref={horizonRef}
            id="horizon-canvas"
            aria-hidden="true"
            className="h-full w-full"
            style={{
              imageRendering: "pixelated",
              maskImage: "linear-gradient(to bottom, transparent 0%, #090b10 26%, #090b10 100%)",
              WebkitMaskImage:
                "linear-gradient(to bottom, transparent 0%, #090b10 26%, #090b10 100%)",
            }}
          />
        </motion.div>

        <div className="relative z-10 mx-auto max-w-[1280px] px-5 pt-10 pb-52 sm:px-8 sm:pt-12 sm:pb-64 lg:px-12 lg:pt-14 lg:pb-[320px]">
          <ScrollReveal className="mx-auto flex max-w-[680px] flex-col items-center text-center">
            <h2
              id="download-heading"
              className="font-display text-balance text-[2.25rem] leading-[1.06] font-semibold tracking-[-0.04em] text-[var(--text-primary)] sm:text-[3.2rem]"
            >
              Calm mornings start here.
            </h2>
            <p className="mt-3.5 max-w-[580px] text-balance text-[15.5px] leading-[1.58] text-[var(--text-secondary)] sm:text-[16px]">
              Free and open-source for Windows 10 &amp; 11. Set up once in three minutes.
            </p>

            <div className="mt-6 flex flex-col items-center gap-3 sm:mt-7 sm:flex-row">
              <TactileDownloadButton href={downloadUrl} version={version} />
            </div>

            <div className="font-mono-tech mt-4 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-[12px] text-[var(--text-muted)] tabular-nums">
              <span>~14.5 MB setup installer</span>
              <span aria-hidden="true" className="opacity-40">
                /
              </span>
              <span>AGPL-3.0 open source</span>
              <span aria-hidden="true" className="hidden opacity-40 sm:inline">
                /
              </span>
              <a
                href={RELEASES_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="group inline-flex items-center gap-1 text-[var(--text-secondary)] underline decoration-[var(--border-strong)] underline-offset-4 transition-colors hover:text-[var(--text-primary)]"
              >
                <span>Release notes &amp; MSI</span>
                <ArrowUpRightIcon
                  size={12}
                  className="opacity-70 transition-transform duration-200 ease-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100"
                />
              </a>
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* Footer meeting the dithered planet seamlessly (--bg-canvas-deep) */}
      <footer className="relative z-10 bg-[var(--bg-canvas-deep)]">
        <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
          <div className="border-t border-[var(--border-rail)] pt-10 pb-8">
            <div className="grid grid-cols-1 gap-8 md:grid-cols-[minmax(0,1.35fr)_repeat(3,minmax(0,0.62fr))] md:gap-10">
              {/* Left brand block + description + disclaimer + Observatory Light Switch */}
              <div className="max-w-[360px]">
                <a
                  href="#top"
                  className="inline-flex items-center gap-2.5 text-[18px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]"
                >
                  <HalcyonMark size={24} />
                  <span>halcyon</span>
                </a>
                <p className="mt-3 text-pretty text-[14px] leading-[1.58] text-[var(--text-secondary)]">
                  Calm, local-first Windows hub for overnight gacha dailies, pre-launch config,
                  and unified game profiles.
                </p>
                <p className="mt-2.5 text-pretty text-[13px] leading-[1.58] text-[var(--text-muted)]">
                  Not affiliated with HoYoverse, Hypergryph, Gryphline, Shift Up, B.I.A.V. Studio,
                  Kuro Games, or Aniplex&nbsp;/&nbsp;Lasengle.
                </p>

                {/* Interactive Observatory Light Switch: flat matte tactile toggle triggering View Transition */}
                <div className="mt-5">
                  <button
                    type="button"
                    aria-pressed={!isDark}
                    aria-label={isDark ? "Switch to Daylight theme" : "Switch to Night watch theme"}
                    onClick={(e) => toggleTheme(e)}
                    className="pressable group inline-flex cursor-pointer items-center gap-2.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] py-1.5 pr-3.5 pl-2 text-left transition-colors duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
                  >
                    <span
                      aria-hidden="true"
                      className={`inline-flex h-[20px] w-[34px] shrink-0 items-center rounded-full border p-[2px] transition-colors duration-200 ${
                        isDark
                          ? "border-[var(--border-hairline)] bg-[var(--bg-recessed)]"
                          : "border-[var(--border-strong)] bg-[var(--accent-planet-soft)]"
                      }`}
                    >
                      <span
                        className="h-[14px] w-[14px] rounded-full bg-[var(--accent-planet)] transition-transform duration-200 ease-out"
                        style={{
                          transform: isDark ? "translateX(0px)" : "translateX(14px)",
                        }}
                      />
                    </span>

                    <span className="inline-grid text-[12px] font-medium text-[var(--text-primary)]">
                      <span
                        aria-hidden="true"
                        className="pointer-events-none invisible col-start-1 row-start-1 whitespace-nowrap select-none"
                      >
                        Night watch
                      </span>
                      <span
                        aria-hidden="true"
                        className="pointer-events-none invisible col-start-1 row-start-1 whitespace-nowrap select-none"
                      >
                        Daylight
                      </span>
                      <span className="col-start-1 row-start-1 whitespace-nowrap">
                        {isDark ? "Night watch" : "Daylight"}
                      </span>
                    </span>

                    <span
                      aria-hidden="true"
                      className="font-mono-tech text-[11px] text-[var(--text-muted)] opacity-40"
                    >
                      /
                    </span>

                    <span className="font-mono-tech inline-grid text-[11px] text-[var(--text-secondary)] transition-colors duration-150 group-hover:text-[var(--text-primary)]">
                      <span
                        aria-hidden="true"
                        className="pointer-events-none invisible col-start-1 row-start-1 whitespace-nowrap select-none"
                      >
                        Switch light
                      </span>
                      <span
                        aria-hidden="true"
                        className="pointer-events-none invisible col-start-1 row-start-1 whitespace-nowrap select-none"
                      >
                        Lights out
                      </span>
                      <span className="col-start-1 row-start-1 whitespace-nowrap">
                        {isDark ? "Switch light" : "Lights out"}
                      </span>
                    </span>
                  </button>
                </div>
              </div>

              {/* Explore column */}
              <div>
                <h4 className="m-0 text-[13px] font-semibold text-[var(--text-primary)]">
                  Explore
                </h4>
                <ul className="mt-3 grid gap-2 text-[13.5px] text-[var(--text-muted)]">
                  <li>
                    <a href="#games" className="transition-colors hover:text-[var(--text-primary)]">
                      Supported games
                    </a>
                  </li>
                  <li>
                    <a
                      href="#routines"
                      className="transition-colors hover:text-[var(--text-primary)]"
                    >
                      Overnight routines
                    </a>
                  </li>
                  <li>
                    <a
                      href="#performance"
                      className="transition-colors hover:text-[var(--text-primary)]"
                    >
                      Performance
                    </a>
                  </li>
                  <li>
                    <a
                      href="#privacy"
                      className="transition-colors hover:text-[var(--text-primary)]"
                    >
                      Local first
                    </a>
                  </li>
                  <li>
                    <a href="#faq" className="transition-colors hover:text-[var(--text-primary)]">
                      Common questions
                    </a>
                  </li>
                </ul>
              </div>

              {/* Community bots column */}
              <div>
                <h4 className="m-0 text-[13px] font-semibold text-[var(--text-primary)]">
                  Community bots
                </h4>
                <ul className="mt-3 grid gap-2 text-[13.5px] text-[var(--text-muted)]">
                  {COMMUNITY_BOTS.map((bot) => (
                    <li key={bot.name}>
                      <a
                        href={bot.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group inline-flex items-center gap-1 transition-colors hover:text-[var(--text-primary)]"
                      >
                        <span>{bot.name === "MaaFgo" ? "MaaFgo (Alpha)" : bot.name}</span>
                        <ArrowUpRightIcon
                          size={12}
                          className="opacity-40 transition-[opacity,transform] duration-150 ease-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-90"
                        />
                      </a>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Project column */}
              <div>
                <h4 className="m-0 text-[13px] font-semibold text-[var(--text-primary)]">
                  Project
                </h4>
                <ul className="mt-3 grid gap-2 text-[13.5px] text-[var(--text-muted)]">
                  <li>
                    <a
                      href={downloadUrl}
                      className="transition-colors hover:text-[var(--text-primary)]"
                    >
                      Windows Installer ({version})
                    </a>
                  </li>
                  <li>
                    <a
                      href={RELEASES_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group inline-flex items-center gap-1 transition-colors hover:text-[var(--text-primary)]"
                    >
                      <span>All GitHub Releases</span>
                      <ArrowUpRightIcon
                        size={12}
                        className="opacity-40 transition-[opacity,transform] duration-150 ease-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-90"
                      />
                    </a>
                  </li>
                  <li>
                    <a
                      href={BENCHMARK_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group inline-flex items-center gap-1 transition-colors hover:text-[var(--text-primary)]"
                    >
                      <span>Benchmark Report</span>
                      <ArrowUpRightIcon
                        size={12}
                        className="opacity-40 transition-[opacity,transform] duration-150 ease-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-90"
                      />
                    </a>
                  </li>
                  <li>
                    <a
                      href={REPO_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group inline-flex items-center gap-1 transition-colors hover:text-[var(--text-primary)]"
                    >
                      <span>GitHub Repository</span>
                      <ArrowUpRightIcon
                        size={12}
                        className="opacity-40 transition-[opacity,transform] duration-150 ease-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-90"
                      />
                    </a>
                  </li>
                  <li>
                    <a
                      href={`${REPO_URL}/blob/main/LICENSE`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group inline-flex items-center gap-1 transition-colors hover:text-[var(--text-primary)]"
                    >
                      <span>AGPL-3.0 License</span>
                      <ArrowUpRightIcon
                        size={12}
                        className="opacity-40 transition-[opacity,transform] duration-150 ease-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-90"
                      />
                    </a>
                  </li>
                  <li>
                    <a
                      href={`${REPO_URL}/blob/main/THIRD_PARTY_NOTICES.md`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group inline-flex items-center gap-1 transition-colors hover:text-[var(--text-primary)]"
                    >
                      <span>Third-party notices</span>
                      <ArrowUpRightIcon
                        size={12}
                        className="opacity-40 transition-[opacity,transform] duration-150 ease-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-90"
                      />
                    </a>
                  </li>
                </ul>
              </div>
            </div>
          </div>

          {/* Monumental edge-to-edge Bayer-dithered Cabinet Grotesk wordmark */}
          <div
            aria-hidden="true"
            className="w-full overflow-hidden opacity-90"
            style={{ height: "clamp(84px, 21vw, 272px)" }}
          >
            <canvas
              ref={wordmarkRef}
              id="footer-wordmark-canvas"
              className="block h-full w-full"
              style={{ imageRendering: "pixelated" }}
            />
          </div>

          {/* Tight baseline colophon bar */}
          <div className="pb-6">
            <div className="font-mono-tech mt-4 flex flex-col items-start justify-between gap-2.5 border-t border-[var(--border-rail)] pt-4 text-[11px] text-[var(--text-muted)] tabular-nums sm:flex-row sm:items-center sm:gap-4 sm:text-[11.5px]">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>Halcyon desktop hub</span>
                <span aria-hidden="true" className="opacity-40">
                  /
                </span>
                <span>Windows 10 &amp; 11</span>
                <span aria-hidden="true" className="opacity-40">
                  /
                </span>
                <span>AGPL-3.0</span>
              </div>
              <a
                href="#top"
                className="pressable group inline-flex items-center gap-1.5 rounded-full py-0.5 text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
              >
                <span>Back to top</span>
                <ArrowUpIcon
                  size={13}
                  className="transition-transform duration-200 ease-out group-hover:-translate-y-0.5"
                />
              </a>
            </div>
          </div>
        </div>
      </footer>
    </>
  );
}
