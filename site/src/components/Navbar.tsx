import { useEffect, useId, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRightIcon, ArrowUpRightIcon, HalcyonMark } from "./ui/Primitives";
import { REPO_URL } from "../data/halcyonData";
import { useActiveSection, useScrolledPast } from "../lib/sectionSpy";
import { useTheme } from "../lib/theme";

interface NavbarProps {
  version: string;
  downloadUrl: string;
}

const NAV_LINKS = [
  { id: "games", href: "#games", label: "Games", external: false },
  { id: "features", href: "#routines", label: "Features", external: false },
  { id: "performance", href: "#performance", label: "Performance", external: false },
  { id: "faq", href: "#faq", label: "FAQ", external: false },
  { id: "github", href: REPO_URL, label: "GitHub", external: true },
];

const NAVBAR_SECTION_IDS = [
  "games",
  "routines",
  "pity",
  "updates",
  "discord",
  "graphics",
  "performance",
  "privacy",
  "faq",
  "download",
] as const;

const SECTION_TO_NAV: Record<string, string | null> = {
  games: "games",
  routines: "features",
  pity: "features",
  updates: "features",
  discord: "features",
  graphics: "features",
  performance: "performance",
  privacy: "performance",
  faq: "faq",
  download: null,
};

function ThemeToggleButton({ reducedMotion }: { reducedMotion: boolean }) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";
  const rawId = useId();
  const maskId = `theme-moon-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const spring = reducedMotion
    ? { duration: 0.01 }
    : { type: "spring" as const, duration: 0.44, bounce: 0 };

  return (
    <button
      type="button"
      onClick={(e) => toggleTheme(e)}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      title={isDark ? "Switch to light mode" : "Switch to dark mode"}
      className="pressable group relative inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-[10px] border border-[var(--border-hairline)] bg-[var(--btn-secondary-bg)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
    >
      <span
        aria-hidden="true"
        className={`inline-flex items-center justify-center transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isDark ? "group-hover:rotate-[16deg]" : "group-hover:-rotate-[14deg]"
        }`}
      >
        <motion.svg
          width="17"
          height="17"
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          animate={{ rotate: isDark ? 0 : -14 }}
          transition={spring}
        >
          <defs>
            <mask id={maskId}>
              <rect x="0" y="0" width="20" height="20" fill="white" />
              <motion.circle
                fill="black"
                initial={false}
                animate={
                  isDark
                    ? { cx: 20, cy: 0, r: 4.6 }
                    : { cx: 13.6, cy: 6.4, r: 5.7 }
                }
                transition={spring}
              />
            </mask>
          </defs>

          {/* Celestial core: morphs seamlessly from sun disc into crescent moon */}
          <motion.circle
            cx="10"
            cy="10"
            fill="currentColor"
            mask={`url(#${maskId})`}
            initial={false}
            animate={{ r: isDark ? 3.8 : 6.7 }}
            transition={spring}
          />

          {/* 8 solar rays: fan out smoothly on dark mode, spiral inward on light mode */}
          <motion.g
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            style={{ transformOrigin: "10px 10px" }}
            initial={false}
            animate={
              isDark
                ? { rotate: 0, scale: 1, opacity: 1 }
                : { rotate: -55, scale: 0.35, opacity: 0 }
            }
            transition={
              reducedMotion
                ? { duration: 0.01 }
                : {
                    rotate: spring,
                    scale: spring,
                    opacity: { duration: 0.18, ease: [0.22, 1, 0.36, 1] },
                  }
            }
          >
            <line x1="10" y1="1.9" x2="10" y2="3.7" />
            <line x1="10" y1="16.3" x2="10" y2="18.1" />
            <line x1="1.9" y1="10" x2="3.7" y2="10" />
            <line x1="16.3" y1="10" x2="18.1" y2="10" />
            <line x1="4.27" y1="4.27" x2="5.55" y2="5.55" />
            <line x1="14.45" y1="14.45" x2="15.73" y2="15.73" />
            <line x1="15.73" y1="4.27" x2="14.45" y2="5.55" />
            <line x1="5.55" y1="14.45" x2="4.27" y2="15.73" />
          </motion.g>
        </motion.svg>
      </span>
    </button>
  );
}

/**
 * ReactBits-inspired Concentric Glass Navbar (0 CLS, GPU-composited):
 * - Desktop (`lg+`): Single centered concentric rounded-rectangle bar (`max-w-[1040px] x 52px`,
 *   `rounded-[14px]`, `pl-4 pr-2`) with exact 8px concentric inset around `h-9 rounded-[10px]`
 *   theme toggle & Download CTA, zero horizontal sliding transforms (eliminates WebKit trail
 *   artifacts and 1024px edge collisions), plus spring hover pill and active section indicator.
 * - Mobile / Tablet (`< lg`): Floating concentric rounded-rectangle glass bar (`rounded-[14px]`,
 *   `h-[52px]`, `mx-4 sm:mx-8 mt-3`) with matched `h-9 rounded-[10px]` theme toggle, always-ready
 *   Download button, spring-morphing 2-bar menu toggle, and matching floating menu card.
 */
export function Navbar({ version, downloadUrl }: NavbarProps) {
  const scrolled = useScrolledPast(36);
  const rawSection = useActiveSection(NAVBAR_SECTION_IDS, {
    minScrollY: 240,
    offsetRatio: 0.36,
    defaultId: null,
  });
  const activeSection = rawSection ? (SECTION_TO_NAV[rawSection] ?? null) : null;
  const [mobileOpen, setMobileOpen] = useState(false);
  const [hoveredLink, setHoveredLink] = useState<string | null>(null);
  const reducedMotion = Boolean(useReducedMotion());

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  const pillActive = scrolled || mobileOpen;

  return (
    <>
      {/* Top gradient scrim on ALL viewports so scrolled text never flashes above the floating bar */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-x-0 top-0 z-40 h-20 transition-opacity duration-350 ease-out ${
          pillActive ? "opacity-100" : "opacity-0"
        }`}
        style={{ background: "var(--nav-scrim)" }}
      />

      {/* ==================== DESKTOP CONCENTRIC FLOATING BAR (lg+) ==================== */}
      <header className="nav-enter fixed inset-x-0 top-0 z-50 hidden pt-3.5 lg:block">
        <div className="mx-auto max-w-[1088px] px-6 xl:px-8">
          <div className="relative grid h-[52px] grid-cols-[1fr_auto_1fr] items-center rounded-[14px] pl-4 pr-2">
            {/* Dedicated opacity-only glass backdrop layer: zero horizontal slide = zero WebKit repaint trails */}
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 rounded-[14px] border border-[var(--nav-border)] bg-[var(--nav-surface)] backdrop-blur-md transition-opacity duration-300 ease-out ${
                pillActive ? "opacity-100" : "opacity-0"
              }`}
              style={{ boxShadow: "var(--nav-shadow)", transform: "translateZ(0)" }}
            />

            <div className="relative z-10 justify-self-start">
              <a
                href="#top"
                className="pressable group inline-flex items-center gap-2 rounded-[10px] py-1 text-[16.5px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]"
              >
                <span className="transition-transform duration-300 ease-out group-hover:rotate-[-8deg] group-hover:scale-105">
                  <HalcyonMark size={24} />
                </span>
                <span>halcyon</span>
              </a>
            </div>

            <nav
              aria-label="Primary"
              onPointerLeave={() => setHoveredLink(null)}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setHoveredLink(null);
                }
              }}
              className="relative z-10 flex items-center gap-0 justify-self-center"
            >
              {NAV_LINKS.map((link) => {
                const isHovered = hoveredLink === link.id;
                const isCurrent = !link.external && activeSection === link.id;
                return (
                  <a
                    key={link.id}
                    href={link.href}
                    target={link.external ? "_blank" : undefined}
                    rel={link.external ? "noopener noreferrer" : undefined}
                    aria-current={isCurrent ? "location" : undefined}
                    onPointerEnter={() => setHoveredLink(link.id)}
                    onFocus={() => setHoveredLink(link.id)}
                    className={`pressable relative rounded-[9px] px-3.5 py-2 text-[13.5px] font-medium transition-colors duration-150 ${
                      isCurrent
                        ? "text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {isHovered && (
                      <motion.span
                        layoutId="nav-hover-pill"
                        transition={
                          reducedMotion
                            ? { duration: 0.1 }
                            : { type: "spring", duration: 0.3, bounce: 0 }
                        }
                        className="pointer-events-none absolute inset-0 rounded-[9px]"
                        style={{ backgroundColor: "var(--nav-hover-pill)" }}
                      />
                    )}
                    <span className="relative z-10">{link.label}</span>
                    {isCurrent && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute right-3.5 bottom-[4px] left-3.5 h-[1.5px] rounded-full bg-[var(--accent-planet)]"
                      />
                    )}
                  </a>
                );
              })}
            </nav>

            <div className="relative z-10 flex items-center gap-2 justify-self-end">
              <ThemeToggleButton reducedMotion={reducedMotion} />
              <a
                href={downloadUrl}
                className="pressable btn-cta-lift inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-[10px] bg-[var(--btn-primary-bg)] px-4 text-[13.5px] font-semibold text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
              >
                <span>Download</span>
                <span className="font-mono-tech text-[11.5px] font-medium opacity-70 tabular-nums">
                  {version}
                </span>
              </a>
            </div>
          </div>
        </div>
      </header>

      {/* ==================== MOBILE / TABLET FLOATING CONCENTRIC BAR (< lg) ==================== */}
      <header className="nav-enter fixed inset-x-0 top-0 z-50 lg:hidden">
        <div className="mx-4 mt-3 sm:mx-8">
          <div className="relative flex h-[52px] items-center justify-between gap-2 rounded-[14px] pl-3.5 pr-2">
            {/* Dedicated opacity-only glass backdrop layer: prevents iOS/Chromium layer rebuild flicker */}
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 rounded-[14px] border border-[var(--nav-border)] bg-[var(--nav-surface)] backdrop-blur-md transition-opacity duration-250 ease-out ${
                pillActive ? "opacity-100" : "opacity-0"
              }`}
              style={{
                boxShadow: "var(--nav-mobile-shadow)",
                transform: "translateZ(0)",
              }}
            />

            {/* Left: Brand */}
            <a
              href="#top"
              onClick={() => setMobileOpen(false)}
              className="pressable relative z-10 inline-flex shrink-0 items-center gap-2 rounded-[10px] py-1 text-[16px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]"
            >
              <HalcyonMark size={22} />
              <span>halcyon</span>
            </a>

            {/* Right: Matched h-9 rounded-[10px] concentric utility cluster */}
            <div className="relative z-10 flex shrink-0 items-center gap-1.5">
              <ThemeToggleButton reducedMotion={reducedMotion} />

              <a
                href={downloadUrl}
                onClick={() => setMobileOpen(false)}
                className="pressable inline-flex h-9 items-center rounded-[10px] bg-[var(--btn-primary-bg)] px-3.5 text-[13px] font-semibold text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
              >
                Download
              </a>

              <button
                type="button"
                aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
                aria-expanded={mobileOpen}
                onClick={() => setMobileOpen((o) => !o)}
                className="pressable inline-flex h-9 w-9 shrink-0 cursor-pointer flex-col items-center justify-center gap-[5px] rounded-[10px] border border-[var(--border-hairline)] bg-[var(--btn-secondary-bg)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
              >
                <motion.span
                  aria-hidden="true"
                  animate={mobileOpen ? { rotate: 45, y: 3.25 } : { rotate: 0, y: 0 }}
                  transition={
                    reducedMotion
                      ? { duration: 0.1 }
                      : { type: "spring", duration: 0.28, bounce: 0 }
                  }
                  className="block h-[1.6px] w-[16px] rounded-full bg-current"
                />
                <motion.span
                  aria-hidden="true"
                  animate={mobileOpen ? { rotate: -45, y: -3.25 } : { rotate: 0, y: 0 }}
                  transition={
                    reducedMotion
                      ? { duration: 0.1 }
                      : { type: "spring", duration: 0.28, bounce: 0 }
                  }
                  className="block h-[1.6px] w-[16px] rounded-full bg-current"
                />
              </button>
            </div>
          </div>
        </div>

        {/* Backdrop scrim */}
        <AnimatePresence initial={false}>
          {mobileOpen && (
            <motion.div
              key="mobile-scrim"
              aria-hidden="true"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease: "easeOut" }}
              onClick={() => setMobileOpen(false)}
              className="fixed inset-0 -z-10 backdrop-blur-sm"
              style={{ backgroundColor: "var(--drawer-scrim)" }}
            />
          )}
        </AnimatePresence>

        {/* Floating concentric mobile menu card with exact matched margins */}
        <AnimatePresence initial={false}>
          {mobileOpen && (
            <motion.div
              key="mobile-card"
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
              transition={
                reducedMotion
                  ? { duration: 0.14 }
                  : { type: "spring", duration: 0.34, bounce: 0 }
              }
              style={{
                transformOrigin: "top center",
                boxShadow: "var(--drawer-shadow)",
              }}
              className="mx-4 mt-2 overflow-hidden rounded-[16px] border border-[var(--nav-border)] bg-[var(--nav-drawer)] backdrop-blur-md sm:mx-8"
            >
              <nav aria-label="Mobile" className="px-4 pt-2 pb-4 sm:px-5">
                <div className="divide-y divide-[var(--border-subtle)]">
                  {NAV_LINKS.filter((l) => !l.external).map((link, idx) => {
                    const isCurrent = activeSection === link.id;
                    return (
                      <motion.a
                        key={link.id}
                        href={link.href}
                        onClick={() => setMobileOpen(false)}
                        initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{
                          duration: 0.22,
                          delay: reducedMotion ? 0 : idx * 0.035,
                          ease: [0.22, 1, 0.36, 1],
                        }}
                        className="pressable flex items-center justify-between py-3.5 text-[15.5px] font-medium text-[var(--text-primary)]"
                      >
                        <span className="flex items-center gap-2.5">
                          <span
                            aria-hidden="true"
                            className={`h-1.5 w-1.5 rounded-full transition-colors ${
                              isCurrent
                                ? "bg-[var(--accent-planet)]"
                                : "bg-[var(--text-subtle)]/35"
                            }`}
                          />
                          <span
                            className={
                              isCurrent
                                ? "text-[var(--text-primary)]"
                                : "text-[var(--text-secondary)]"
                            }
                          >
                            {link.label}
                          </span>
                        </span>
                        <ArrowRightIcon size={14} className="text-[var(--text-subtle)]" />
                      </motion.a>
                    );
                  })}
                </div>

                <div className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <a
                    href={downloadUrl}
                    onClick={() => setMobileOpen(false)}
                    className="pressable flex h-10 items-center justify-center gap-2 rounded-[10px] bg-[var(--btn-primary-bg)] px-4 text-[14px] font-semibold text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
                  >
                    <span>Download for Windows</span>
                    <span className="font-mono-tech text-[12px] opacity-70 tabular-nums">
                      {version}
                    </span>
                  </a>
                  <a
                    href={REPO_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setMobileOpen(false)}
                    className="pressable flex h-10 items-center justify-center gap-1.5 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--btn-secondary-bg)] px-4 text-[13.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--btn-secondary-hover)]"
                  >
                    <span>View on GitHub</span>
                    <ArrowUpRightIcon size={13} className="opacity-70" />
                  </a>
                </div>
              </nav>
            </motion.div>
          )}
        </AnimatePresence>
      </header>
    </>
  );
}
