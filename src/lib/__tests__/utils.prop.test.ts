import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  countAvailableUpdates,
  formatCaptureDateHeading,
  formatCaptureDateTime,
  formatCaptureTime,
  formatClockTime,
  formatDuration,
  formatLastPlayed,
  formatPlaytime,
  formatRelativeTimestamp,
  formatSessionClock,
  formatUpdatesTooltip,
  getCaptureDateKey,
  parseCaptureTimestamp,
} from "../utils";

const pad2 = (n: number) => n.toString().padStart(2, "0");

const validCalendarDateArb = fc
  .record({
    year: fc.integer({ min: 2020, max: 2035 }),
    month: fc.integer({ min: 1, max: 12 }),
    day: fc.integer({ min: 1, max: 28 }),
    hour: fc.integer({ min: 0, max: 23 }),
    minute: fc.integer({ min: 0, max: 59 }),
    second: fc.integer({ min: 0, max: 59 }),
  })
  .filter(({ year, month, day, hour, minute, second }) => {
    // Skip non-existent local wall-clock times (e.g. DST spring-forward gap).
    const probe = new Date(year, month - 1, day, hour, minute, second);
    return (
      probe.getFullYear() === year &&
      probe.getMonth() === month - 1 &&
      probe.getDate() === day &&
      probe.getHours() === hour
    );
  });

describe("parseCaptureTimestamp properties", () => {
  it("returns null for empty, whitespace, null, and undefined inputs", () => {
    expect(parseCaptureTimestamp(null)).toBeNull();
    expect(parseCaptureTimestamp(undefined)).toBeNull();
    expect(parseCaptureTimestamp("")).toBeNull();
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(" ", "\t", "\n", "\r"), { minLength: 0, maxLength: 12 }),
        (chars) => {
          expect(parseCaptureTimestamp(chars.join(""))).toBeNull();
        }
      )
    );
  });

  it("never defaults to year 2001 for any arbitrary string without a 4-digit year (bug e4e58ff)", () => {
    fc.assert(
      fc.property(
        fc.string().filter((s) => !/\d{4}/.test(s)),
        (s) => {
          expect(/\b\d{4}\b/.test(s)).toBe(false);
          expect(parseCaptureTimestamp(s)).toBeNull();
        }
      ),
      { numRuns: 400 }
    );
  });

  it("returns null for year-less human date/time strings that V8 Date would default to 2001", () => {
    const months = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
      "January",
      "December",
    ] as const;

    const yearlessDateArb = fc.oneof(
      fc
        .tuple(
          fc.constantFrom(...months),
          fc.integer({ min: 1, max: 28 }),
          fc.integer({ min: 1, max: 12 }),
          fc.integer({ min: 0, max: 59 }),
          fc.constantFrom("am", "pm"),
          fc.constantFrom(" · ", " ", ", ", " at ")
        )
        .map(([mon, day, h, m, mer, sep]) => `${mon} ${day}${sep}${h}:${pad2(m)} ${mer}`),
      fc
        .tuple(
          fc.constantFrom(...months),
          fc.integer({ min: 1, max: 28 }),
          fc.integer({ min: 0, max: 23 }),
          fc.integer({ min: 0, max: 59 })
        )
        .map(([mon, day, h, m]) => `${mon} ${day} ${pad2(h)}:${pad2(m)}`),
      fc
        .tuple(fc.constantFrom(...months), fc.integer({ min: 1, max: 28 }))
        .map(([mon, day]) => `${mon} ${day}`),
      fc
        .tuple(
          fc.integer({ min: 1, max: 12 }),
          fc.integer({ min: 1, max: 28 }),
          fc.integer({ min: 0, max: 23 }),
          fc.integer({ min: 0, max: 59 })
        )
        .map(([mo, d, h, m]) => `${pad2(mo)}/${pad2(d)} ${pad2(h)}:${pad2(m)}`)
    );

    fc.assert(
      fc.property(yearlessDateArb, (label) => {
        expect(/\b\d{4}\b/.test(label)).toBe(false);
        expect(parseCaptureTimestamp(label)).toBeNull();
      }),
      { numRuns: 300 }
    );
  });

  it("parses YYYY-MM-DD_HH-MM-SS.png and space/colon variants across 2020..2035", () => {
    fc.assert(
      fc.property(
        validCalendarDateArb,
        fc.constantFrom("", "Genshin_", "HSR_capture_", "ZZZ-"),
        fc.constantFrom(".png", ".jpg", ".webp", ""),
        fc.constantFrom("_", " ", "T"),
        fc.constantFrom("-", ":"),
        ({ year, month, day, hour, minute, second }, prefix, ext, dtSep, timeSep) => {
          const filename = `${prefix}${year}-${pad2(month)}-${pad2(day)}${dtSep}${pad2(hour)}${timeSep}${pad2(minute)}${timeSep}${pad2(second)}${ext}`;
          const dt = parseCaptureTimestamp(filename);
          expect(dt).not.toBeNull();
          expect(Number.isNaN(dt!.getTime())).toBe(false);
          expect(dt!.getFullYear()).toBe(year);
          expect(dt!.getMonth()).toBe(month - 1);
          expect(dt!.getDate()).toBe(day);
          expect(dt!.getHours()).toBe(hour);
          expect(dt!.getMinutes()).toBe(minute);
          expect(dt!.getSeconds()).toBe(second);
        }
      ),
      { numRuns: 300 }
    );
  });

  it("parses compact YYYYMMDD_HHMMSS and YYYYMMDD-HHMM filenames across 2020..2035", () => {
    fc.assert(
      fc.property(
        validCalendarDateArb,
        fc.constantFrom("", "Screenshot_", "capture-"),
        fc.constantFrom("_", "-"),
        fc.boolean(),
        fc.constantFrom(".png", ".jpg", ""),
        ({ year, month, day, hour, minute, second }, prefix, sep, includeSec, ext) => {
          const timePart = includeSec
            ? `${pad2(hour)}${pad2(minute)}${pad2(second)}`
            : `${pad2(hour)}${pad2(minute)}`;
          const filename = `${prefix}${year}${pad2(month)}${pad2(day)}${sep}${timePart}${ext}`;
          const dt = parseCaptureTimestamp(filename);
          expect(dt).not.toBeNull();
          expect(dt!.getFullYear()).toBe(year);
          expect(dt!.getMonth()).toBe(month - 1);
          expect(dt!.getDate()).toBe(day);
          expect(dt!.getHours()).toBe(hour);
          expect(dt!.getMinutes()).toBe(minute);
          expect(dt!.getSeconds()).toBe(includeSec ? second : 0);
        }
      ),
      { numRuns: 300 }
    );
  });

  it("parses ISO timestamps and explicit 4-digit-year date strings across 2020..2035", () => {
    fc.assert(
      fc.property(
        validCalendarDateArb,
        fc.constantFrom("Z", ".000Z", ""),
        ({ year, month, day, hour, minute, second }, suffix) => {
          const iso = `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:${pad2(second)}${suffix}`;
          const dt = parseCaptureTimestamp(iso);
          expect(dt).not.toBeNull();
          expect(Number.isNaN(dt!.getTime())).toBe(false);
          expect(dt!.getFullYear()).toBe(year);
        }
      ),
      { numRuns: 200 }
    );

    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
    fc.assert(
      fc.property(
        fc.integer({ min: 2020, max: 2035 }),
        fc.constantFrom(...months),
        fc.integer({ min: 1, max: 28 }),
        (year, mon, day) => {
          const str = `${mon} ${day}, ${year} 12:30:00`;
          const dt = parseCaptureTimestamp(str);
          expect(dt).not.toBeNull();
          expect(dt!.getFullYear()).toBe(year);
        }
      ),
      { numRuns: 150 }
    );
  });
});

describe("other pure helpers in src/lib/utils.ts", () => {
  it("formatDuration handles nullish/NaN and formats non-negative durations cleanly", () => {
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(undefined)).toBe("—");
    expect(formatDuration(Number.NaN)).toBe("—");

    fc.assert(
      fc.property(fc.double({ min: 0, max: 86_400, noNaN: true }), (sec) => {
        const out = formatDuration(sec);
        const rounded = Math.round(sec);
        if (rounded < 60) {
          expect(out).toBe(`${rounded}s`);
        } else {
          expect(out).toMatch(/^\d+m [0-5]\ds$/);
        }
      })
    );
  });

  it("formatPlaytime handles non-positive/NaN and respects bucket formatting", () => {
    expect(formatPlaytime(null)).toBe("0m");
    expect(formatPlaytime(undefined)).toBe("0m");
    expect(formatPlaytime(Number.NaN)).toBe("0m");

    fc.assert(
      fc.property(fc.double({ min: -10_000, max: 0, noNaN: true }), (sec) => {
        expect(formatPlaytime(sec)).toBe("0m");
      })
    );

    fc.assert(
      fc.property(fc.integer({ min: 1, max: 59 }), (sec) => {
        expect(formatPlaytime(sec)).toBe("< 1m");
      })
    );

    fc.assert(
      fc.property(fc.integer({ min: 60, max: 3599 }), (sec) => {
        expect(formatPlaytime(sec)).toBe(`${Math.floor(sec / 60)}m`);
      })
    );

    fc.assert(
      fc.property(fc.integer({ min: 3600, max: 35_999 }), (sec) => {
        const out = formatPlaytime(sec);
        expect(out).toMatch(/^[1-9]h( [1-5]?\dm)?$/);
      })
    );

    fc.assert(
      fc.property(fc.integer({ min: 36_000, max: 5_000_000 }), (sec) => {
        expect(formatPlaytime(sec)).toMatch(/^\d+\.\d hrs$/);
      })
    );
  });

  it("formatSessionClock clamps negatives to 0:00 and zero-pads clock parts", () => {
    fc.assert(
      fc.property(fc.double({ min: -10_000, max: 0, noNaN: true }), (sec) => {
        expect(formatSessionClock(sec)).toBe("0:00");
      })
    );

    fc.assert(
      fc.property(fc.integer({ min: 0, max: 3599 }), (sec) => {
        expect(formatSessionClock(sec)).toMatch(/^\d{1,2}:[0-5]\d$/);
      })
    );

    fc.assert(
      fc.property(fc.integer({ min: 3600, max: 360_000 }), (sec) => {
        expect(formatSessionClock(sec)).toMatch(/^\d+:[0-5]\d:[0-5]\d$/);
      })
    );
  });

  it("formatCaptureTime, getCaptureDateKey, formatCaptureDateHeading, and formatCaptureDateTime maintain format invariants", () => {
    const currentYear = new Date().getFullYear();

    fc.assert(
      fc.property(validCalendarDateArb, ({ year, month, day, hour, minute, second }) => {
        const dt = new Date(year, month - 1, day, hour, minute, second);
        const timeStr = formatCaptureTime(dt);
        expect(timeStr).toMatch(/^(1[0-2]|[1-9]):[0-5]\d (am|pm)$/);

        const key = getCaptureDateKey(dt);
        expect(key).toBe(`${year}-${pad2(month)}-${pad2(day)}`);

        const heading = formatCaptureDateHeading(dt);
        expect(heading.length).toBeGreaterThan(0);
        if (year !== currentYear) {
          expect(heading).toContain(String(year));
        }

        const combined = formatCaptureDateTime(dt);
        expect(combined).toBe(`${heading}, ${timeStr}`);
      })
    );
  });

  it("formatLastPlayed, formatRelativeTimestamp, and formatClockTime handle nullish and invalid inputs safely", () => {
    expect(formatLastPlayed(null)).toBe("Never");
    expect(formatLastPlayed(undefined)).toBe("Never");
    expect(formatLastPlayed(0)).toBe("Never");
    expect(formatLastPlayed(-100)).toBe("Never");
    expect(formatRelativeTimestamp(null)).toBe("Never");
    expect(formatRelativeTimestamp(undefined)).toBe("Never");
    expect(formatRelativeTimestamp("not-a-date")).toBe("not-a-date");
    expect(formatClockTime(null)).toBe("—");
    expect(formatClockTime("not-a-date")).toBe("not-a-date");
  });

  it("countAvailableUpdates and formatUpdatesTooltip include Halcyon app updates alongside bot updates", () => {
    expect(countAvailableUpdates({ botUpdates: null, halcyonUpdate: null })).toBe(0);
    expect(formatUpdatesTooltip({ botUpdates: null, halcyonUpdate: null })).toBe("Updates");

    // Halcyon update alone triggers badge count = 1 and descriptive tooltip
    expect(
      countAvailableUpdates({
        botUpdates: [{ update_available: false }, { update_available: false }],
        halcyonUpdate: { update_available: true, latest_version: "0.7.1" },
      })
    ).toBe(1);
    expect(
      formatUpdatesTooltip({
        botUpdates: [{ update_available: false }],
        halcyonUpdate: { update_available: true, latest_version: "0.7.1" },
      })
    ).toBe("Updates (Halcyon v0.7.1 available)");

    // Halcyon update without bot list loaded yet still triggers badge count = 1
    expect(
      countAvailableUpdates({
        botUpdates: null,
        halcyonUpdate: { update_available: true, latest_version: "v0.7.1" },
      })
    ).toBe(1);
    expect(
      formatUpdatesTooltip({
        botUpdates: null,
        halcyonUpdate: { update_available: true, latest_version: "v0.7.1" },
      })
    ).toBe("Updates (Halcyon v0.7.1 available)");

    // Combined Halcyon + bot updates add cleanly
    expect(
      countAvailableUpdates({
        botUpdates: [{ update_available: true }, { update_available: false }, { update_available: true }],
        halcyonUpdate: { update_available: true, latest_version: "0.7.1" },
      })
    ).toBe(3);
    expect(
      formatUpdatesTooltip({
        botUpdates: [{ update_available: true }, { update_available: true }],
        halcyonUpdate: { update_available: true, latest_version: "0.7.1" },
      })
    ).toBe("Updates (Halcyon v0.7.1, 2 bots available)");

    // Clears cleanly when Halcyon is already up to date
    expect(
      countAvailableUpdates({
        botUpdates: [{ update_available: false }],
        halcyonUpdate: { update_available: false, latest_version: "0.7.0" },
      })
    ).toBe(0);

    fc.assert(
      fc.property(
        fc.array(fc.boolean(), { maxLength: 10 }),
        fc.boolean(),
        (botFlags, appAvailable) => {
          const expected = botFlags.filter(Boolean).length + (appAvailable ? 1 : 0);
          const count = countAvailableUpdates({
            botUpdates: botFlags.map((update_available) => ({ update_available })),
            halcyonUpdate: { update_available: appAvailable, latest_version: "0.7.1" },
          });
          expect(count).toBe(expected);
        }
      )
    );
  });
});
