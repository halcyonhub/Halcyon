export type ShortcutId =
  | "openShortcuts"
  | "commandPalette"
  | "goOverview"
  | "goRoutines"
  | "goHistory"
  | "goSettings"
  | "toggleNotifications"
  | "toggleSidebar"
  | "refreshData"
  | "openFolder"
  | "runDefaultRoutine";

export type ShortcutCategory = "General" | "Navigation" | "Automation";

export interface ShortcutBinding {
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
  key: string; // normalized lowercase or named key like "tab", "f5", ","
}

export interface ShortcutDefinition {
  id: ShortcutId;
  category: ShortcutCategory;
  title: string;
  description?: string;
  defaultBinding: ShortcutBinding;
}

export const SHORTCUT_DEFINITIONS: ShortcutDefinition[] = [
  {
    id: "openShortcuts",
    category: "General",
    title: "Open Keyboard Shortcuts menu",
    description: "Can also be accessed from the Settings page.",
    defaultBinding: { ctrl: true, key: "/" },
  },
  {
    id: "commandPalette",
    category: "General",
    title: "Open Quick Actions palette",
    description: "Search games, routines, and actions from anywhere.",
    defaultBinding: { ctrl: true, key: "k" },
  },
  {
    id: "toggleNotifications",
    category: "General",
    title: "Open Notification Tray",
    description: "Toggle the slide-over notification feed.",
    defaultBinding: { ctrl: true, key: "q" },
  },
  {
    id: "toggleSidebar",
    category: "General",
    title: "Toggle Sidebar",
    description: "Switch between full sidebar and compact icon rail.",
    defaultBinding: { ctrl: true, key: "b" },
  },
  {
    id: "refreshData",
    category: "General",
    title: "Refresh dashboard & HoYoLAB notes",
    description: "Rescans your Halcyon workspace and updates live stamina notes.",
    defaultBinding: { ctrl: true, key: "r" },
  },
  {
    id: "goOverview",
    category: "Navigation",
    title: "Go to Overview",
    defaultBinding: { ctrl: true, key: "h" },
  },
  {
    id: "goRoutines",
    category: "Navigation",
    title: "Go to Routines & Schedule",
    defaultBinding: { ctrl: true, shift: true, key: "r" },
  },
  {
    id: "goHistory",
    category: "Navigation",
    title: "Go to Run History",
    defaultBinding: { ctrl: true, shift: true, key: "h" },
  },
  {
    id: "goSettings",
    category: "Navigation",
    title: "Go to Settings",
    defaultBinding: { ctrl: true, key: "," },
  },
  {
    id: "runDefaultRoutine",
    category: "Automation",
    title: "Run default Routine",
    description: "Launches your default routine immediately.",
    defaultBinding: { ctrl: true, shift: true, key: "enter" },
  },
  {
    id: "openFolder",
    category: "Automation",
    title: "Open Halcyon folder",
    defaultBinding: { ctrl: true, shift: true, key: "o" },
  },
];

export type ShortcutMap = Record<ShortcutId, ShortcutBinding>;

const STORAGE_SHORTCUTS = "halcyon.shortcuts.v1";

export function getDefaultShortcuts(): ShortcutMap {
  const out = {} as ShortcutMap;
  for (const def of SHORTCUT_DEFINITIONS) {
    out[def.id] = { ...def.defaultBinding };
  }
  return out;
}

export function loadShortcuts(): ShortcutMap {
  const defaults = getDefaultShortcuts();
  try {
    const raw = localStorage.getItem(STORAGE_SHORTCUTS);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<ShortcutMap>;
    for (const def of SHORTCUT_DEFINITIONS) {
      const b = parsed[def.id];
      if (b && typeof b.key === "string" && b.key.length > 0) {
        defaults[def.id] = {
          ctrl: Boolean(b.ctrl),
          shift: Boolean(b.shift),
          alt: Boolean(b.alt),
          key: b.key.toLowerCase(),
        };
      }
    }
  } catch {
    // ignore
  }
  return defaults;
}

export function saveShortcuts(map: ShortcutMap): void {
  localStorage.setItem(STORAGE_SHORTCUTS, JSON.stringify(map));
}

export function matchesShortcut(
  e: KeyboardEvent,
  binding: ShortcutBinding
): boolean {
  const ctrl = e.ctrlKey || e.metaKey;
  if (Boolean(binding.ctrl) !== ctrl) return false;
  if (Boolean(binding.shift) !== e.shiftKey) return false;
  if (Boolean(binding.alt) !== e.altKey) return false;
  return e.key.toLowerCase() === binding.key.toLowerCase();
}

export function formatKeycapTokens(binding: ShortcutBinding): string[] {
  const parts: string[] = [];
  if (binding.ctrl) parts.push("Ctrl");
  if (binding.alt) parts.push("Alt");
  if (binding.shift) parts.push("Shift");

  const k = binding.key.toLowerCase();
  const prettyMap: Record<string, string> = {
    enter: "Enter",
    tab: "Tab",
    escape: "Esc",
    " ": "Space",
    arrowleft: "←",
    arrowright: "→",
    arrowup: "↑",
    arrowdown: "↓",
  };
  parts.push(prettyMap[k] ?? (k.length === 1 ? k.toUpperCase() : k.toUpperCase()));
  return parts;
}

export function formatShortcutLabel(binding: ShortcutBinding): string {
  return formatKeycapTokens(binding).join(" + ");
}
