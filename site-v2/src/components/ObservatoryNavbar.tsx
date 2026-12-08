import { useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowRightIcon,
  ChevronDownIcon,
  HalcyonMark,
} from "@site/components/ui/Primitives";
import { REPO_URL } from "@site/data/halcyonData";
import { useScrolledPast } from "@site/lib/sectionSpy";
import { useTheme } from "@site/lib/theme";

export type ObservatoryChapterId =
  | "hero"
  | "games"
  | "routines"
  | "pity"
  | "updates"
  | "discord"
  | "graphics"
  | "specs"
  | "faq"
  | "finale";

interface ObservatoryNavbarProps {
  downloadUrl: string;
  exeSize: string;
  msiUrl: string;
  msiSize: string;
  releaseNotesUrl: string;
  activeChapter: ObservatoryChapterId;
  onJumpTo: (id: string) => void;
}

interface NavItem {
  id: string;
  label: string;
  chapters: readonly ObservatoryChapterId[];
}

const NAV_ITEMS: readonly NavItem[] = [
  { id: "games", label: "Games", chapters: ["games"] },
  {
    id: "routines",
    label: "Features",
    chapters: ["routines", "pity", "updates", "discord", "graphics"],
  },
  { id: "specs", label: "Performance", chapters: ["specs"] },
  { id: "faq", label: "FAQ", chapters: ["faq"] },
];

function ThemeToggleButton({ reducedMotion }: { reducedMotion: boolean }) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";
  const rawId = useId();
  const maskId = `obs-theme-moon-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const spring = reducedMotion
    ? { duration: 0.01 }
    : { type: "spring" as const, duration: 0.44, bounce: 0 };

  return (
    <button
      type="button"
      onClick={(e) => toggleTheme(e)}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      title={isDark ? "Switch to light mode" : "Switch to dark mode"}
      className="pressable group relative inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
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

          <motion.circle
            cx="10"
            cy="10"
            fill="currentColor"
            mask={`url(#${maskId})`}
            initial={false}
            animate={{ r: isDark ? 3.8 : 6.7 }}
            transition={spring}
          />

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

function DownloadDropdown({
  downloadUrl,
  exeSize,
  msiUrl,
  msiSize,
  releaseNotesUrl,
  reducedMotion,
  compact = false,
  onSelect,
}: {
  downloadUrl: string;
  exeSize: string;
  msiUrl: string;
  msiSize: string;
  releaseNotesUrl: string;
  reducedMotion: boolean;
  compact?: boolean;
  onSelect?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const handlePick = () => {
    setOpen(false);
    onSelect?.();
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        data-nav-download="true"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`pressable inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--btn-primary-bg)] font-semibold text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] ${
          compact ? "px-3 text-[12.5px]" : "px-3.5 text-[13px]"
        }`}
      >
        <span>Download</span>
        <ChevronDownIcon
          size={11}
          className={`opacity-75 transition-transform duration-150 ease-out ${open ? "rotate-180" : ""}`}
        />
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            role="menu"
            aria-label="Choose Windows installer"
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: reducedMotion ? 0.08 : 0.16, ease: [0.22, 1, 0.36, 1] }}
            style={{ transformOrigin: "top right", boxShadow: "var(--surface-shadow)" }}
            className="absolute top-full right-0 z-50 mt-2 w-[248px] overflow-hidden rounded-xl border border-[var(--v2-glass-border)] bg-[var(--bg-surface)] p-1.5"
          >
            <a
              role="menuitem"
              href={downloadUrl}
              onClick={handlePick}
              className="flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors duration-150 hover:bg-[var(--bg-hover)]"
            >
              <div className="min-w-0">
                <div className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                  EXE Installer
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">Recommended setup</div>
              </div>
              <span className="font-mono-tech shrink-0 text-[11px] font-medium text-[var(--text-secondary)] tabular-nums">
                {exeSize}
              </span>
            </a>

            <a
              role="menuitem"
              href={msiUrl}
              onClick={handlePick}
              className="flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors duration-150 hover:bg-[var(--bg-hover)]"
            >
              <div className="min-w-0">
                <div className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                  MSI Installer
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">Windows package</div>
              </div>
              <span className="font-mono-tech shrink-0 text-[11px] font-medium text-[var(--text-secondary)] tabular-nums">
                {msiSize}
              </span>
            </a>

            <div className="my-1 border-t border-[var(--v2-hud-line)]" />

            <a
              role="menuitem"
              href={releaseNotesUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handlePick}
              className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--text-muted)] transition-colors duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <span>View latest release notes</span>
              <ArrowRightIcon size={11} className="opacity-65" />
            </a>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Flush full-bleed hairline top bar (no floating pill, no decorative telemetry tags).
 */
export function ObservatoryNavbar({
  downloadUrl,
  exeSize,
  msiUrl,
  msiSize,
  releaseNotesUrl,
  activeChapter,
  onJumpTo,
}: ObservatoryNavbarProps) {
  const scrolled = useScrolledPast(24);
  const [mobileOpen, setMobileOpen] = useState(false);
  const reducedMotion = Boolean(useReducedMotion());

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  const solid = scrolled || mobileOpen;

  const handleNavClick = (id: string, e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    setMobileOpen(false);
    onJumpTo(id);
  };

  return (
    <header
      className="nav-enter fixed inset-x-0 top-0 z-50 transition-[background-color,border-color] duration-200 ease-out"
      style={{
        backgroundColor: solid ? "var(--v2-dock-bg)" : "transparent",
        borderBottom: solid
          ? "1px solid var(--v2-hud-line)"
          : "1px solid transparent",
      }}
    >
      {/* Desktop flush bar (lg+) */}
      <div className="mx-auto hidden h-[60px] max-w-[1320px] grid-cols-[1fr_auto_1fr] items-center px-6 lg:grid lg:px-10 xl:px-12">
        <a
          href="#top"
          onClick={(e) => handleNavClick("top", e)}
          className="pressable group inline-flex shrink-0 items-center gap-2 justify-self-start py-1 text-[16px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]"
        >
          <span className="transition-transform duration-300 ease-out group-hover:rotate-[-8deg] group-hover:scale-105">
            <HalcyonMark size={22} />
          </span>
          <span>halcyon</span>
        </a>

        <nav
          aria-label="Primary navigation"
          className="flex items-center gap-1 justify-self-center"
        >
          {NAV_ITEMS.map((item) => {
            const isCurrent = item.chapters.includes(activeChapter);
            return (
              <a
                key={item.id}
                href={`#${item.id}`}
                aria-current={isCurrent ? "location" : undefined}
                onClick={(e) => handleNavClick(item.id, e)}
                className={`pressable relative px-3.5 py-2 text-[13.5px] font-medium whitespace-nowrap transition-colors duration-150 ${
                  isCurrent
                    ? "text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span>{item.label}</span>
                {isCurrent && (
                  <motion.span
                    layoutId="obs-nav-active-underline"
                    aria-hidden="true"
                    transition={
                      reducedMotion
                        ? { duration: 0.08 }
                        : { type: "spring", duration: 0.32, bounce: 0 }
                    }
                    className="pointer-events-none absolute right-3.5 bottom-0 left-3.5 h-[1.5px] bg-[var(--accent-planet)]"
                  />
                )}
              </a>
            );
          })}

          <a
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="pressable inline-flex items-center px-3.5 py-2 text-[13.5px] font-medium whitespace-nowrap text-[var(--text-secondary)] transition-colors duration-150 hover:text-[var(--text-primary)]"
          >
            GitHub
          </a>
        </nav>

        <div className="flex items-center gap-3 justify-self-end">
          <ThemeToggleButton reducedMotion={reducedMotion} />
          <DownloadDropdown
            downloadUrl={downloadUrl}
            exeSize={exeSize}
            msiUrl={msiUrl}
            msiSize={msiSize}
            releaseNotesUrl={releaseNotesUrl}
            reducedMotion={reducedMotion}
          />
        </div>
      </div>

      {/* Mobile / Tablet flush bar (< lg) */}
      <div className="flex h-[56px] items-center justify-between gap-2 px-5 sm:px-8 lg:hidden">
        <a
          href="#top"
          onClick={(e) => handleNavClick("top", e)}
          className="pressable inline-flex shrink-0 items-center gap-2 py-1 text-[15.5px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]"
        >
          <HalcyonMark size={21} />
          <span>halcyon</span>
        </a>

        <div className="flex shrink-0 items-center gap-2">
          <ThemeToggleButton reducedMotion={reducedMotion} />

          <DownloadDropdown
            downloadUrl={downloadUrl}
            exeSize={exeSize}
            msiUrl={msiUrl}
            msiSize={msiSize}
            releaseNotesUrl={releaseNotesUrl}
            reducedMotion={reducedMotion}
            compact
            onSelect={() => setMobileOpen(false)}
          />

          <button
            type="button"
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((o) => !o)}
            className="pressable inline-flex h-8 w-8 shrink-0 cursor-pointer flex-col items-center justify-center gap-[5px] text-[var(--text-primary)]"
          >
            <motion.span
              aria-hidden="true"
              animate={mobileOpen ? { rotate: 45, y: 3.25 } : { rotate: 0, y: 0 }}
              transition={
                reducedMotion
                  ? { duration: 0.08 }
                  : { type: "spring", duration: 0.28, bounce: 0 }
              }
              className="block h-[1.6px] w-[16px] rounded-full bg-current"
            />
            <motion.span
              aria-hidden="true"
              animate={mobileOpen ? { rotate: -45, y: -3.25 } : { rotate: 0, y: 0 }}
              transition={
                reducedMotion
                  ? { duration: 0.08 }
                  : { type: "spring", duration: 0.28, bounce: 0 }
              }
              className="block h-[1.6px] w-[16px] rounded-full bg-current"
            />
          </button>
        </div>
      </div>

      {/* Full-bleed mobile navigation sheet */}
      <AnimatePresence initial={false}>
        {mobileOpen && (
          <motion.div
            key="obs-mobile-sheet"
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="border-t border-[var(--v2-hud-line)] px-5 pt-2 pb-5 sm:px-8 lg:hidden"
            style={{ backgroundColor: "var(--v2-dock-bg)" }}
          >
            <nav aria-label="Mobile navigation" className="divide-y divide-[var(--v2-hud-line)]">
              {NAV_ITEMS.map((item) => {
                const isCurrent = item.chapters.includes(activeChapter);
                return (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    onClick={(e) => handleNavClick(item.id, e)}
                    className="pressable flex items-center justify-between py-3.5 text-[15px] font-medium"
                  >
                    <span
                      className={
                        isCurrent ? "text-[var(--text-primary)]" : "text-[var(--text-secondary)]"
                      }
                    >
                      {item.label}
                    </span>
                    <ArrowRightIcon size={14} className="text-[var(--text-subtle)]" />
                  </a>
                );
              })}
            </nav>

            <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-[var(--v2-hud-line)] pt-4 text-[13.5px]">
              <a
                href={downloadUrl}
                onClick={() => setMobileOpen(false)}
                className="font-semibold text-[var(--text-primary)] underline decoration-[var(--accent-planet)] underline-offset-4"
              >
                EXE Installer ({exeSize})
              </a>
              <a
                href={msiUrl}
                onClick={() => setMobileOpen(false)}
                className="font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                MSI Installer ({msiSize})
              </a>
              <a
                href={REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMobileOpen(false)}
                className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                GitHub
              </a>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
