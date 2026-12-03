import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { Tooltip } from "@base-ui/react/tooltip";
import { AnimatePresence, motion } from "motion/react";
import { instantTransition, snappySpring } from "../lib/motion";
import { cn } from "../lib/utils";

export type TooltipSide = "top" | "bottom" | "left" | "right";
export type TooltipAlign = "start" | "center" | "end";

const INITIAL_DELAY_MS = 320;
const WARM_WINDOW_MS = 500;
const CLOSE_DELAY_MS = 80;
const VIEWPORT_PAD = 8;
const ANCHOR_GAP = 7;

const SHORTCUT_HINT_RE =
  /^(.*?)\s*\(((?:(?:Ctrl|Alt|Shift)\+[\w←→↑↓]+)|Esc|F\d+|←|→|\+|-|0)\)$/;

interface AnchorRect {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface ActiveTooltip {
  text: string;
  anchor: AnchorRect;
  preferredSide: TooltipSide;
  preferredAlign: TooltipAlign;
  instant: boolean;
}

interface ResolvedTooltipPos {
  left: number;
  top: number;
  side: TooltipSide;
}

interface TooltipHostMatch {
  el: HTMLElement;
  text: string;
  fromTitle: boolean;
  side: TooltipSide;
  align: TooltipAlign;
}

function parseTooltipSide(val: string | null): TooltipSide {
  if (val === "top" || val === "bottom" || val === "left" || val === "right") {
    return val;
  }
  return "bottom";
}

function parseTooltipAlign(val: string | null): TooltipAlign {
  if (val === "start" || val === "center" || val === "end") {
    return val;
  }
  return "center";
}

function findTooltipHost(
  start: EventTarget | null,
  suppressed: { el: HTMLElement; originalTitle: string } | null
): TooltipHostMatch | null {
  let el = start instanceof HTMLElement ? start : null;
  while (el && el !== document.body) {
    if (el.hasAttribute("data-native-tooltip")) return null;
    const side = parseTooltipSide(el.getAttribute("data-tooltip-side"));
    const align = parseTooltipAlign(el.getAttribute("data-tooltip-align"));
    if (suppressed && el === suppressed.el) {
      return {
        el,
        text: suppressed.originalTitle,
        fromTitle: true,
        side,
        align,
      };
    }
    if (el.hasAttribute("data-tooltip")) {
      const text = el.getAttribute("data-tooltip")?.trim();
      if (text) return { el, text, fromTitle: false, side, align };
    }
    if (el.hasAttribute("title")) {
      const text = el.getAttribute("title")?.trim();
      if (text) return { el, text, fromTitle: true, side, align };
    }
    el = el.parentElement;
  }
  return null;
}

function computeResolvedPosition(
  anchor: AnchorRect,
  preferredSide: TooltipSide,
  preferredAlign: TooltipAlign,
  tipWidth: number,
  tipHeight: number
): ResolvedTooltipPos {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const spaceTop = anchor.top - VIEWPORT_PAD - ANCHOR_GAP;
  const spaceBottom = vh - anchor.bottom - VIEWPORT_PAD - ANCHOR_GAP;
  const spaceLeft = anchor.left - VIEWPORT_PAD - ANCHOR_GAP;
  const spaceRight = vw - anchor.right - VIEWPORT_PAD - ANCHOR_GAP;

  let side: TooltipSide = preferredSide;

  if (side === "bottom" && tipHeight > spaceBottom && spaceTop > spaceBottom) {
    side = "top";
  } else if (side === "top" && tipHeight > spaceTop && spaceBottom > spaceTop) {
    side = "bottom";
  } else if (side === "left" && tipWidth > spaceLeft && spaceRight > spaceLeft) {
    side = "right";
  } else if (side === "right" && tipWidth > spaceRight && spaceLeft > spaceRight) {
    side = "left";
  }

  let rawLeft = 0;
  let rawTop = 0;

  if (side === "top" || side === "bottom") {
    rawTop =
      side === "top"
        ? anchor.top - ANCHOR_GAP - tipHeight
        : anchor.bottom + ANCHOR_GAP;
    if (preferredAlign === "start") {
      rawLeft = anchor.left;
    } else if (preferredAlign === "end") {
      rawLeft = anchor.right - tipWidth;
    } else {
      rawLeft = anchor.left + anchor.width / 2 - tipWidth / 2;
    }
  } else {
    rawLeft =
      side === "left"
        ? anchor.left - ANCHOR_GAP - tipWidth
        : anchor.right + ANCHOR_GAP;
    if (preferredAlign === "start") {
      rawTop = anchor.top;
    } else if (preferredAlign === "end") {
      rawTop = anchor.bottom - tipHeight;
    } else {
      rawTop = anchor.top + anchor.height / 2 - tipHeight / 2;
    }
  }

  const maxLeft = Math.max(VIEWPORT_PAD, vw - tipWidth - VIEWPORT_PAD);
  const maxTop = Math.max(VIEWPORT_PAD, vh - tipHeight - VIEWPORT_PAD);

  return {
    left: Math.max(VIEWPORT_PAD, Math.min(maxLeft, rawLeft)),
    top: Math.max(VIEWPORT_PAD, Math.min(maxTop, rawTop)),
    side,
  };
}

function getTransformOrigin(side: TooltipSide): string {
  switch (side) {
    case "top":
      return "bottom center";
    case "bottom":
      return "top center";
    case "left":
      return "right center";
    case "right":
      return "left center";
  }
}

function getDirectionalOffset(side: TooltipSide): { x: number; y: number } {
  switch (side) {
    case "top":
      return { x: 0, y: 3 };
    case "bottom":
      return { x: 0, y: -3 };
    case "left":
      return { x: 3, y: 0 };
    case "right":
      return { x: -3, y: 0 };
  }
}

function renderTooltipContent(content: ReactNode): ReactNode {
  if (typeof content !== "string") return content;
  const shortcutMatch = content.match(SHORTCUT_HINT_RE);
  if (!shortcutMatch) return content;
  return (
    <>
      <span>{shortcutMatch[1]}</span>
      <kbd className="font-mono-tech rounded border border-white/[0.07] bg-[var(--bg-elevated)] px-1 py-[1px] text-[9.5px] font-normal leading-none text-[var(--text-muted)] shadow-[inset_0_1px_0_var(--surface-highlight)]">
        {shortcutMatch[2]}
      </kbd>
    </>
  );
}

const TOOLTIP_POPUP_CLASS =
  "surface-card inline-flex items-center gap-1.5 w-max max-w-[340px] rounded-lg border border-white/[0.07] bg-[var(--bg-surface)]/96 px-2.5 py-1 text-[11.5px] font-medium leading-snug text-[var(--text-primary)] shadow-[0_12px_30px_rgba(0,0,0,0.55)] backdrop-blur-md whitespace-normal break-words";

export function TooltipLayer() {
  const [tip, setTip] = useState<ActiveTooltip | null>(null);
  const [resolvedPos, setResolvedPos] = useState<ResolvedTooltipPos | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const tipOpenRef = useRef<boolean>(false);
  const currentHostRef = useRef<HTMLElement | null>(null);
  const currentMetaRef = useRef<{
    text: string;
    side: TooltipSide;
    align: TooltipAlign;
  } | null>(null);
  const suppressedTitleRef = useRef<{
    el: HTMLElement;
    originalTitle: string;
  } | null>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const lastClosedAtRef = useRef<number>(0);

  useLayoutEffect(() => {
    if (!tip || !tipRef.current) {
      setResolvedPos(null);
      return;
    }
    const w = tipRef.current.offsetWidth;
    const h = tipRef.current.offsetHeight;
    setResolvedPos(
      computeResolvedPosition(
        tip.anchor,
        tip.preferredSide,
        tip.preferredAlign,
        w,
        h
      )
    );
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

    const showForHost = (
      host: HTMLElement,
      text: string,
      side: TooltipSide,
      align: TooltipAlign,
      instant: boolean
    ) => {
      if (!text || !host.isConnected) return;
      const rect = host.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      tipOpenRef.current = true;
      setTip({
        text,
        anchor: {
          top: rect.top,
          left: rect.left,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        },
        preferredSide: side,
        preferredAlign: align,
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
      if (tipOpenRef.current) {
        lastClosedAtRef.current = Date.now();
      }
      currentHostRef.current = null;
      currentMetaRef.current = null;
      if (tipOpenRef.current) {
        tipOpenRef.current = false;
        setTip(null);
      }
    };

    const activateHost = (found: TooltipHostMatch) => {
      clearTimers();
      const isWarm =
        tipOpenRef.current ||
        Date.now() - lastClosedAtRef.current < WARM_WINDOW_MS;

      restoreSuppressedTitle();
      if (found.fromTitle) {
        suppressedTitleRef.current = {
          el: found.el,
          originalTitle: found.text,
        };
        found.el.removeAttribute("title");
      }

      currentHostRef.current = found.el;
      currentMetaRef.current = {
        text: found.text,
        side: found.side,
        align: found.align,
      };

      if (isWarm) {
        showForHost(found.el, found.text, found.side, found.align, true);
      } else {
        openTimerRef.current = window.setTimeout(() => {
          openTimerRef.current = null;
          if (currentHostRef.current === found.el && currentMetaRef.current) {
            showForHost(
              found.el,
              currentMetaRef.current.text,
              currentMetaRef.current.side,
              currentMetaRef.current.align,
              false
            );
          }
        }, INITIAL_DELAY_MS);
      }
    };

    const onPointerOver = (e: PointerEvent) => {
      const found = findTooltipHost(e.target, suppressedTitleRef.current);
      if (!found) return;
      if (found.el === currentHostRef.current) return;
      activateHost(found);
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
          if (tipOpenRef.current) {
            lastClosedAtRef.current = Date.now();
          }
          currentHostRef.current = null;
          currentMetaRef.current = null;
          if (tipOpenRef.current) {
            tipOpenRef.current = false;
            setTip(null);
          }
        }
      }, CLOSE_DELAY_MS);
    };

    const onFocusIn = (e: FocusEvent) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.matches(":focus-visible")) return;
      const found = findTooltipHost(target, suppressedTitleRef.current);
      if (!found || found.el === currentHostRef.current) return;
      activateHost(found);
    };

    const onFocusOut = (e: FocusEvent) => {
      const host = currentHostRef.current;
      if (!host) return;
      const related = e.relatedTarget as Node | null;
      if (related && host.contains(related)) return;
      hideNow();
    };

    document.addEventListener("pointerover", onPointerOver, true);
    document.addEventListener("pointerout", onPointerOut, true);
    document.addEventListener("pointerdown", hideNow, true);
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    window.addEventListener("scroll", hideNow, { capture: true, passive: true });
    window.addEventListener("blur", hideNow);

    return () => {
      clearTimers();
      restoreSuppressedTitle();
      document.removeEventListener("pointerover", onPointerOver, true);
      document.removeEventListener("pointerout", onPointerOut, true);
      document.removeEventListener("pointerdown", hideNow, true);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      window.removeEventListener("scroll", hideNow, { capture: true });
      window.removeEventListener("blur", hideNow);
    };
  }, []);

  const effectiveSide = resolvedPos?.side ?? tip?.preferredSide ?? "bottom";
  const enterOffset = getDirectionalOffset(effectiveSide);

  return (
    <AnimatePresence>
      {tip && (
        <div
          key="halcyon-tooltip-anchor"
          ref={tipRef}
          style={{
            left: resolvedPos ? resolvedPos.left : 0,
            top: resolvedPos ? resolvedPos.top : 0,
            visibility: resolvedPos ? "visible" : "hidden",
          }}
          className="pointer-events-none fixed z-[100]"
        >
          <motion.div
            role="tooltip"
            initial={
              tip.instant
                ? { opacity: 1, scale: 1, x: 0, y: 0 }
                : { opacity: 0, scale: 0.96, x: enterOffset.x, y: enterOffset.y }
            }
            animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.1 } }}
            transition={tip.instant ? instantTransition : snappySpring}
            style={{
              transformOrigin: getTransformOrigin(effectiveSide),
            }}
            className={TOOLTIP_POPUP_CLASS}
          >
            {renderTooltipContent(tip.text)}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

/* ============================================================
   Declarative @base-ui/react/tooltip wrapper
============================================================ */

export interface HalcyonTooltipProviderProps {
  children: ReactNode;
  delay?: number;
  closeDelay?: number;
  timeout?: number;
}

export function HalcyonTooltipProvider({
  children,
  delay = INITIAL_DELAY_MS,
  closeDelay = CLOSE_DELAY_MS,
  timeout = WARM_WINDOW_MS,
}: HalcyonTooltipProviderProps) {
  return (
    <Tooltip.Provider delay={delay} closeDelay={closeDelay} timeout={timeout}>
      {children}
    </Tooltip.Provider>
  );
}

export interface HalcyonTooltipProps {
  content: ReactNode;
  children: ReactElement;
  side?: TooltipSide;
  align?: TooltipAlign;
  sideOffset?: number;
  delay?: number;
  disabled?: boolean;
  className?: string;
}

export function HalcyonTooltip({
  content,
  children,
  side = "bottom",
  align = "center",
  sideOffset = ANCHOR_GAP,
  delay,
  disabled = false,
  className,
}: HalcyonTooltipProps) {
  if (disabled || content === null || content === undefined || content === "") {
    return children;
  }

  return (
    <Tooltip.Root disabled={disabled}>
      <Tooltip.Trigger render={children} delay={delay} />
      <Tooltip.Portal>
        <Tooltip.Positioner
          side={side}
          align={align}
          sideOffset={sideOffset}
          collisionPadding={VIEWPORT_PAD}
          className="pointer-events-none z-[100]"
        >
          <Tooltip.Popup
            className={cn(
              TOOLTIP_POPUP_CLASS,
              "origin-[var(--transform-origin)] transition-[transform,opacity] duration-150 ease-[var(--ease-out)] data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[instant]:duration-0",
              className
            )}
          >
            {renderTooltipContent(content)}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
