import type { OverviewWidgetId } from "../components/OverviewWidgets";

export const GRID_COLS = 6;
export const GRID_ROW_HEIGHT = 188;
export const GRID_GAP = 14;

export interface GridWidgetItem {
  id: OverviewWidgetId;
  x: number; // 0 .. GRID_COLS - 1
  y: number; // 0 .. N
  w: number; // 1 .. GRID_COLS
  h: number; // 1 .. 4
  config?: Record<string, unknown>;
}

export interface GridConstraints {
  defaultW: number;
  defaultH: number;
  minW: number;
  maxW: number;
  minH: number;
  maxH: number;
}

export type GridLimitsInput =
  | Partial<GridConstraints>
  | ((id: OverviewWidgetId) => Partial<GridConstraints> | undefined)
  | Partial<Record<OverviewWidgetId, Partial<GridConstraints>>>;

export interface OverviewLayoutPreset {
  id: "balanced" | "daily_command" | "compact_focus";
  name: string;
  description: string;
  widgets: GridWidgetItem[];
}

type KnownPresetWidgetId =
  | OverviewWidgetId
  | "action_queue"
  | "launch_dock"
  | "playtime_pulse"
  | "daily_radar"
  | "currency_ledger"
  | "arknights_riic"
  | "automation_ops"
  | "live_screen";

function presetItem(
  id: KnownPresetWidgetId,
  x: number,
  y: number,
  w: number,
  h: number,
  config?: Record<string, unknown>
): GridWidgetItem {
  return config
    ? { id: id as OverviewWidgetId, x, y, w, h, config: { ...config } }
    : { id: id as OverviewWidgetId, x, y, w, h };
}

export const OVERVIEW_LAYOUT_PRESETS: OverviewLayoutPreset[] = [
  {
    id: "balanced",
    name: "Balanced Hub",
    description:
      "Game cards up top with live stamina, endgame timers, server resets, daily check-ins, and recent runs.",
    widgets: [
      presetItem("game_genshin", 0, 0, 2, 1),
      presetItem("game_hsr", 2, 0, 2, 1),
      presetItem("game_zzz", 4, 0, 2, 1),
      presetItem("stamina_tracker", 0, 1, 3, 2),
      presetItem("endgame_tracker", 3, 1, 3, 2),
      presetItem("reset_countdowns", 0, 3, 3, 1),
      presetItem("daily_checkins", 3, 3, 3, 1),
      presetItem("recent_runs", 0, 4, 6, 1),
    ],
  },
  {
    id: "daily_command",
    name: "Daily Command",
    description:
      "Action queue and quick launch dock paired with stamina, side chores radar, banner pity, and automation controls.",
    widgets: [
      presetItem("action_queue", 0, 0, 6, 1),
      presetItem("launch_dock", 0, 1, 6, 1),
      presetItem("stamina_tracker", 0, 2, 3, 2),
      presetItem("daily_radar", 3, 2, 3, 2),
      presetItem("pity_tracker", 0, 4, 3, 1),
      presetItem("automation_ops", 3, 4, 3, 1),
    ],
  },
  {
    id: "compact_focus",
    name: "Compact Focus",
    description:
      "Streamlined command strip with quick launch dock, action queue, server resets, endgame progress, and playtime.",
    widgets: [
      presetItem("launch_dock", 0, 0, 6, 1),
      presetItem("action_queue", 0, 1, 3, 1),
      presetItem("reset_countdowns", 3, 1, 3, 1),
      presetItem("endgame_tracker", 0, 2, 3, 2),
      presetItem("playtime_pulse", 3, 2, 3, 2),
    ],
  },
];

function cloneWidget(item: GridWidgetItem): GridWidgetItem {
  return item.config !== undefined
    ? { ...item, config: { ...item.config } }
    : { id: item.id, x: item.x, y: item.y, w: item.w, h: item.h };
}

function resolveLimits(
  id: OverviewWidgetId,
  limits?: GridLimitsInput
): Partial<GridConstraints> | undefined {
  if (!limits) return undefined;
  if (typeof limits === "function") return limits(id);
  if (
    "minW" in limits ||
    "maxW" in limits ||
    "minH" in limits ||
    "maxH" in limits ||
    "defaultW" in limits ||
    "defaultH" in limits
  ) {
    return limits as Partial<GridConstraints>;
  }
  return (
    limits as Partial<Record<OverviewWidgetId, Partial<GridConstraints>>>
  )[id];
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function sanitizeGridRect(item: GridWidgetItem): GridWidgetItem {
  const w = Math.max(1, Math.min(GRID_COLS, Math.round(finiteOr(item.w, 1))));
  const h = Math.max(1, Math.round(finiteOr(item.h, 1)));
  const x = Math.max(0, Math.min(GRID_COLS - w, Math.round(finiteOr(item.x, 0))));
  const y = Math.max(0, Math.round(finiteOr(item.y, 0)));
  return item.config !== undefined
    ? { id: item.id, x, y, w, h, config: { ...item.config } }
    : { id: item.id, x, y, w, h };
}

export function rectsOverlap(a: GridWidgetItem, b: GridWidgetItem): boolean {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

export function clampWidget(
  item: GridWidgetItem,
  limits?: GridLimitsInput
): GridWidgetItem {
  const lim = resolveLimits(item.id, limits);
  const minW = Math.max(1, Math.min(GRID_COLS, Math.round(finiteOr(lim?.minW, 2))));
  const maxW = Math.max(
    minW,
    Math.min(GRID_COLS, Math.round(finiteOr(lim?.maxW, GRID_COLS)))
  );
  const minH = Math.max(1, Math.round(finiteOr(lim?.minH, 1)));
  const maxH = Math.max(minH, Math.round(finiteOr(lim?.maxH, 3)));
  const rawW = finiteOr(item.w, finiteOr(lim?.defaultW, minW));
  const rawH = finiteOr(item.h, finiteOr(lim?.defaultH, minH));
  const rawX = finiteOr(item.x, 0);
  const rawY = finiteOr(item.y, 0);
  const w = Math.max(minW, Math.min(maxW, Math.round(rawW)));
  const h = Math.max(minH, Math.min(maxH, Math.round(rawH)));
  const x = Math.max(0, Math.min(GRID_COLS - w, Math.round(rawX)));
  const y = Math.max(0, Math.round(rawY));
  return item.config !== undefined
    ? { id: item.id, x, y, w, h, config: { ...item.config } }
    : { id: item.id, x, y, w, h };
}

export function dedupeGridWidgets(items: GridWidgetItem[]): GridWidgetItem[] {
  const seen = new Set<string>();
  const out: GridWidgetItem[] = [];
  for (const item of items) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(cloneWidget(item));
  }
  return out;
}

/**
 * Push colliding widgets gently downward so no two widgets ever overlap,
 * keeping `pinnedId` fixed at its newly dropped/resized coordinates.
 */
export function resolveGridCollisions(
  items: GridWidgetItem[],
  pinnedId?: OverviewWidgetId
): GridWidgetItem[] {
  const list = dedupeGridWidgets(items).map(sanitizeGridRect);
  const sorted = [...list].sort((a, b) => {
    if (a.id === pinnedId) return -1;
    if (b.id === pinnedId) return 1;
    if (a.y !== b.y) return a.y - b.y;
    return a.x - b.x;
  });

  const placed: GridWidgetItem[] = [];
  for (const item of sorted) {
    const cur = cloneWidget(item);
    // Each iteration jumps strictly past at least one overlapping placed item
    // (nextY >= p.y + p.h > cur.y), so this provably terminates in <= placed.length + 1
    // iterations with zero overlaps.
    while (true) {
      let nextY = cur.y;
      let overlapped = false;
      for (const p of placed) {
        if (rectsOverlap(cur, p)) {
          overlapped = true;
          nextY = Math.max(nextY, p.y + p.h);
        }
      }
      if (!overlapped) break;
      cur.y = nextY;
    }
    placed.push(cur);
  }

  // Return in consistent top-to-bottom, left-to-right order
  return placed.sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));
}

export const resolveCollisions = resolveGridCollisions;

/**
 * Compact widgets upward to close empty vertical gaps without creating overlaps.
 */
export function packGrid(items: GridWidgetItem[]): GridWidgetItem[] {
  const sorted = dedupeGridWidgets(items)
    .map(sanitizeGridRect)
    .sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));
  const placed: GridWidgetItem[] = [];
  for (const item of sorted) {
    const cur = { ...cloneWidget(item), y: 0 };
    // Jump directly past the lowest overlapping placed widget; no valid y exists
    // in [cur.y, p.y + p.h), so this finds the exact minimum non-overlapping row
    // in <= placed.length + 1 steps for any number of widgets.
    while (true) {
      let nextY = cur.y;
      let overlapped = false;
      for (const p of placed) {
        if (rectsOverlap(cur, p)) {
          overlapped = true;
          nextY = Math.max(nextY, p.y + p.h);
        }
      }
      if (!overlapped) break;
      cur.y = nextY;
    }
    placed.push(cur);
  }
  return placed.sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));
}

/**
 * Insert or move a widget to its requested coordinates (clamped to limits) and
 * push any overlapping widgets cleanly downward while keeping `widget` pinned.
 */
export function placeWidgetAt(
  items: GridWidgetItem[],
  widget: GridWidgetItem,
  limits?: GridLimitsInput
): GridWidgetItem[] {
  const clean = dedupeGridWidgets(items);
  const clamped = clampWidget(widget, limits);
  const exists = clean.some((it) => it.id === clamped.id);
  const next = exists
    ? clean.map((it) => (it.id === clamped.id ? clamped : it))
    : [...clean, clamped];
  return resolveGridCollisions(next, clamped.id);
}

/**
 * Place a moved widget at (targetX, targetY).
 * If it lands directly on a single widget of identical dimensions, cleanly swap their positions!
 * Otherwise snap it to (targetX, targetY) and push overlapping widgets down.
 */
export function moveGridWidget(
  items: GridWidgetItem[],
  movedId: OverviewWidgetId,
  targetX: number,
  targetY: number
): GridWidgetItem[] {
  const clean = dedupeGridWidgets(items).map(sanitizeGridRect);
  const current = clean.find((it) => it.id === movedId);
  if (!current) return clean;

  const clampedX = Math.max(
    0,
    Math.min(GRID_COLS - current.w, Math.round(finiteOr(targetX, current.x)))
  );
  const clampedY = Math.max(0, Math.round(finiteOr(targetY, current.y)));
  if (clampedX === current.x && clampedY === current.y) return clean;

  const candidate: GridWidgetItem = {
    ...cloneWidget(current),
    x: clampedX,
    y: clampedY,
  };

  const others = clean.filter((it) => it.id !== movedId);
  const overlapping = others.filter((it) => rectsOverlap(candidate, it));

  // Direct 1-for-1 swap when dropping onto a single same-sized widget (feels super crisp!)
  if (
    overlapping.length === 1 &&
    overlapping[0].w === current.w &&
    overlapping[0].h === current.h
  ) {
    const target = overlapping[0];
    const swapped = clean.map((it) => {
      if (it.id === movedId) {
        return { ...cloneWidget(it), x: target.x, y: target.y };
      }
      if (it.id === target.id) {
        return { ...cloneWidget(it), x: current.x, y: current.y };
      }
      return it;
    });
    return resolveGridCollisions(swapped, movedId);
  }

  const next = clean.map((it) => (it.id === movedId ? candidate : it));
  return resolveGridCollisions(next, movedId);
}

/**
 * Reflow an ordered list of widgets into the 6-column grid top-to-bottom,
 * left-to-right with zero overlaps while preserving each widget's size and config.
 */
export function reflowGridWidgets(
  items: GridWidgetItem[],
  limits?: GridLimitsInput
): GridWidgetItem[] {
  const clean = dedupeGridWidgets(items);
  const placed: GridWidgetItem[] = [];
  for (const item of clean) {
    const clamped = clampWidget(item, limits);
    const slot = findNextFreeSlot(placed, clamped.w, clamped.h);
    placed.push({
      ...clamped,
      x: slot.x,
      y: slot.y,
    });
  }
  return placed.sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));
}

/**
 * Reorder widgets when dragging `activeId` onto `overId` (e.g. via @dnd-kit/sortable).
 * - Identical dimensions: crisp 1-for-1 coordinate swap keeping surrounding cards anchored.
 * - Different dimensions: moves `activeId` to `overId`'s visual order index and cleanly
 *   reflows the grid via `reflowGridWidgets` with zero overlaps.
 */
export function reorderGridWidgets(
  items: GridWidgetItem[],
  activeId: OverviewWidgetId,
  overId: OverviewWidgetId,
  limits?: GridLimitsInput
): GridWidgetItem[] {
  const clean = dedupeGridWidgets(items).sort((a, b) =>
    a.y !== b.y ? a.y - b.y : a.x - b.x
  );
  if (activeId === overId) return clean;

  const oldIndex = clean.findIndex((it) => it.id === activeId);
  const newIndex = clean.findIndex((it) => it.id === overId);
  if (oldIndex === -1 || newIndex === -1) return clean;

  const active = clean[oldIndex];
  const over = clean[newIndex];

  if (active.w === over.w && active.h === over.h) {
    const swapped = clean.map((it) => {
      if (it.id === activeId) {
        return { ...cloneWidget(it), x: over.x, y: over.y };
      }
      if (it.id === overId) {
        return { ...cloneWidget(it), x: active.x, y: active.y };
      }
      return it;
    });
    return resolveGridCollisions(swapped, activeId);
  }

  const reordered = [...clean];
  const [moved] = reordered.splice(oldIndex, 1);
  reordered.splice(newIndex, 0, moved);
  return reflowGridWidgets(reordered, limits);
}

/**
 * Resize a widget in place and push any newly-overlapped widgets cleanly downward.
 */
export function resizeGridWidget(
  items: GridWidgetItem[],
  resizedId: OverviewWidgetId,
  newW: number,
  newH: number,
  limits?: GridLimitsInput
): GridWidgetItem[] {
  const clean = dedupeGridWidgets(items);
  const next = clean.map((it) =>
    it.id === resizedId
      ? clampWidget({ ...cloneWidget(it), w: newW, h: newH }, limits)
      : it
  );
  return resolveGridCollisions(next, resizedId);
}

export const resizeWidget = resizeGridWidget;

/**
 * Deduplicate, repair any invalid coordinates, clamp every widget against optional
 * per-widget constraints, and resolve collisions while preserving widget `config`.
 */
export function normalizeGridLayout(
  items: GridWidgetItem[],
  limits?: GridLimitsInput
): GridWidgetItem[] {
  const seen = new Set<string>();
  const normalized: GridWidgetItem[] = [];

  for (const raw of items) {
    if (!raw?.id || seen.has(raw.id)) continue;
    seen.add(raw.id);
    const lim = resolveLimits(raw.id, limits);
    const hasCoords =
      typeof raw.x === "number" &&
      typeof raw.y === "number" &&
      typeof raw.w === "number" &&
      typeof raw.h === "number" &&
      Number.isFinite(raw.x) &&
      Number.isFinite(raw.y) &&
      Number.isFinite(raw.w) &&
      Number.isFinite(raw.h);

    if (hasCoords) {
      normalized.push(clampWidget(raw, lim));
    } else {
      const w = lim?.defaultW ?? 3;
      const h = lim?.defaultH ?? 1;
      const slot = findNextFreeSlot(normalized, w, h);
      normalized.push(
        clampWidget(
          {
            ...cloneWidget(raw),
            x: slot.x,
            y: slot.y,
            w,
            h,
          },
          lim
        )
      );
    }
  }

  return resolveGridCollisions(normalized);
}

/**
 * Find the first open (x, y) grid cell that fits a widget of size (w, h).
 */
export function findNextFreeSlot(
  items: GridWidgetItem[],
  w: number,
  h: number
): { x: number; y: number } {
  const clean = dedupeGridWidgets(items).map(sanitizeGridRect);
  const safeW = Math.max(1, Math.min(GRID_COLS, Math.round(finiteOr(w, 1))));
  const safeH = Math.max(1, Math.round(finiteOr(h, 1)));
  const maxRow = clean.reduce((m, it) => Math.max(m, it.y + it.h), 0);

  for (let y = 0; y <= maxRow + 1; y++) {
    for (let x = 0; x <= GRID_COLS - safeW; x++) {
      const probe: GridWidgetItem = {
        id: "game_genshin",
        x,
        y,
        w: safeW,
        h: safeH,
      };
      if (!clean.some((it) => rectsOverlap(probe, it))) {
        return { x, y };
      }
    }
  }
  return { x: 0, y: maxRow };
}

export function getGridRowCount(items: GridWidgetItem[], extraRows = 0): number {
  const safeExtra = Math.round(finiteOr(extraRows, 0));
  const maxRow = items.reduce((m, it) => {
    const bottom = finiteOr(it.y, 0) + Math.max(1, finiteOr(it.h, 1));
    return Math.max(m, bottom);
  }, 0);
  return Math.max(2, Math.round(maxRow) + safeExtra);
}
