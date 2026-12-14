import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  ArrowDownCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Box,
  Check,
  ClipboardPaste,
  Copy,
  ExternalLink,
  FolderOpen,
  Image as ImageIcon,
  Keyboard,
  Link2,
  PanelLeft,
  Play,
  Power,
  RefreshCw,
  Rocket,
  Scissors,
  Search,
  SlidersHorizontal,
  Square,
  Trash2,
  Workflow,
  Zap,
  type IconComponent,
} from "./icons";
import { halcyonToast } from "../lib/halcyonToast";
import { gentleEase, instantTransition } from "../lib/motion";
import { useVisualPrefs } from "../lib/preferences";
import { GAMES, cn, type GameId } from "../lib/utils";

export interface ContextMenuProps {
  canGoBack: boolean;
  canGoForward: boolean;
  isRunning: boolean;
  sidebarOpen: boolean;
  lowPerfMode: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  onRefresh: () => void;
  onOpenCommandPalette: () => void;
  onOpenRoutines: () => void;
  onRunDefault: () => void;
  onStop: () => void;
  onToggleSidebar: () => void;
  onToggleLowPerf: () => void;
  onOpenNotifications: () => void;
  onOpenShortcuts: () => void;
  onCleanup: () => void;
  onOpenFolder: () => void;
  /** Optional active game page for game-aware actions. */
  currentGameId?: GameId | null;
  /** Optional map of currently running game processes. */
  runningGames?: Partial<Record<GameId, boolean>>;
  silverPalaceLauncherReady?: boolean;
  /** Optional rich element-specific callbacks. */
  onSelectGame?: (id: GameId) => void;
  onLaunchGame?: (id: GameId) => void;
  onStopGame?: (id: GameId) => void;
  onRunGame?: (id: GameId) => void;
  onCheckGameUpdates?: (id: GameId) => void;
  onOpenGameFolder?: (id: GameId) => void;
  onCustomizeDashboard?: () => void;
  onPreviewImage?: (
    src: string,
    meta?: { alt?: string; path?: string }
  ) => void;
}

export type GlobalContextMenuProps = ContextMenuProps;

const WIDGET_ID_TO_GAME: Record<string, GameId> = {
  game_genshin: "GenshinImpact",
  game_hsr: "StarRail",
  game_zzz: "ZenlessZoneZero",
  game_endfield: "Endfield",
  game_arknights: "Arknights",
  game_nikke: "Nikke",
  game_morimens: "Morimens",
  game_wuwa: "WutheringWaves",
  game_silverpalace: "SilverPalace",
  game_fgo: "FateGrandOrder",
};

const WIDGET_LABELS: Record<string, string> = {
  game_genshin: "Genshin Impact",
  game_hsr: "Honkai: Star Rail",
  game_zzz: "Zenless Zone Zero",
  game_endfield: "Arknights: Endfield",
  game_arknights: "Arknights",
  game_nikke: "Goddess of Victory: NIKKE",
  game_morimens: "Morimens",
  game_wuwa: "Wuthering Waves",
  game_silverpalace: "Silver Palace",
  game_fgo: "Fate/Grand Order",
  action_queue: "Action queue",
  stamina_tracker: "Stamina, resin & sanity",
  endgame_tracker: "Endgame & resets",
  daily_checkins: "Daily web check-ins",
  pity_tracker: "Banner pity",
  daily_radar: "Daily radar",
  currency_ledger: "Currency ledger",
  arknights_riic: "Arknights RIIC & recruit",
  redeem_codes: "Redeem codes",
  launch_dock: "Quick launch",
  quick_routines: "Quick routines",
  today_progress: "Today's completion",
  recent_runs: "Recent runs",
  captures: "Latest captures",
  bot_health: "Bot health & updates",
  automation_ops: "Automation ops",
  live_screen: "Live screen",
  playtime_pulse: "Playtime",
  reset_countdowns: "Server resets",
  quick_notes: "Farming checklist",
};

const TEXT_INPUT_TYPES = new Set([
  "",
  "text",
  "search",
  "url",
  "email",
  "password",
  "number",
  "tel",
]);

const MENU_VIEWPORT_PAD = 10;

interface MenuState {
  id: number;
  x: number;
  y: number;
  editableEl: HTMLElement | null;
  canEdit: boolean;
  isSecretEditable: boolean;
  selectionStart: number | null;
  selectionEnd: number | null;
  selectedText: string;
  linkHref: string | null;
  linkHost: string | null;
  imageSrc: string | null;
  imageAlt: string | null;
  isHttpImage: boolean;
  screenshotPath: string | null;
  imageClickTarget: HTMLElement | null;
  gameId: GameId | null;
  widgetId: string | null;
}

interface MenuItem {
  id: string;
  label: string;
  icon: IconComponent;
  iconClassName?: string;
  shortcut?: string;
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

interface MenuSection {
  id: string;
  label?: string;
  metaText?: string;
  badge?: string;
  accentColor?: string;
  accentSoft?: string;
  isContext?: boolean;
  isGameHeader?: boolean;
  items: MenuItem[];
}

function isGameId(value: string | null | undefined): value is GameId {
  return Boolean(value && Object.prototype.hasOwnProperty.call(GAMES, value));
}

function formatWidgetLabel(widgetId: string): string {
  const known = WIDGET_LABELS[widgetId];
  if (known) return known;
  return widgetId
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function findEditableElement(target: HTMLElement | null): HTMLElement | null {
  if (!target) return null;
  const candidate = target.closest(
    "input, textarea, [contenteditable=''], [contenteditable='true']"
  ) as HTMLElement | null;
  if (!candidate) return null;
  if (candidate instanceof HTMLInputElement) {
    const type = (candidate.type || "text").toLowerCase();
    if (!TEXT_INPUT_TYPES.has(type)) return null;
  }
  return candidate;
}

function isSecretEditableElement(el: HTMLElement | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLInputElement && el.type.toLowerCase() === "password") {
    return true;
  }
  return (
    el.classList.contains("secret-field-input-veiled") ||
    Boolean(el.closest(".secret-field-input-veiled"))
  );
}

function extractSelectionText(editableEl: HTMLElement | null): string {
  if (
    editableEl instanceof HTMLInputElement ||
    editableEl instanceof HTMLTextAreaElement
  ) {
    if (
      typeof editableEl.selectionStart === "number" &&
      typeof editableEl.selectionEnd === "number" &&
      editableEl.selectionEnd > editableEl.selectionStart
    ) {
      return editableEl.value.slice(
        editableEl.selectionStart,
        editableEl.selectionEnd
      );
    }
  }
  return window.getSelection()?.toString() ?? "";
}

function formatUrlHost(rawHref: string): string | null {
  try {
    const parsed = new URL(rawHref);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.hostname.replace(/^www\./, "");
    }
    return null;
  } catch {
    return null;
  }
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      ta.style.pointerEvents = "none";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

function openExternalUrl(url: string) {
  openUrl(url).catch(() => {
    window.open(url, "_blank", "noopener,noreferrer");
  });
}

function setNativeInputValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  nextVal: string
) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(el, nextVal);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function triggerCustomizeDashboard(callback?: () => void) {
  if (callback) {
    callback();
    return;
  }
  // Zero-wiring fallback: locate Overview's Edit layout toggle button if rendered
  const buttons = Array.from(document.querySelectorAll("button"));
  const toggleBtn = buttons.find((btn) => {
    const label = btn.textContent?.trim();
    return label === "Edit layout" || label === "Done editing";
  });
  if (toggleBtn) {
    toggleBtn.click();
    return;
  }
  window.dispatchEvent(new CustomEvent("halcyon:customize-dashboard"));
}

export function GlobalContextMenu(props: ContextMenuProps) {
  const { enableAnimations, enableBackdropBlur, showDitherTextures } =
    useVisualPrefs();

  const [menu, setMenu] = useState<MenuState | null>(null);
  const [pos, setPos] = useState<{
    left: number;
    top: number;
    origin: string;
  }>({
    left: 0,
    top: 0,
    origin: "top left",
  });
  const [activeId, setActiveId] = useState<string | null>(null);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const nextMenuIdRef = useRef(1);

  const closeMenu = useCallback(() => {
    setMenu(null);
    setActiveId(null);
  }, []);

  const act = useCallback(
    (fn: () => void) => {
      closeMenu();
      fn();
    },
    [closeMenu]
  );

  // Capture element-specific context on every right-click
  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      // Allow components with explicit custom context menus (e.g. React Flow nodes) to opt out
      if (target?.closest("[data-custom-context='true']")) {
        return;
      }
      e.preventDefault();

      const editableEl = findEditableElement(target);
      const isSecretEditable = isSecretEditableElement(editableEl);
      const canEdit = Boolean(
        editableEl &&
          !(
            (editableEl instanceof HTMLInputElement ||
              editableEl instanceof HTMLTextAreaElement) &&
            (editableEl.readOnly || editableEl.disabled)
          )
      );

      let selectionStart: number | null = null;
      let selectionEnd: number | null = null;
      if (
        editableEl instanceof HTMLInputElement ||
        editableEl instanceof HTMLTextAreaElement
      ) {
        selectionStart = editableEl.selectionStart;
        selectionEnd = editableEl.selectionEnd;
      }

      const rawSelected = extractSelectionText(editableEl);
      const selectedText = isSecretEditable ? "" : rawSelected;

      // Link context
      const anchorEl = target?.closest("a[href]") as HTMLAnchorElement | null;
      const rawHref = anchorEl?.getAttribute("href")?.trim() ?? "";
      const linkHref =
        anchorEl && rawHref && !rawHref.startsWith("javascript:")
          ? anchorEl.href
          : null;
      const linkHost = linkHref ? formatUrlHost(linkHref) : null;

      // Image / portrait / screenshot context
      const screenshotEl = target?.closest(
        "[data-screenshot-path]"
      ) as HTMLElement | null;
      const screenshotPath =
        screenshotEl?.getAttribute("data-screenshot-path")?.trim() || null;

      const rawImgEl = target?.closest("img[src]") as HTMLImageElement | null;
      const imgEl =
        rawImgEl &&
        (Boolean(screenshotPath) ||
          rawImgEl.naturalWidth >= 28 ||
          rawImgEl.clientWidth >= 28 ||
          rawImgEl.naturalHeight >= 28 ||
          rawImgEl.clientHeight >= 28)
          ? rawImgEl
          : null;

      const imageSrc =
        imgEl?.currentSrc || imgEl?.getAttribute("src")?.trim() || null;
      const imageAlt = imgEl?.alt?.trim() || null;
      const isHttpImage = Boolean(imageSrc && /^https?:\/\//i.test(imageSrc));
      const imageClickTarget =
        (screenshotEl?.closest("button") as HTMLElement | null) ??
        (imgEl?.closest("button") as HTMLElement | null) ??
        (screenshotEl && screenshotEl.tabIndex >= 0 ? screenshotEl : null);

      // Overview widget context
      const widgetEl = target?.closest(
        "[data-widget-id]"
      ) as HTMLElement | null;
      const widgetId = widgetEl?.getAttribute("data-widget-id")?.trim() || null;

      // Game context (explicit attribute -> game widget -> fallback to currentGameId prop later)
      const explicitGameAttr = target
        ?.closest("[data-context-game]")
        ?.getAttribute("data-context-game")
        ?.trim();
      const widgetGameId = widgetId ? WIDGET_ID_TO_GAME[widgetId] ?? null : null;
      const gameId: GameId | null = isGameId(explicitGameAttr)
        ? explicitGameAttr
        : widgetGameId;

      setActiveId(null);
      setMenu({
        id: nextMenuIdRef.current++,
        x: e.clientX,
        y: e.clientY,
        editableEl,
        canEdit,
        isSecretEditable,
        selectionStart,
        selectionEnd,
        selectedText,
        linkHref,
        linkHost,
        imageSrc,
        imageAlt,
        isHttpImage,
        screenshotPath,
        imageClickTarget,
        gameId,
        widgetId,
      });
    };

    window.addEventListener("contextmenu", onContextMenu);
    return () => {
      window.removeEventListener("contextmenu", onContextMenu);
    };
  }, []);

  // Clipboard & text editing handlers
  const handleCopyText = useCallback(
    async (text: string, toastTitle: string) => {
      closeMenu();
      if (!text) return;
      const ok = await copyTextToClipboard(text);
      if (ok) {
        halcyonToast.success(toastTitle, { category: "Clipboard" });
      }
    },
    [closeMenu]
  );

  const handleCut = useCallback(async () => {
    if (!menu?.editableEl || !menu.canEdit || menu.isSecretEditable) {
      closeMenu();
      return;
    }
    const { editableEl, selectedText, selectionStart, selectionEnd } = menu;
    closeMenu();
    editableEl.focus();

    if (
      (editableEl instanceof HTMLInputElement ||
        editableEl instanceof HTMLTextAreaElement) &&
      typeof selectionStart === "number" &&
      typeof selectionEnd === "number" &&
      selectionEnd > selectionStart
    ) {
      const textToCut = editableEl.value.slice(selectionStart, selectionEnd);
      await copyTextToClipboard(textToCut);
      const nextVal =
        editableEl.value.slice(0, selectionStart) +
        editableEl.value.slice(selectionEnd);
      setNativeInputValue(editableEl, nextVal);
      editableEl.setSelectionRange(selectionStart, selectionStart);
      return;
    }

    if (selectedText) {
      await copyTextToClipboard(selectedText);
    }
    document.execCommand("cut");
  }, [closeMenu, menu]);

  const handlePaste = useCallback(async () => {
    if (!menu?.editableEl || !menu.canEdit) {
      closeMenu();
      return;
    }
    const { editableEl, selectionStart, selectionEnd } = menu;
    closeMenu();
    editableEl.focus();

    try {
      const text = await navigator.clipboard.readText();
      if (
        editableEl instanceof HTMLInputElement ||
        editableEl instanceof HTMLTextAreaElement
      ) {
        const start =
          typeof selectionStart === "number"
            ? selectionStart
            : editableEl.selectionStart ?? editableEl.value.length;
        const end =
          typeof selectionEnd === "number"
            ? selectionEnd
            : editableEl.selectionEnd ?? start;
        const nextVal =
          editableEl.value.slice(0, start) + text + editableEl.value.slice(end);
        setNativeInputValue(editableEl, nextVal);
        const caret = start + text.length;
        editableEl.setSelectionRange(caret, caret);
      } else {
        document.execCommand("insertText", false, text);
      }
    } catch {
      document.execCommand("paste");
    }
  }, [closeMenu, menu]);

  const handleSelectAll = useCallback(() => {
    const editableEl = menu?.editableEl ?? null;
    closeMenu();
    if (!editableEl) return;
    editableEl.focus();
    if (
      editableEl instanceof HTMLInputElement ||
      editableEl instanceof HTMLTextAreaElement
    ) {
      editableEl.select();
      return;
    }
    const range = document.createRange();
    range.selectNodeContents(editableEl);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }, [closeMenu, menu]);

  // Build declarative, element-aware menu sections
  const sections = useMemo<MenuSection[]>(() => {
    if (!menu) return [];

    const contextSections: MenuSection[] = [];
    const hasSelection = menu.selectedText.trim().length > 0;

    // 1. Editable input / Text selection context
    if (menu.editableEl) {
      contextSections.push({
        id: "ctx-editing",
        label: "Editing",
        isContext: true,
        items: [
          {
            id: "edit-cut",
            label: "Cut",
            icon: Scissors,
            shortcut: "Ctrl+X",
            disabled: !menu.canEdit || !hasSelection || menu.isSecretEditable,
            onSelect: () => void handleCut(),
          },
          {
            id: "edit-copy",
            label: "Copy",
            icon: Copy,
            shortcut: "Ctrl+C",
            disabled: !hasSelection || menu.isSecretEditable,
            onSelect: () => void handleCopyText(menu.selectedText, "Copied"),
          },
          {
            id: "edit-paste",
            label: "Paste",
            icon: ClipboardPaste,
            shortcut: "Ctrl+V",
            disabled: !menu.canEdit,
            onSelect: () => void handlePaste(),
          },
          {
            id: "edit-select-all",
            label: "Select all",
            icon: Box,
            shortcut: "Ctrl+A",
            onSelect: handleSelectAll,
          },
        ],
      });
    } else if (hasSelection) {
      contextSections.push({
        id: "ctx-selection",
        label: "Selection",
        isContext: true,
        items: [
          {
            id: "selection-copy",
            label: "Copy selection",
            icon: Copy,
            shortcut: "Ctrl+C",
            onSelect: () =>
              void handleCopyText(menu.selectedText, "Selection copied"),
          },
        ],
      });
    }

    // 2. Link context
    if (menu.linkHref) {
      const href = menu.linkHref;
      contextSections.push({
        id: "ctx-link",
        label: "Link",
        metaText: menu.linkHost ?? undefined,
        isContext: true,
        items: [
          {
            id: "link-open",
            label: "Open link",
            icon: ExternalLink,
            onSelect: () => act(() => openExternalUrl(href)),
          },
          {
            id: "link-copy",
            label: "Copy link address",
            icon: Link2,
            onSelect: () => void handleCopyText(href, "Link copied"),
          },
        ],
      });
    }

    // 3. Image / Portrait / Screenshot context
    if (menu.imageSrc || menu.screenshotPath) {
      const imageItems: MenuItem[] = [];
      const src = menu.imageSrc;
      const screenshotPath = menu.screenshotPath;

      if (props.onPreviewImage && (src || screenshotPath)) {
        imageItems.push({
          id: "image-preview",
          label: screenshotPath ? "Preview screenshot" : "Preview image",
          icon: ImageIcon,
          onSelect: () =>
            act(() =>
              props.onPreviewImage?.(src ?? screenshotPath!, {
                alt: menu.imageAlt ?? undefined,
                path: screenshotPath ?? undefined,
              })
            ),
        });
      } else if (menu.imageClickTarget) {
        const clickTarget = menu.imageClickTarget;
        imageItems.push({
          id: "image-preview-click",
          label: screenshotPath ? "Preview screenshot" : "Preview image",
          icon: ImageIcon,
          onSelect: () => act(() => clickTarget.click()),
        });
      } else if (src && menu.isHttpImage) {
        imageItems.push({
          id: "image-open",
          label: "Open image",
          icon: ImageIcon,
          onSelect: () => act(() => openExternalUrl(src)),
        });
      }

      if (src && menu.isHttpImage) {
        imageItems.push({
          id: "image-copy-url",
          label: "Copy image URL",
          icon: Copy,
          onSelect: () => void handleCopyText(src, "Image URL copied"),
        });
      }

      if (screenshotPath) {
        imageItems.push({
          id: "image-copy-path",
          label: "Copy screenshot path",
          icon: Copy,
          onSelect: () =>
            void handleCopyText(screenshotPath, "Screenshot path copied"),
        });
      }

      if (imageItems.length > 0) {
        contextSections.push({
          id: "ctx-image",
          label: screenshotPath ? "Screenshot" : "Image",
          isContext: true,
          items: imageItems,
        });
      }
    }

    // 4. Game element context (from [data-context-game], game widget, or currentGameId prop)
    const effectiveGameId = menu.gameId ?? props.currentGameId ?? null;
    let widgetMergedIntoGame = false;

    if (effectiveGameId) {
      const game = GAMES[effectiveGameId];
      const isThisGameRunning = Boolean(props.runningGames?.[effectiveGameId]);
      const gameItems: MenuItem[] = [];

      if (props.onSelectGame && effectiveGameId !== props.currentGameId) {
        gameItems.push({
          id: `game-open-${effectiveGameId}`,
          label: `Open ${game.shortName}`,
          icon: ArrowUpRight,
          onSelect: () => act(() => props.onSelectGame?.(effectiveGameId)),
        });
      }

      if (isThisGameRunning && props.onStopGame) {
        gameItems.push({
          id: `game-stop-${effectiveGameId}`,
          label: `Close ${game.shortName}`,
          icon: Power,
          danger: true,
          onSelect: () => act(() => props.onStopGame?.(effectiveGameId)),
        });
      } else if (props.onLaunchGame) {
        gameItems.push({
          id: `game-launch-${effectiveGameId}`,
          label: `Launch ${game.shortName}`,
          disabled: effectiveGameId === "SilverPalace" && !props.silverPalaceLauncherReady,
          icon: Rocket,
          onSelect: () => act(() => props.onLaunchGame?.(effectiveGameId)),
        });
      }

      if (!game.launcherOnly && props.onRunGame) {
        gameItems.push({
          id: `game-run-${effectiveGameId}`,
          label: `Run ${game.shortName} dailies`,
          icon: Play,
          iconClassName: "translate-x-[0.5px] fill-current",
          disabled: props.isRunning,
          onSelect: () => act(() => props.onRunGame?.(effectiveGameId)),
        });
      }

      if (props.onCheckGameUpdates) {
        gameItems.push({
          id: `game-updates-${effectiveGameId}`,
          label: "Check for updates",
          icon: ArrowDownCircle,
          onSelect: () =>
            act(() => props.onCheckGameUpdates?.(effectiveGameId)),
        });
      }

      if (props.onOpenGameFolder) {
        gameItems.push({
          id: `game-folder-${effectiveGameId}`,
          label: `Open ${game.shortName} folder`,
          icon: FolderOpen,
          onSelect: () => act(() => props.onOpenGameFolder?.(effectiveGameId)),
        });
      }

      const isMatchingGameWidget = Boolean(
        menu.widgetId && WIDGET_ID_TO_GAME[menu.widgetId] === effectiveGameId
      );
      if (isMatchingGameWidget && gameItems.length > 0) {
        widgetMergedIntoGame = true;
        gameItems.push({
          id: "widget-customize",
          label: "Customize dashboard",
          icon: SlidersHorizontal,
          onSelect: () =>
            act(() => triggerCustomizeDashboard(props.onCustomizeDashboard)),
        });
      }

      if (gameItems.length > 0) {
        contextSections.push({
          id: `ctx-game-${effectiveGameId}`,
          label: game.name,
          badge: isThisGameRunning ? "Running" : undefined,
          accentColor: game.accent,
          accentSoft: game.accentSoft,
          isContext: true,
          isGameHeader: true,
          items: gameItems,
        });
      }
    }

    // 5. Overview widget context
    let widgetHasRefresh = false;
    if (menu.widgetId && !widgetMergedIntoGame) {
      const widgetGameId = WIDGET_ID_TO_GAME[menu.widgetId] ?? null;
      const widgetGame = widgetGameId ? GAMES[widgetGameId] : null;
      const isWidgetGameRunning = Boolean(
        widgetGameId && props.runningGames?.[widgetGameId]
      );
      widgetHasRefresh = true;
      contextSections.push({
        id: `ctx-widget-${menu.widgetId}`,
        label: widgetGame ? widgetGame.name : formatWidgetLabel(menu.widgetId),
        badge: isWidgetGameRunning ? "Running" : undefined,
        accentColor: widgetGame?.accent,
        accentSoft: widgetGame?.accentSoft,
        isContext: true,
        isGameHeader: Boolean(widgetGame),
        items: [
          {
            id: "widget-customize",
            label: "Customize dashboard",
            icon: SlidersHorizontal,
            onSelect: () =>
              act(() => triggerCustomizeDashboard(props.onCustomizeDashboard)),
          },
          {
            id: "widget-refresh",
            label: "Refresh data",
            icon: RefreshCw,
            shortcut: "Ctrl+R",
            onSelect: () => act(props.onRefresh),
          },
        ],
      });
    }

    const hasContext = contextSections.length > 0;

    // 6. Global sections
    const navItems: MenuItem[] = [
      {
        id: "nav-back",
        label: "Back",
        icon: ArrowLeft,
        shortcut: "Alt+←",
        disabled: !props.canGoBack,
        onSelect: () => act(props.onGoBack),
      },
      {
        id: "nav-forward",
        label: "Forward",
        icon: ArrowRight,
        shortcut: "Alt+→",
        disabled: !props.canGoForward,
        onSelect: () => act(props.onGoForward),
      },
    ];
    if (!widgetHasRefresh) {
      navItems.push({
        id: "nav-refresh",
        label: "Refresh data",
        icon: RefreshCw,
        shortcut: "Ctrl+R",
        onSelect: () => act(props.onRefresh),
      });
    }

    const globalSections: MenuSection[] = [
      {
        id: "global-nav",
        label: hasContext ? "Navigation" : undefined,
        items: navItems,
      },
      {
        id: "global-halcyon",
        label: hasContext ? "Halcyon" : undefined,
        items: [
          {
            id: "cmd-palette",
            label: "Quick actions",
            icon: Search,
            shortcut: "Ctrl+K",
            onSelect: () => act(props.onOpenCommandPalette),
          },
          props.isRunning
            ? {
                id: "run-stop",
                label: "Stop active run",
                icon: Square,
                iconClassName: "fill-current",
                danger: true,
                onSelect: () => act(props.onStop),
              }
            : {
                id: "run-default",
                label: "Run default routine",
                icon: Play,
                iconClassName: "translate-x-[0.5px] fill-current",
                onSelect: () => act(props.onRunDefault),
              },
          {
            id: "open-routines",
            label: "Open Routines",
            icon: Workflow,
            onSelect: () => act(props.onOpenRoutines),
          },
          {
            id: "open-notifications",
            label: "Notifications",
            icon: Bell,
            shortcut: "Ctrl+Q",
            onSelect: () => act(props.onOpenNotifications),
          },
        ],
      },
      {
        id: "global-view",
        label: hasContext ? "View" : undefined,
        items: [
          {
            id: "toggle-sidebar",
            label: "Expanded sidebar",
            icon: PanelLeft,
            checked: props.sidebarOpen,
            onSelect: () => act(props.onToggleSidebar),
          },
          {
            id: "toggle-low-perf",
            label: "Low performance mode",
            icon: Zap,
            checked: props.lowPerfMode,
            onSelect: () => act(props.onToggleLowPerf),
          },
        ],
      },
      {
        id: "global-utilities",
        label: hasContext ? "Utilities" : undefined,
        items: [
          {
            id: "open-shortcuts",
            label: "Shortcuts",
            icon: Keyboard,
            onSelect: () => act(props.onOpenShortcuts),
          },
          {
            id: "cleanup-procs",
            label: "Clean up processes",
            icon: Trash2,
            disabled: props.isRunning,
            onSelect: () => act(props.onCleanup),
          },
          {
            id: "open-folder",
            label: "Open Halcyon folder",
            icon: FolderOpen,
            onSelect: () => act(props.onOpenFolder),
          },
        ],
      },
    ];

    return [...contextSections, ...globalSections];
  }, [
    act,
    handleCopyText,
    handleCut,
    handlePaste,
    handleSelectAll,
    menu,
    props.canGoBack,
    props.canGoForward,
    props.currentGameId,
    props.isRunning,
    props.lowPerfMode,
    props.onCheckGameUpdates,
    props.onCleanup,
    props.onCustomizeDashboard,
    props.onGoBack,
    props.onGoForward,
    props.onLaunchGame,
    props.onOpenCommandPalette,
    props.onOpenFolder,
    props.onOpenGameFolder,
    props.onOpenNotifications,
    props.onOpenRoutines,
    props.onOpenShortcuts,
    props.onPreviewImage,
    props.onRefresh,
    props.onRunDefault,
    props.onRunGame,
    props.onSelectGame,
    props.onStop,
    props.onStopGame,
    props.onToggleLowPerf,
    props.onToggleSidebar,
    props.runningGames,
    props.silverPalaceLauncherReady,
    props.sidebarOpen,
  ]);

  const enabledItems = useMemo(
    () => sections.flatMap((section) => section.items).filter((i) => !i.disabled),
    [sections]
  );

  // Close triggers & full keyboard navigation
  const menuOpen = menu !== null;
  useEffect(() => {
    if (!menuOpen) return;

    const onMouseDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        closeMenu();
      }
    };

    const onScroll = (e: Event) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        closeMenu();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeMenu();
        return;
      }

      if (enabledItems.length === 0) return;

      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const delta = e.key === "ArrowDown" ? 1 : -1;
        setActiveId((prev) => {
          const currentIdx = prev
            ? enabledItems.findIndex((item) => item.id === prev)
            : -1;
          const nextIdx =
            currentIdx === -1
              ? delta > 0
                ? 0
                : enabledItems.length - 1
              : (currentIdx + delta + enabledItems.length) %
                enabledItems.length;
          const nextItem = enabledItems[nextIdx];
          if (nextItem) {
            itemRefs.current
              .get(nextItem.id)
              ?.scrollIntoView({ block: "nearest" });
          }
          return nextItem?.id ?? null;
        });
        return;
      }

      if (e.key === "Home") {
        e.preventDefault();
        const first = enabledItems[0];
        if (first) {
          setActiveId(first.id);
          itemRefs.current.get(first.id)?.scrollIntoView({ block: "nearest" });
        }
        return;
      }

      if (e.key === "End") {
        e.preventDefault();
        const last = enabledItems[enabledItems.length - 1];
        if (last) {
          setActiveId(last.id);
          itemRefs.current.get(last.id)?.scrollIntoView({ block: "nearest" });
        }
        return;
      }

      if (e.key === "Enter" || e.key === " ") {
        if (!activeId) return;
        const activeItem = enabledItems.find((item) => item.id === activeId);
        if (activeItem) {
          e.preventDefault();
          activeItem.onSelect();
        }
      }
    };

    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", closeMenu);
    window.addEventListener("resize", closeMenu);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", closeMenu);
      window.removeEventListener("resize", closeMenu);
    };
  }, [activeId, closeMenu, enabledItems, menuOpen]);

  // Smart viewport edge clamping & transform-origin calculation
  useLayoutEffect(() => {
    if (!menu || !panelRef.current) return;
    const rect = panelRef.current.getBoundingClientRect();
    const pad = MENU_VIEWPORT_PAD;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const overflowsRight = menu.x + rect.width + pad > vw;
    const overflowsBottom = menu.y + rect.height + pad > vh;

    const preferredLeft = overflowsRight ? menu.x - rect.width : menu.x;
    const preferredTop = overflowsBottom ? menu.y - rect.height : menu.y;

    const left = Math.max(pad, Math.min(preferredLeft, vw - rect.width - pad));
    const top = Math.max(pad, Math.min(preferredTop, vh - rect.height - pad));

    setPos({
      left,
      top,
      origin: `${overflowsBottom ? "bottom" : "top"} ${
        overflowsRight ? "right" : "left"
      }`,
    });
  }, [menu, sections]);

  return createPortal(
    <AnimatePresence>
      {menu && (
        <motion.div
          key="global-context-menu"
          ref={panelRef}
          role="menu"
          aria-label="Halcyon context menu"
          initial={
            enableAnimations ? { opacity: 0, scale: 0.95 } : { opacity: 1, scale: 1 }
          }
          animate={{ opacity: 1, scale: 1 }}
          exit={
            enableAnimations
              ? {
                  opacity: 0,
                  scale: 0.97,
                  transition: { duration: 0.09, ease: "easeIn" },
                }
              : { opacity: 0, transition: instantTransition }
          }
          transition={
            enableAnimations
              ? { duration: 0.13, ease: gentleEase }
              : instantTransition
          }
          style={{
            left: pos.left,
            top: pos.top,
            transformOrigin: pos.origin,
          }}
          onMouseDown={(e) => {
            // Preserve underlying text selection / input caret while clicking menu actions
            e.preventDefault();
          }}
          onMouseLeave={() => setActiveId(null)}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          className={cn(
            "fixed z-[80] min-w-[228px] max-w-[272px] w-max max-h-[calc(100vh-20px)] overflow-y-auto rounded-xl border border-white/[0.08] p-1.5 shadow-[inset_0_1px_0_var(--surface-highlight),var(--shadow-popover)] select-none",
            enableBackdropBlur
              ? "bg-[var(--bg-surface)]/95 backdrop-blur-md"
              : "bg-[var(--bg-surface)]",
            showDitherTextures && "surface-dot-grid"
          )}
        >
          <div className="relative z-10">
            {sections.map((section, sectionIdx) => (
              <div key={section.id}>
                {sectionIdx > 0 && (
                  <div
                    role="separator"
                    className="my-1 h-px bg-[var(--border-hairline)]"
                  />
                )}

                {section.isGameHeader && section.label ? (
                  <div className="mb-0.5 flex items-center justify-between gap-2 px-2.5 pt-1 pb-1">
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{
                          backgroundColor: section.accentColor,
                          boxShadow: section.accentSoft
                            ? `0 0 0 3px ${section.accentSoft}`
                            : undefined,
                        }}
                      />
                      <span className="truncate text-[11.5px] font-medium text-[var(--text-primary)]">
                        {section.label}
                      </span>
                    </span>
                    {section.badge && (
                      <span className="shrink-0 rounded-full border border-[#82be90]/25 bg-[#82be90]/12 px-1.5 py-0.5 text-[10px] font-medium leading-none text-[#82be90]">
                        {section.badge}
                      </span>
                    )}
                  </div>
                ) : section.label ? (
                  <div className="flex items-center justify-between gap-2 px-2.5 pt-1 pb-0.5">
                    <span className="truncate text-[10.5px] font-medium tracking-[0.02em] text-[var(--text-subtle)]">
                      {section.label}
                    </span>
                    {section.metaText && (
                      <span className="max-w-[120px] truncate text-[10.5px] text-[var(--text-subtle)]/80">
                        {section.metaText}
                      </span>
                    )}
                  </div>
                ) : null}

                {section.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeId === item.id && !item.disabled;
                  const isToggle = typeof item.checked === "boolean";

                  return (
                    <button
                      key={item.id}
                      ref={(node) => {
                        if (node) {
                          itemRefs.current.set(item.id, node);
                        } else {
                          itemRefs.current.delete(item.id);
                        }
                      }}
                      type="button"
                      role={isToggle ? "menuitemcheckbox" : "menuitem"}
                      aria-checked={isToggle ? item.checked : undefined}
                      disabled={item.disabled}
                      data-active={isActive ? "true" : undefined}
                      onMouseEnter={() => {
                        if (!item.disabled) setActiveId(item.id);
                      }}
                      onClick={() => {
                        if (!item.disabled) item.onSelect();
                      }}
                      className={cn(
                        "btn-press flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left text-[12px] transition-colors duration-75 outline-none disabled:pointer-events-none disabled:opacity-35",
                        item.danger
                          ? isActive
                            ? "bg-[var(--danger-bg)] text-[#f2bfc5]"
                            : "text-[var(--danger-text)] hover:bg-[var(--danger-bg)] hover:text-[#f2bfc5]"
                          : isActive
                          ? "bg-white/[0.07] text-[var(--text-primary)]"
                          : "text-[var(--text-secondary)] hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className={cn(
                            "h-3.5 w-3.5 shrink-0 transition-colors duration-75",
                            item.danger
                              ? "text-current"
                              : isActive
                              ? "text-[var(--text-primary)]"
                              : "text-[var(--text-muted)]",
                            item.iconClassName
                          )}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>

                      {isToggle ? (
                        item.checked ? (
                          <Check className="h-3.5 w-3.5 shrink-0 text-[var(--tone-success)]" />
                        ) : null
                      ) : item.shortcut ? (
                        <span className="shrink-0 text-[11px] tabular-nums-ui text-[var(--text-subtle)]">
                          {item.shortcut}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
