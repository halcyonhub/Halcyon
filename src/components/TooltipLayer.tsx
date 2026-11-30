import { useEffect, useLayoutEffect, useRef, useState } from "react";

interface ActiveTooltip {
  text: string;
  x: number;
  y: number;
  placement: "bottom" | "top";
  instant: boolean;
}

interface TooltipHostMatch {
  el: HTMLElement;
  text: string;
  fromTitle: boolean;
}

function findTooltipHost(
  start: EventTarget | null,
  suppressed: { el: HTMLElement; originalTitle: string } | null
): TooltipHostMatch | null {
  let el = start instanceof HTMLElement ? start : null;
  while (el && el !== document.body) {
    if (el.hasAttribute("data-native-tooltip")) return null;
    if (suppressed && el === suppressed.el) {
      return { el, text: suppressed.originalTitle, fromTitle: true };
    }
    if (el.hasAttribute("data-tooltip")) {
      const text = el.getAttribute("data-tooltip")?.trim();
      if (text) return { el, text, fromTitle: false };
    }
    if (el.hasAttribute("title")) {
      const text = el.getAttribute("title")?.trim();
      if (text) return { el, text, fromTitle: true };
    }
    el = el.parentElement;
  }
  return null;
}

export function TooltipLayer() {
  const [tip, setTip] = useState<ActiveTooltip | null>(null);
  const [clampedLeft, setClampedLeft] = useState<number | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const tipOpenRef = useRef<boolean>(false);
  const currentHostRef = useRef<HTMLElement | null>(null);
  const currentTextRef = useRef<string>("");
  const suppressedTitleRef = useRef<{ el: HTMLElement; originalTitle: string } | null>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const lastClosedAtRef = useRef<number>(0);

  useLayoutEffect(() => {
    if (!tip || !tipRef.current) {
      setClampedLeft(null);
      return;
    }
    const w = tipRef.current.offsetWidth;
    const pad = 8;
    const idealLeft = tip.x - w / 2;
    const clamped = Math.max(pad, Math.min(window.innerWidth - w - pad, idealLeft));
    setClampedLeft(clamped);
  }, [tip]);

  useEffect(() => {
    const clearTimers = () => {
      if (openTimerRef.current !== null) {
        window.clearTimeout(openTimerRef.current);
        openTimerRef.current = null;
      }
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };

    const restoreSuppressedTitle = () => {
      const sup = suppressedTitleRef.current;
      if (!sup) return;
      suppressedTitleRef.current = null;
      if (sup.el.isConnected && !sup.el.hasAttribute("title")) {
        sup.el.setAttribute("title", sup.originalTitle);
      }
    };

    const showForHost = (host: HTMLElement, text: string, instant: boolean) => {
      if (!text) return;
      const rect = host.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const preferTop = rect.bottom + 38 > vh;
      const centerX = rect.left + rect.width / 2;
      const clampedX = Math.max(12, Math.min(vw - 12, centerX));
      tipOpenRef.current = true;
      setTip({
        text,
        x: clampedX,
        y: preferTop ? rect.top - 7 : rect.bottom + 7,
        placement: preferTop ? "top" : "bottom",
        instant,
      });
    };

    const hideNow = () => {
      if (
        !tipOpenRef.current &&
        !currentHostRef.current &&
        openTimerRef.current === null &&
        closeTimerRef.current === null
      ) {
        return;
      }
      clearTimers();
      restoreSuppressedTitle();
      if (currentHostRef.current) {
        lastClosedAtRef.current = Date.now();
      }
      currentHostRef.current = null;
      currentTextRef.current = "";
      if (tipOpenRef.current) {
        tipOpenRef.current = false;
        setTip(null);
      }
    };

    const onPointerOver = (e: PointerEvent) => {
      const found = findTooltipHost(e.target, suppressedTitleRef.current);
      if (!found) return;
      if (found.el === currentHostRef.current) return;

      clearTimers();
      const wasRecentlyOpen =
        currentHostRef.current !== null ||
        Date.now() - lastClosedAtRef.current < 320;

      restoreSuppressedTitle();
      if (found.fromTitle) {
        suppressedTitleRef.current = {
          el: found.el,
          originalTitle: found.text,
        };
        found.el.removeAttribute("title");
      }

      currentHostRef.current = found.el;
      currentTextRef.current = found.text;

      if (wasRecentlyOpen) {
        showForHost(found.el, found.text, true);
      } else {
        openTimerRef.current = window.setTimeout(() => {
          openTimerRef.current = null;
          if (currentHostRef.current === found.el) {
            showForHost(found.el, currentTextRef.current, false);
          }
        }, 280);
      }
    };

    const onPointerOut = (e: PointerEvent) => {
      const host = currentHostRef.current;
      if (!host) return;
      const related = e.relatedTarget as Node | null;
      if (related && host.contains(related)) return;
      clearTimers();
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        if (currentHostRef.current === host) {
          restoreSuppressedTitle();
          lastClosedAtRef.current = Date.now();
          currentHostRef.current = null;
          currentTextRef.current = "";
          if (tipOpenRef.current) {
            tipOpenRef.current = false;
            setTip(null);
          }
        }
      }, 80);
    };

    document.addEventListener("pointerover", onPointerOver, true);
    document.addEventListener("pointerout", onPointerOut, true);
    document.addEventListener("pointerdown", hideNow, true);
    window.addEventListener("scroll", hideNow, { capture: true, passive: true });
    window.addEventListener("blur", hideNow);

    return () => {
      clearTimers();
      restoreSuppressedTitle();
      document.removeEventListener("pointerover", onPointerOver, true);
      document.removeEventListener("pointerout", onPointerOut, true);
      document.removeEventListener("pointerdown", hideNow, true);
      window.removeEventListener("scroll", hideNow, { capture: true });
      window.removeEventListener("blur", hideNow);
    };
  }, []);

  if (!tip) return null;

  // Render trailing parenthesized shortcut hints like "(Ctrl+K)" or "(Alt+Left)" as crisp keycaps
  const shortcutMatch = tip.text.match(
    /^(.*?)\s*\(((?:(?:Ctrl|Alt|Shift)\+[\w←→↑↓]+)|Esc|F\d+|←|→|\+|-|0)\)$/
  );

  return (
    <div
      ref={tipRef}
      role="tooltip"
      style={{
        left: clampedLeft ?? tip.x,
        top: tip.y,
        visibility: clampedLeft === null ? "hidden" : "visible",
        transformOrigin: tip.placement === "top" ? "bottom center" : "top center",
        transform:
          tip.placement === "top" ? "translateY(-100%)" : "translateY(0)",
      }}
      className={`surface-card pointer-events-none fixed z-[100] inline-flex items-center gap-1.5 w-max max-w-[340px] rounded-lg bg-[var(--bg-surface)]/96 px-2.5 py-1 text-[11.5px] font-medium leading-snug text-[var(--text-primary)] shadow-[0_12px_30px_rgba(0,0,0,0.55)] backdrop-blur-md whitespace-normal break-words ${
        tip.instant ? "" : "animate-modal-enter"
      }`}
    >
      {shortcutMatch ? (
        <>
          <span>{shortcutMatch[1]}</span>
          <kbd className="font-mono-tech rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1 py-[1px] text-[9.5px] font-normal leading-none text-[var(--text-muted)] shadow-[inset_0_1px_0_var(--surface-highlight)]">
            {shortcutMatch[2]}
          </kbd>
        </>
      ) : (
        tip.text
      )}
    </div>
  );
}
