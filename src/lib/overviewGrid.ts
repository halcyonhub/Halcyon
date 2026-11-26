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
}

export interface GridConstraints {
  defaultW: number;
  defaultH: number;
  minW: number;
  maxW: number;
  minH: number;
  maxH: number;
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
  limits?: Partial<GridConstraints>
): GridWidgetItem {
  const minW = limits?.minW ?? 2;
  const maxW = Math.min(GRID_COLS, limits?.maxW ?? GRID_COLS);
  const minH = limits?.minH ?? 1;
  const maxH = limits?.maxH ?? 3;
  const w = Math.max(minW, Math.min(maxW, Math.round(item.w)));
  const h = Math.max(minH, Math.min(maxH, Math.round(item.h)));
  const x = Math.max(0, Math.min(GRID_COLS - w, Math.round(item.x)));
  const y = Math.max(0, Math.round(item.y));
  return { id: item.id, x, y, w, h };
}

export function dedupeGridWidgets(items: GridWidgetItem[]): GridWidgetItem[] {
  const seen = new Set<string>();
  const out: GridWidgetItem[] = [];
  for (const item of items) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push({ ...item });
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
  const list = dedupeGridWidgets(items).map((it) => ({ ...it }));
  const sorted = [...list].sort((a, b) => {
    if (a.id === pinnedId) return -1;
    if (b.id === pinnedId) return 1;
    if (a.y !== b.y) return a.y - b.y;
    return a.x - b.x;
  });

  const placed: GridWidgetItem[] = [];
  for (const item of sorted) {
    const cur = { ...item };
    let guard = 0;
    while (placed.some((p) => rectsOverlap(cur, p)) && guard < 100) {
      // Jump directly below the lowest overlapping item
      let nextY = cur.y + 1;
      for (const p of placed) {
        if (rectsOverlap(cur, p)) {
          nextY = Math.max(nextY, p.y + p.h);
        }
      }
      cur.y = nextY;
      guard++;
    }
    placed.push(cur);
  }

  // Return in consistent top-to-bottom, left-to-right order
  return placed.sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));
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
  const clean = dedupeGridWidgets(items);
  const current = clean.find((it) => it.id === movedId);
  if (!current) return clean;

  const clampedX = Math.max(0, Math.min(GRID_COLS - current.w, Math.round(targetX)));
  const clampedY = Math.max(0, Math.round(targetY));
  if (clampedX === current.x && clampedY === current.y) return clean;

  const candidate: GridWidgetItem = {
    ...current,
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
      if (it.id === movedId) return { ...it, x: target.x, y: target.y };
      if (it.id === target.id) return { ...it, x: current.x, y: current.y };
      return it;
    });
    return resolveGridCollisions(swapped, movedId);
  }

  const next = clean.map((it) => (it.id === movedId ? candidate : it));
  return resolveGridCollisions(next, movedId);
}

/**
 * Resize a widget in place and push any newly-overlapped widgets cleanly downward.
 */
export function resizeGridWidget(
  items: GridWidgetItem[],
  resizedId: OverviewWidgetId,
  newW: number,
  newH: number,
  limits?: Partial<GridConstraints>
): GridWidgetItem[] {
  const clean = dedupeGridWidgets(items);
  const next = clean.map((it) =>
    it.id === resizedId
      ? clampWidget({ ...it, w: newW, h: newH }, limits)
      : it
  );
  return resolveGridCollisions(next, resizedId);
}

/**
 * Find the first open (x, y) grid cell that fits a widget of size (w, h).
 */
export function findNextFreeSlot(
  items: GridWidgetItem[],
  w: number,
  h: number
): { x: number; y: number } {
  const clean = dedupeGridWidgets(items);
  const safeW = Math.max(1, Math.min(GRID_COLS, w));
  const safeH = Math.max(1, h);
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
  const maxRow = items.reduce((m, it) => Math.max(m, it.y + it.h), 0);
  return Math.max(2, maxRow + extraRows);
}
