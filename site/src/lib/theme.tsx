import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";

export type Theme = "dark" | "light";

export type ThemeToggleOrigin =
  | ReactMouseEvent<HTMLElement>
  | { x: number; y: number };

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: (origin?: ThemeToggleOrigin) => void;
  setTheme: (next: Theme) => void;
}

interface ViewTransitionLike {
  ready: Promise<void>;
  finished: Promise<void>;
  skipTransition?: () => void;
}

type DocumentWithVT = Document & {
  startViewTransition?: (callback: () => void | Promise<void>) => ViewTransitionLike;
};

const STORAGE_KEY = "halcyon-theme";
const THEME_COLOR_DARK = "#090B10";
const THEME_COLOR_LIGHT = "#F5F7FB";

const ThemeContext = createContext<ThemeContextValue>({
  theme: "dark",
  toggleTheme: () => {},
  setTheme: () => {},
});

function readInitialTheme(): Theme {
  if (typeof window === "undefined") return "dark";
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "light") return "light";
    if (stored === "dark") return "dark";
  } catch {
    // Ignore storage errors in restricted browsing contexts
  }
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function updateThemeMeta(theme: Theme) {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", theme === "light" ? THEME_COLOR_LIGHT : THEME_COLOR_DARK);
  }
}

function resolveOrigin(origin?: ThemeToggleOrigin): { x: number; y: number } {
  if (origin && "currentTarget" in origin && origin.currentTarget) {
    const rect = origin.currentTarget.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      };
    }
    if (typeof origin.clientX === "number" && (origin.clientX > 0 || origin.clientY > 0)) {
      return { x: origin.clientX, y: origin.clientY };
    }
  } else if (origin && "x" in origin && "y" in origin) {
    return { x: origin.x, y: origin.y };
  }
  return {
    x: typeof window !== "undefined" ? window.innerWidth - 96 : 0,
    y: 40,
  };
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(readInitialTheme);
  const themeRef = useRef<Theme>(theme);
  themeRef.current = theme;
  const rafRef = useRef<number>(0);
  const activeTransitionRef = useRef<ViewTransitionLike | null>(null);
  const lastVtStartRef = useRef<number>(0);

  // Sync DOM attributes on initial mount without triggering transition suppression
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    updateThemeMeta(theme);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const commitDomTheme = useCallback((next: Theme) => {
    const root = document.documentElement;
    root.dataset.theme = next;
    updateThemeMeta(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const applyThemeInstant = useCallback(
    (next: Theme) => {
      if (typeof document === "undefined") return;
      const root = document.documentElement;

      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }

      // Suppress transitions during theme swap so every surface switches in one crisp frame
      root.setAttribute("data-theme-switching", "");
      commitDomTheme(next);

      // Force synchronous layout flush before re-enabling transitions on next frame
      void root.offsetHeight;

      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        root.removeAttribute("data-theme-switching");
      });
    },
    [commitDomTheme]
  );

  const setTheme = useCallback(
    (next: Theme) => {
      if (themeRef.current === next) return;
      themeRef.current = next;
      applyThemeInstant(next);
      setThemeState(next);
    },
    [applyThemeInstant]
  );

  const toggleTheme = useCallback(
    (origin?: ThemeToggleOrigin) => {
      const next: Theme = themeRef.current === "dark" ? "light" : "dark";
      themeRef.current = next;

      if (typeof document === "undefined" || typeof window === "undefined") {
        setThemeState(next);
        return;
      }

      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const docWithVT = document as DocumentWithVT;

      if (reducedMotion || typeof docWithVT.startViewTransition !== "function") {
        applyThemeInstant(next);
        setThemeState(next);
        return;
      }

      // If another transition is mid-flight or just skipped (rapid clicking), skip it and
      // snap directly so rapid toggling stays instant and never stacks concurrent VT captures.
      const now = performance.now();
      if (activeTransitionRef.current || now - lastVtStartRef.current < 650) {
        if (activeTransitionRef.current) {
          try {
            activeTransitionRef.current.skipTransition?.();
          } catch {
            // Ignore skip errors on already-finished transitions
          }
        }
        applyThemeInstant(next);
        setThemeState(next);
        return;
      }
      lastVtStartRef.current = now;

      const { x, y } = resolveOrigin(origin);
      const endRadius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      );

      const root = document.documentElement;
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }

      let transition: ViewTransitionLike;
      try {
        transition = docWithVT.startViewTransition(async () => {
          root.setAttribute("data-theme-switching", "");
          try {
            commitDomTheme(next);
            flushSync(() => {
              setThemeState(next);
            });
            // Flush one microtask so MutationObserver canvases redraw synchronously before
            // Chromium captures ::view-transition-new(root). Never await requestAnimationFrame
            // here because rendering/rAF is paused until the update callback resolves.
            await Promise.resolve();
            void root.offsetHeight;
          } finally {
            root.removeAttribute("data-theme-switching");
          }
        });
      } catch {
        applyThemeInstant(next);
        setThemeState(next);
        return;
      }

      activeTransitionRef.current = transition;

      transition.ready
        .then(() => {
          document.documentElement.animate(
            {
              clipPath: [
                `circle(0px at ${x}px ${y}px)`,
                `circle(${endRadius}px at ${x}px ${y}px)`,
              ],
            },
            {
              duration: 540,
              easing: "cubic-bezier(0.22, 1, 0.36, 1)",
              pseudoElement: "::view-transition-new(root)",
            }
          );
        })
        .catch(() => {
          // Ignore AbortError when interrupted by a rapid second toggle
        });

      transition.finished
        .catch(() => {
          // Ignore AbortError
        })
        .finally(() => {
          root.removeAttribute("data-theme-switching");
          if (activeTransitionRef.current === transition) {
            activeTransitionRef.current = null;
          }
        });
    },
    [applyThemeInstant, commitDomTheme]
  );

  // Keep multiple tabs synchronized if theme changes elsewhere
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY) return;
      const next: Theme = e.newValue === "light" ? "light" : "dark";
      if (themeRef.current === next) return;
      themeRef.current = next;
      applyThemeInstant(next);
      setThemeState(next);
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("storage", onStorage);
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        document.documentElement.removeAttribute("data-theme-switching");
      }
    };
  }, [applyThemeInstant]);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, toggleTheme, setTheme }),
    [theme, toggleTheme, setTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
