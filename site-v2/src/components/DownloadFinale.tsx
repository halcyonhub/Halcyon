import { useEffect, useLayoutEffect, useRef, type MouseEvent } from "react";
import {
  ArrowUpIcon,
  HalcyonMark,
  TactileDownloadButton,
} from "@site/components/ui/Primitives";
import { ScrollReveal } from "@site/components/ui/ScrollReveal";
import {
  BENCHMARK_URL,
  COMMUNITY_BOTS,
  RELEASES_URL,
  REPO_URL,
} from "@site/data/halcyonData";
import {
  mountBayerPlanetCanvas,
  mountBayerWordmarkCanvas,
  type BayerCanvasHandle,
} from "@site/lib/bayerHorizonEngine";
import { useTheme } from "@site/lib/theme";

interface DownloadFinaleProps {
  downloadUrl: string;
  exeSize: string;
  msiUrl: string;
  msiSize: string;
  releaseNotesUrl: string;
  onNavigate?: (id: string) => void;
  onBackToTop: () => void;
}

const EXPLORE_LINKS = [
  { id: "games", label: "Games" },
  { id: "routines", label: "Features" },
  { id: "specs", label: "Performance" },
  { id: "faq", label: "FAQ" },
] as const;

/**
 * Finale: High-resolution Bayer 8x8 rising ringed planet horizon flowing into
 * a grounded footer with the bottom-peeking cropped `halcyon` wordmark.
 */
export function DownloadFinale({
  downloadUrl,
  exeSize,
  msiUrl,
  msiSize,
  releaseNotesUrl,
  onNavigate,
  onBackToTop,
}: DownloadFinaleProps) {
  const horizonRef = useRef<HTMLCanvasElement | null>(null);
  const wordmarkRef = useRef<HTMLCanvasElement | null>(null);
  const horizonHandleRef = useRef<BayerCanvasHandle | null>(null);
  const wordmarkHandleRef = useRef<BayerCanvasHandle | null>(null);
  const { theme } = useTheme();

  useLayoutEffect(() => {
    const isLight = theme === "light";
    horizonHandleRef.current?.repaint(isLight);
    wordmarkHandleRef.current?.repaint(isLight);
  }, [theme]);

  useEffect(() => {
    const canvas = horizonRef.current;
    if (!canvas) return;
    const handle = mountBayerPlanetCanvas(canvas, "hd");
    horizonHandleRef.current = handle;
    return () => {
      horizonHandleRef.current = null;
      handle?.dispose();
    };
  }, []);

  useEffect(() => {
    const canvas = wordmarkRef.current;
    if (!canvas) return;
    const handle = mountBayerWordmarkCanvas(canvas, "peek");
    wordmarkHandleRef.current = handle;
    return () => {
      wordmarkHandleRef.current = null;
      handle.dispose();
    };
  }, []);

  const handleExploreClick = (e: MouseEvent<HTMLAnchorElement>, sectionId: string) => {
    if (!onNavigate) return;
    e.preventDefault();
    onNavigate(sectionId);
  };

  return (
    <>
      {/* Part A: High-Resolution Bayer 8x8 Rising Ringed Planet Horizon */}
      <section
        id="download"
        aria-labelledby="download-heading"
        className="relative z-10 min-h-[560px] overflow-hidden sm:min-h-[640px] lg:min-h-[720px]"
      >
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <canvas
            ref={horizonRef}
            id="v2-horizon-canvas"
            data-planet-style="bayer-hd"
            aria-hidden="true"
            className="h-full w-full"
            style={{
              imageRendering: "pixelated",
              maskImage:
                "linear-gradient(to bottom, transparent 0%, rgba(15, 23, 42, 1) 24%, rgba(15, 23, 42, 1) 100%)",
              WebkitMaskImage:
                "linear-gradient(to bottom, transparent 0%, rgba(15, 23, 42, 1) 24%, rgba(15, 23, 42, 1) 100%)",
            }}
          />
        </div>

        <div className="relative z-10 mx-auto max-w-[1320px] px-6 pt-16 pb-64 sm:px-8 sm:pt-20 sm:pb-76 lg:px-12 lg:pt-20 lg:pb-[400px]">
          <ScrollReveal className="mx-auto flex max-w-[740px] flex-col items-center text-center">
            <h2
              id="download-heading"
              className="font-display v2-readable-text text-balance text-[2.45rem] leading-[1.0] font-bold tracking-[-0.046em] text-[var(--text-primary)] sm:text-[3.5rem] lg:text-[4.15rem]"
            >
              Calm mornings start here.
            </h2>
            <p className="v2-readable-text mt-4 max-w-[560px] text-balance text-[15.5px] leading-[1.58] text-[var(--text-secondary)] sm:text-[16.5px]">
              Free for Windows 10 &amp; 11. Set up once in three minutes.
            </p>

            <div className="mt-7 flex flex-wrap items-center justify-center gap-3 sm:mt-8">
              <TactileDownloadButton
                href={downloadUrl}
                label="EXE Installer"
                version={exeSize}
              />
              <TactileDownloadButton
                href={msiUrl}
                label="MSI Installer"
                version={msiSize}
                variant="secondary"
              />
            </div>

            <div className="v2-readable-text mt-4">
              <a
                href={releaseNotesUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono-tech text-[12px] text-[var(--text-secondary)] underline decoration-[var(--border-strong)] underline-offset-4 transition-colors hover:text-[var(--text-primary)]"
              >
                View latest release notes
              </a>
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* Part B: Clean grounded footer with bottom-peeking cropped `halcyon` wordmark (pb-0) */}
      <footer className="relative z-10 overflow-hidden border-t border-[var(--border-rail)] bg-[var(--bg-canvas-deep)] pb-0">
        <div className="mx-auto max-w-[1320px] px-5 pt-12 sm:px-8 lg:px-10 xl:px-12">
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1.35fr)_repeat(3,minmax(0,0.65fr))]">
            <div className="max-w-[380px]">
              <button
                type="button"
                onClick={onBackToTop}
                className="pressable inline-flex cursor-pointer items-center gap-2.5 text-[18px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]"
              >
                <HalcyonMark size={24} />
                <span>halcyon</span>
              </button>
              <p className="mt-3 text-pretty text-[14px] leading-[1.58] text-[var(--text-secondary)]">
                Calm Windows hub for overnight gacha dailies, pre-launch config,
                and unified game profiles.
              </p>
              <p className="mt-2.5 text-pretty text-[13px] leading-[1.58] text-[var(--text-muted)]">
                Not affiliated with HoYoverse, Hypergryph, Gryphline, Shift Up, B.I.A.V. Studio,
                Kuro Games, or Aniplex&nbsp;/&nbsp;Lasengle.
              </p>
            </div>

            <div>
              <h4 className="m-0 text-[13px] font-semibold text-[var(--text-primary)]">
                Explore
              </h4>
              <ul className="mt-3 grid gap-2 text-[13.5px] text-[var(--text-muted)]">
                {EXPLORE_LINKS.map((link) => (
                  <li key={link.id}>
                    <a
                      href={`#${link.id}`}
                      onClick={(e) => handleExploreClick(e, link.id)}
                      className="transition-colors hover:text-[var(--text-primary)]"
                    >
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>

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
                      className="transition-colors hover:text-[var(--text-primary)]"
                    >
                      {bot.name}
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h4 className="m-0 text-[13px] font-semibold text-[var(--text-primary)]">
                Project
              </h4>
              <ul className="mt-3 grid gap-2 text-[13.5px] text-[var(--text-muted)]">
                <li>
                  <a
                    href={REPO_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="transition-colors hover:text-[var(--text-primary)]"
                  >
                    GitHub
                  </a>
                </li>
                <li>
                  <a
                    href={RELEASES_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="transition-colors hover:text-[var(--text-primary)]"
                  >
                    Releases
                  </a>
                </li>
                <li>
                  <a
                    href={BENCHMARK_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="transition-colors hover:text-[var(--text-primary)]"
                  >
                    Benchmarks
                  </a>
                </li>
                <li>
                  <a
                    href={`${REPO_URL}/blob/main/LICENSE`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="transition-colors hover:text-[var(--text-primary)]"
                  >
                    License
                  </a>
                </li>
                <li>
                  <a
                    href={`${REPO_URL}/blob/main/THIRD_PARTY_NOTICES.md`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="transition-colors hover:text-[var(--text-primary)]"
                  >
                    Third-party notices
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div
            data-footer-colophon="true"
            className="font-mono-tech mt-10 flex items-center justify-between gap-4 border-t border-[var(--v2-hud-line)] pt-4 text-[11px] text-[var(--text-muted)] tabular-nums sm:text-[11.5px]"
          >
            <span>© 2026 zenri</span>
            <button
              type="button"
              onClick={onBackToTop}
              className="pressable group inline-flex cursor-pointer items-center gap-1.5 rounded-full py-0.5 text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
            >
              <span>Back to top</span>
              <ArrowUpIcon
                size={13}
                className="transition-transform duration-200 ease-out group-hover:-translate-y-0.5"
              />
            </button>
          </div>
        </div>

        {/* Monumental Bayer `halcyon` wordmark flush against the page floor — intentionally half cut off / peeking */}
        <div
          aria-hidden="true"
          data-wordmark-peek="true"
          className="mx-auto mt-6 w-full max-w-[1320px] overflow-hidden px-5 opacity-90 sm:px-8 lg:px-10 xl:px-12"
          style={{ height: "clamp(54px, 12.2vw, 162px)" }}
        >
          <canvas
            ref={wordmarkRef}
            id="v2-footer-wordmark-canvas"
            className="block h-full w-full"
            style={{ imageRendering: "pixelated" }}
          />
        </div>
      </footer>
    </>
  );
}
