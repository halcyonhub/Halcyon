import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ArrowRight,
  RefreshCw,
  Search,
  Play,
  Square,
  Workflow,
  PanelLeft,
  Sun,
  Moon,
  Zap,
  Trash2,
  FolderOpen,
  Bell,
  Copy,
  Scissors,
  Clipboard,
  Check,
  Keyboard,
} from "lucide-react";
import { cn } from "../lib/utils";

export interface ContextMenuProps {
  canGoBack: boolean;
  canGoForward: boolean;
  isRunning: boolean;
  sidebarOpen: boolean;
  resolvedTheme: "dark" | "light";
  lowPerfMode: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  onRefresh: () => void;
  onOpenCommandPalette: () => void;
  onOpenRoutines: () => void;
  onRunDefault: () => void;
  onStop: () => void;
  onToggleSidebar: () => void;
  onToggleTheme: () => void;
  onToggleLowPerf: () => void;
  onOpenNotifications: () => void;
  onOpenShortcuts: () => void;
  onCleanup: () => void;
  onOpenFolder: () => void;
}

interface MenuState {
  x: number;
  y: number;
  isEditable: boolean;
  selectedText: string;
  targetEl: HTMLElement | null;
}

export function GlobalContextMenu(props: ContextMenuProps) {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      // Allow components with explicit custom context menus (e.g. React Flow nodes) to opt out if desired
      if (target?.closest("[data-custom-context='true']")) {
        return;
      }
      e.preventDefault();
      const isEditable = Boolean(
        target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.isContentEditable)
      );
      const selectedText = window.getSelection()?.toString() ?? "";
      setMenu({
        x: e.clientX,
        y: e.clientY,
        isEditable,
        selectedText,
        targetEl: target,
      });
    };

    const close = () => setMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(null);
    };

    window.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("mousedown", (e) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        close();
      }
    });
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
    };
  }, []);

  useLayoutEffect(() => {
    if (!menu || !panelRef.current) return;
    const rect = panelRef.current.getBoundingClientRect();
    const pad = 8;
    const left = Math.min(menu.x, window.innerWidth - rect.width - pad);
    const top = Math.min(menu.y, window.innerHeight - rect.height - pad);
    setPos({
      left: Math.max(pad, left),
      top: Math.max(pad, top),
    });
  }, [menu]);

  if (!menu) return null;

  const act = (fn: () => void) => {
    setMenu(null);
    fn();
  };

  const handleCopy = async () => {
    setMenu(null);
    if (menu.selectedText) {
      await navigator.clipboard.writeText(menu.selectedText).catch(() => {
        document.execCommand("copy");
      });
    }
  };

  const handleCut = () => {
    setMenu(null);
    menu.targetEl?.focus();
    document.execCommand("cut");
  };

  const handlePaste = async () => {
    setMenu(null);
    const el = menu.targetEl as HTMLInputElement | HTMLTextAreaElement | null;
    if (!el) return;
    el.focus();
    try {
      const text = await navigator.clipboard.readText();
      if (typeof el.selectionStart === "number" && typeof el.selectionEnd === "number") {
        const start = el.selectionStart;
        const end = el.selectionEnd;
        const nextVal = el.value.slice(0, start) + text + el.value.slice(end);
        const proto =
          el.tagName === "TEXTAREA"
            ? window.HTMLTextAreaElement.prototype
            : window.HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
        setter?.call(el, nextVal);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.setSelectionRange(start + text.length, start + text.length);
      } else {
        document.execCommand("insertText", false, text);
      }
    } catch {
      document.execCommand("paste");
    }
  };

  const itemCls =
    "btn-press flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-35 disabled:pointer-events-none";

  return createPortal(
    <div
      ref={panelRef}
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
      className="animate-modal-enter surface-card fixed z-[80] w-[238px] rounded-xl bg-[var(--bg-surface)]/96 p-1.5 shadow-[0_22px_54px_rgba(0,0,0,0.6)] backdrop-blur-md select-none"
    >
      {/* Text editing group if inside an input or text is selected */}
      {(menu.isEditable || menu.selectedText.length > 0) && (
        <>
          {menu.isEditable && (
            <button type="button" onClick={handleCut} className={itemCls}>
              <span className="flex items-center gap-2.5">
                <Scissors className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <span>Cut</span>
              </span>
              <span className="font-mono-tech text-[10px] text-[var(--text-subtle)]">Ctrl+X</span>
            </button>
          )}
          <button
            type="button"
            disabled={!menu.selectedText}
            onClick={handleCopy}
            className={itemCls}
          >
            <span className="flex items-center gap-2.5">
              <Copy className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              <span>Copy</span>
            </span>
            <span className="font-mono-tech text-[10px] text-[var(--text-subtle)]">Ctrl+C</span>
          </button>
          {menu.isEditable && (
            <button type="button" onClick={handlePaste} className={itemCls}>
              <span className="flex items-center gap-2.5">
                <Clipboard className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <span>Paste</span>
              </span>
              <span className="font-mono-tech text-[10px] text-[var(--text-subtle)]">Ctrl+V</span>
            </button>
          )}
          <div className="my-1.5 h-px bg-[var(--border-hairline)]" />
        </>
      )}

      {/* Navigation */}
      <button
        type="button"
        disabled={!props.canGoBack}
        onClick={() => act(props.onGoBack)}
        className={itemCls}
      >
        <span className="flex items-center gap-2.5">
          <ArrowLeft className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <span>Back</span>
        </span>
        <span className="font-mono-tech text-[10px] text-[var(--text-subtle)]">Alt+←</span>
      </button>
      <button
        type="button"
        disabled={!props.canGoForward}
        onClick={() => act(props.onGoForward)}
        className={itemCls}
      >
        <span className="flex items-center gap-2.5">
          <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <span>Forward</span>
        </span>
        <span className="font-mono-tech text-[10px] text-[var(--text-subtle)]">Alt+→</span>
      </button>
      <button type="button" onClick={() => act(props.onRefresh)} className={itemCls}>
        <span className="flex items-center gap-2.5">
          <RefreshCw className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <span>Refresh data</span>
        </span>
        <span className="font-mono-tech text-[10px] text-[var(--text-subtle)]">Ctrl+R</span>
      </button>

      <div className="my-1.5 h-px bg-[var(--border-hairline)]" />

      {/* Automation & Quick Actions */}
      <button type="button" onClick={() => act(props.onOpenCommandPalette)} className={itemCls}>
        <span className="flex items-center gap-2.5">
          <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <span>Quick actions</span>
        </span>
        <span className="font-mono-tech text-[10px] text-[var(--text-subtle)]">Ctrl+K</span>
      </button>

      {props.isRunning ? (
        <button
          type="button"
          onClick={() => act(props.onStop)}
          className={cn(
            itemCls,
            "text-[#eba5ad] hover:bg-[var(--danger-bg)] hover:text-[#f2bfc5]"
          )}
        >
          <span className="flex items-center gap-2.5">
            <Square className="h-3.5 w-3.5 fill-current" />
            <span>Stop active run</span>
          </span>
        </button>
      ) : (
        <button type="button" onClick={() => act(props.onRunDefault)} className={itemCls}>
          <span className="flex items-center gap-2.5">
            <Play className="h-3.5 w-3.5 translate-x-[0.5px] fill-current text-[var(--text-muted)]" />
            <span>Run default routine</span>
          </span>
        </button>
      )}

      <button type="button" onClick={() => act(props.onOpenRoutines)} className={itemCls}>
        <span className="flex items-center gap-2.5">
          <Workflow className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <span>Open Visual Routines</span>
        </span>
      </button>

      <button type="button" onClick={() => act(props.onOpenNotifications)} className={itemCls}>
        <span className="flex items-center gap-2.5">
          <Bell className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <span>Notification Tray</span>
        </span>
        <span className="font-mono-tech text-[10px] text-[var(--text-subtle)]">Ctrl+Q</span>
      </button>

      <div className="my-1.5 h-px bg-[var(--border-hairline)]" />

      {/* View Toggles with checkmarks (Collapse-style) */}
      <button type="button" onClick={() => act(props.onToggleSidebar)} className={itemCls}>
        <span className="flex items-center gap-2.5">
          <PanelLeft className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <span>Expanded sidebar</span>
        </span>
        {props.sidebarOpen && <Check className="h-3.5 w-3.5 text-[#82be90]" />}
      </button>

      <button type="button" onClick={() => act(props.onToggleLowPerf)} className={itemCls}>
        <span className="flex items-center gap-2.5">
          <Zap className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <span>Low performance mode</span>
        </span>
        {props.lowPerfMode && <Check className="h-3.5 w-3.5 text-[#82be90]" />}
      </button>

      <button type="button" onClick={() => act(props.onToggleTheme)} className={itemCls}>
        <span className="flex items-center gap-2.5">
          {props.resolvedTheme === "dark" ? (
            <Sun className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          ) : (
            <Moon className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          )}
          <span>
            Switch to {props.resolvedTheme === "dark" ? "light" : "dark"} theme
          </span>
        </span>
      </button>

      <div className="my-1.5 h-px bg-[var(--border-hairline)]" />

      {/* Utilities */}
      <button type="button" onClick={() => act(props.onOpenShortcuts)} className={itemCls}>
        <span className="flex items-center gap-2.5">
          <Keyboard className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <span>Keyboard shortcuts</span>
        </span>
      </button>

      <button
        type="button"
        disabled={props.isRunning}
        onClick={() => act(props.onCleanup)}
        className={itemCls}
      >
        <span className="flex items-center gap-2.5">
          <Trash2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <span>Clean up processes</span>
        </span>
      </button>

      <button type="button" onClick={() => act(props.onOpenFolder)} className={itemCls}>
        <span className="flex items-center gap-2.5">
          <FolderOpen className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <span>Open C:\Automation</span>
        </span>
      </button>
    </div>,
    document.body
  );
}
