import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { OverviewWidgetId } from "../../components/OverviewWidgets";
import {
  GRID_COLS,
  OVERVIEW_LAYOUT_PRESETS,
  clampWidget,
  moveGridWidget,
  normalizeGridLayout,
  packGrid,
  placeWidgetAt,
  rectsOverlap,
  reorderGridWidgets,
  resizeGridWidget,
  resolveGridCollisions,
  type GridConstraints,
  type GridWidgetItem,
} from "../overviewGrid";

const KNOWN_IDS: OverviewWidgetId[] = [
  "game_genshin",
  "game_hsr",
  "game_zzz",
  "game_endfield",
  "game_arknights",
  "game_nikke",
  "game_morimens",
  "game_wuwa",
  "game_silverpalace",
  "game_fgo",
  "stamina_tracker",
  "endgame_tracker",
  "daily_checkins",
  "redeem_codes",
  "pity_tracker",
  "quick_routines",
  "reset_countdowns",
  "today_progress",
  "bot_health",
  "captures",
  "recent_runs",
  "quick_notes",
];

const wildNumberArb = fc.oneof(
  fc.integer({ min: -50, max: 250 }),
  fc.double({ min: -1e6, max: 1e6 }),
  fc.constantFrom(
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    -0,
    0,
    1,
    GRID_COLS,
    GRID_COLS + 10
  )
);

const widgetIdPool = (count: number): OverviewWidgetId[] =>
  Array.from({ length: count }, (_, i) =>
    i < KNOWN_IDS.length ? KNOWN_IDS[i] : (`synthetic_widget_${i}` as OverviewWidgetId)
  );

const wildWidgetArb = (pool: OverviewWidgetId[]): fc.Arbitrary<GridWidgetItem> =>
  fc.record({
    id: fc.constantFrom(...pool),
    x: wildNumberArb,
    y: wildNumberArb,
    w: wildNumberArb,
    h: wildNumberArb,
  });

const wildLimitsArb: fc.Arbitrary<Partial<GridConstraints>> = fc.record(
  {
    defaultW: wildNumberArb,
    defaultH: wildNumberArb,
    minW: wildNumberArb,
    maxW: wildNumberArb,
    minH: wildNumberArb,
    maxH: wildNumberArb,
  },
  { requiredKeys: [] }
);

function assertValidWidgetBounds(item: GridWidgetItem) {
  expect(Number.isFinite(item.x)).toBe(true);
  expect(Number.isFinite(item.y)).toBe(true);
  expect(Number.isFinite(item.w)).toBe(true);
  expect(Number.isFinite(item.h)).toBe(true);
  expect(Number.isInteger(item.x)).toBe(true);
  expect(Number.isInteger(item.y)).toBe(true);
  expect(Number.isInteger(item.w)).toBe(true);
  expect(Number.isInteger(item.h)).toBe(true);
  expect(item.x).toBeGreaterThanOrEqual(0);
  expect(item.w).toBeGreaterThanOrEqual(1);
  expect(item.w).toBeLessThanOrEqual(GRID_COLS);
  expect(item.x + item.w).toBeLessThanOrEqual(GRID_COLS);
  expect(item.y).toBeGreaterThanOrEqual(0);
  expect(item.h).toBeGreaterThanOrEqual(1);
}

function assertValidLayout(items: GridWidgetItem[]) {
  const seen = new Set<string>();
  for (const item of items) {
    expect(seen.has(item.id)).toBe(false);
    seen.add(item.id);
    assertValidWidgetBounds(item);
  }
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      expect(rectsOverlap(items[i], items[j])).toBe(false);
    }
  }
}

describe("OVERVIEW_LAYOUT_PRESETS invariants", () => {
  it("every preset has unique IDs, valid bounds, zero overlaps, and is already collision-free", () => {
    expect(OVERVIEW_LAYOUT_PRESETS.length).toBeGreaterThan(0);
    for (const preset of OVERVIEW_LAYOUT_PRESETS) {
      assertValidLayout(preset.widgets);
      const resolved = resolveGridCollisions(preset.widgets);
      expect(resolved).toEqual(
        [...preset.widgets].sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x))
      );
    }
  });
});

describe("overviewGrid property-based invariants", () => {
  it("clampWidget always produces finite integer bounds even under wild coords and inverted minW > maxW limits", () => {
    const pool = widgetIdPool(12);
    fc.assert(
      fc.property(wildWidgetArb(pool), fc.option(wildLimitsArb), (item, maybeLimits) => {
        const clamped = clampWidget(item, maybeLimits ?? undefined);
        assertValidWidgetBounds(clamped);
      }),
      { numRuns: 300 }
    );

    // Explicitly stress inverted limits: minW > maxW and minH > maxH
    fc.assert(
      fc.property(
        wildWidgetArb(pool),
        fc.integer({ min: 3, max: 10 }),
        fc.integer({ min: -5, max: 2 }),
        fc.integer({ min: 4, max: 12 }),
        fc.integer({ min: -5, max: 3 }),
        (item, minW, maxW, minH, maxH) => {
          const clamped = clampWidget(item, { minW, maxW, minH, maxH });
          assertValidWidgetBounds(clamped);
        }
      ),
      { numRuns: 200 }
    );
  });

  it("resolveGridCollisions guarantees unique IDs, valid bounds, zero overlaps, and idempotence", () => {
    const pool = widgetIdPool(16);
    fc.assert(
      fc.property(
        fc.array(wildWidgetArb(pool), { minLength: 0, maxLength: 30 }),
        fc.option(fc.constantFrom(...pool)),
        (items, pinned) => {
          const resolved = resolveGridCollisions(items, pinned ?? undefined);
          assertValidLayout(resolved);

          // Idempotence
          const resolvedTwice = resolveGridCollisions(resolved);
          expect(resolvedTwice).toEqual(resolved);
        }
      ),
      { numRuns: 200 }
    );
  });

  it("resolveGridCollisions and packGrid produce zero overlaps on large 80-120 widget layouts (regression for guard < 100 / y < 200)", () => {
    const largePool = widgetIdPool(120);
    const largeLayoutArb = fc
      .integer({ min: 80, max: 120 })
      .chain((count) =>
        fc.tuple(
          ...largePool.slice(0, count).map((id) =>
            fc.record({
              id: fc.constant(id),
              x: fc.integer({ min: -2, max: GRID_COLS + 2 }),
              y: fc.integer({ min: -5, max: 10 }),
              w: fc.integer({ min: 1, max: GRID_COLS }),
              h: fc.integer({ min: 1, max: 4 }),
            })
          )
        )
      );

    fc.assert(
      fc.property(largeLayoutArb, (items) => {
        const resolved = resolveGridCollisions(items);
        expect(resolved.length).toBe(items.length);
        assertValidLayout(resolved);
        expect(resolveGridCollisions(resolved)).toEqual(resolved);

        const packed = packGrid(items);
        expect(packed.length).toBe(items.length);
        assertValidLayout(packed);
        expect(packGrid(packed)).toEqual(packed);
      }),
      { numRuns: 25 }
    );
  });

  it("packGrid guarantees unique IDs, valid bounds, zero overlaps, idempotence, and vertical tightness", () => {
    const pool = widgetIdPool(20);
    fc.assert(
      fc.property(fc.array(wildWidgetArb(pool), { minLength: 0, maxLength: 35 }), (items) => {
        const packed = packGrid(items);
        assertValidLayout(packed);
        expect(packGrid(packed)).toEqual(packed);

        // Tight vertical packing: no widget at y > 0 can move up 1 row without overlapping another widget
        for (const w of packed) {
          if (w.y > 0) {
            const raised = { ...w, y: w.y - 1 };
            const blocked = packed.some((other) => other.id !== w.id && rectsOverlap(raised, other));
            expect(blocked).toBe(true);
          }
        }
      }),
      { numRuns: 150 }
    );
  });

  it("placeWidgetAt inserts/moves widget at clamped coordinates with zero overlaps", () => {
    const pool = widgetIdPool(18);
    fc.assert(
      fc.property(
        fc.array(wildWidgetArb(pool), { minLength: 0, maxLength: 25 }),
        wildWidgetArb(pool),
        fc.option(wildLimitsArb),
        (items, widget, maybeLimits) => {
          const limits = maybeLimits ?? undefined;
          const result = placeWidgetAt(items, widget, limits);
          assertValidLayout(result);

          const expected = clampWidget(widget, limits);
          const placed = result.find((it) => it.id === expected.id);
          expect(placed).toBeDefined();
          expect(placed!.x).toBe(expected.x);
          expect(placed!.y).toBe(expected.y);
          expect(placed!.w).toBe(expected.w);
          expect(placed!.h).toBe(expected.h);
        }
      ),
      { numRuns: 150 }
    );
  });

  it("moveGridWidget maintains valid bounds, unique IDs, same widget set, and zero overlaps", () => {
    const pool = widgetIdPool(16);
    fc.assert(
      fc.property(
        fc.array(wildWidgetArb(pool), { minLength: 1, maxLength: 20 }),
        wildNumberArb,
        wildNumberArb,
        fc.nat(),
        (rawItems, targetX, targetY, idxSeed) => {
          const base = resolveGridCollisions(rawItems);
          const movedId = base[idxSeed % base.length].id;
          const moved = moveGridWidget(base, movedId, targetX, targetY);
          assertValidLayout(moved);
          expect(moved.map((w) => w.id).sort()).toEqual(base.map((w) => w.id).sort());
        }
      ),
      { numRuns: 150 }
    );
  });

  it("resizeGridWidget maintains valid bounds, unique IDs, and zero overlaps", () => {
    const pool = widgetIdPool(16);
    fc.assert(
      fc.property(
        fc.array(wildWidgetArb(pool), { minLength: 1, maxLength: 20 }),
        wildNumberArb,
        wildNumberArb,
        fc.option(wildLimitsArb),
        fc.nat(),
        (rawItems, newW, newH, maybeLimits, idxSeed) => {
          const base = resolveGridCollisions(rawItems);
          const resizedId = base[idxSeed % base.length].id;
          const resized = resizeGridWidget(base, resizedId, newW, newH, maybeLimits ?? undefined);
          assertValidLayout(resized);
          expect(resized.map((w) => w.id).sort()).toEqual(base.map((w) => w.id).sort());
        }
      ),
      { numRuns: 150 }
    );
  });

  it("reorderGridWidgets maintains valid bounds, unique IDs, same widget set, and zero overlaps", () => {
    const pool = widgetIdPool(16);
    fc.assert(
      fc.property(
        fc.array(wildWidgetArb(pool), { minLength: 1, maxLength: 20 }),
        fc.nat(),
        fc.nat(),
        fc.option(wildLimitsArb),
        (rawItems, activeSeed, overSeed, maybeLimits) => {
          const limits = maybeLimits ?? undefined;
          const base = normalizeGridLayout(rawItems, limits);
          const activeId = base[activeSeed % base.length].id;
          const overId = base[overSeed % base.length].id;
          const reordered = reorderGridWidgets(base, activeId, overId, limits);
          assertValidLayout(reordered);
          expect(reordered.map((w) => w.id).sort()).toEqual(base.map((w) => w.id).sort());
        }
      ),
      { numRuns: 150 }
    );
  });

  it("normalizeGridLayout repairs duplicates/NaN/Infinity/inverted limits and is idempotent", () => {
    const pool = widgetIdPool(20);
    fc.assert(
      fc.property(
        fc.array(wildWidgetArb(pool), { minLength: 0, maxLength: 35 }),
        fc.option(wildLimitsArb),
        (rawItems, maybeLimits) => {
          const limits = maybeLimits ?? undefined;
          const normalized = normalizeGridLayout(rawItems, limits);
          assertValidLayout(normalized);

          const normalizedTwice = normalizeGridLayout(normalized, limits);
          expect(normalizedTwice).toEqual(normalized);
        }
      ),
      { numRuns: 150 }
    );
  });
});
