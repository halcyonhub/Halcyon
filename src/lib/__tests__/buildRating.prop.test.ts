import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { HoyoCharacter, HoyoGearPiece, HoyoStatPair } from "../tauri";
import {
  classifyCritStat,
  computeCharacterCv,
  computePieceCv,
  cvTierColor,
  cvTierLabel,
  parseStatPercent,
  type CvTier,
  type HoyoGameKey,
} from "../buildRating";

const TIER_RANK: Record<CvTier, number> = {
  none: 0,
  low: 1,
  solid: 2,
  great: 3,
  exceptional: 4,
};

const GAMES: HoyoGameKey[] = ["GenshinImpact", "StarRail", "ZenlessZoneZero"];
const gameArb: fc.Arbitrary<HoyoGameKey> = fc.constantFrom(...GAMES);

const CR_CANONICAL = ["critrate", "criticalrate", "crit", "cr"] as const;
const CD_CANONICAL = ["critdmg", "critdamage", "criticaldmg", "criticaldamage", "cd"] as const;
const NON_CRIT_NAMES = [
  "ATK",
  "ATK%",
  "HP",
  "HP%",
  "DEF",
  "DEF%",
  "Energy Recharge",
  "Elemental Mastery",
  "SPD",
  "Break Effect",
  "Effect Hit Rate",
  "Anomaly Proficiency",
  "PEN Ratio",
] as const;

const NOISE_CHARS = [" ", "\t", "%", "(", ")", ".", "_", "-"] as const;

function noisyAliasArb(baseAliases: readonly string[]): fc.Arbitrary<string> {
  return fc
    .tuple(
      fc.constantFrom(...baseAliases),
      fc.array(fc.boolean(), { minLength: 16, maxLength: 16 }),
      fc.array(fc.constantFrom("", ...NOISE_CHARS), { minLength: 17, maxLength: 17 })
    )
    .map(([alias, upperFlags, sepChars]) => {
      let out = sepChars[0];
      for (let i = 0; i < alias.length; i++) {
        const ch = upperFlags[i % upperFlags.length]
          ? alias[i].toUpperCase()
          : alias[i].toLowerCase();
        out += ch + sepChars[(i + 1) % sepChars.length];
      }
      return out;
    });
}

const statValueArb: fc.Arbitrary<string> = fc.oneof(
  fc
    .tuple(
      fc.integer({ min: 0, max: 600 }),
      fc.constantFrom(".", ","),
      fc.constantFrom("", "%", " %"),
      fc.constantFrom("", "+", " ")
    )
    .map(([tenths, dec, suffix, prefix]) => {
      const whole = Math.floor(tenths / 10);
      const frac = tenths % 10;
      return `${prefix}${whole}${dec}${frac}${suffix}`;
    }),
  fc.constantFrom("0", "0%", "-5.4%", "N/A", "", "NaN", "Infinity")
);

const statPairArb: fc.Arbitrary<HoyoStatPair> = fc.record({
  name: fc.oneof(
    noisyAliasArb(CR_CANONICAL),
    noisyAliasArb(CD_CANONICAL),
    fc.constantFrom(...NON_CRIT_NAMES)
  ),
  value: statValueArb,
  rolls: fc.option(fc.integer({ min: 0, max: 6 }), { nil: null }),
});

const gearPieceArb = (slotArb: fc.Arbitrary<number>): fc.Arbitrary<HoyoGearPiece> =>
  fc.record({
    slot: slotArb,
    slot_name: fc.constant("Slot"),
    category: fc.constantFrom("artifact", "relic", "ornament", "disc"),
    name: fc.constant("Piece"),
    set_name: fc.constant("Set"),
    rarity: fc.constant(5),
    level: fc.integer({ min: 0, max: 20 }),
    icon_url: fc.constant(""),
    main_stat: fc.option(statPairArb, { nil: null }),
    sub_stats: fc.array(statPairArb, { minLength: 0, maxLength: 6 }),
  });

function makeCharacter(gear: HoyoGearPiece[]): HoyoCharacter {
  return {
    id: 1001,
    name: "Test",
    short_name: "Test",
    rarity: 5,
    rarity_label: "5★",
    level: 90,
    element: "Pyro",
    sub_element: null,
    role: "DPS",
    faction: null,
    rank: 0,
    friendship: 10,
    is_featured: false,
    is_support: false,
    icon_url: "",
    portrait_url: "",
    detail_loaded: true,
    weapon: null,
    gear,
    set_bonuses: [],
    stats: [],
    skills: [],
    ranks: [],
  };
}

describe("buildRating property-based invariants", () => {
  it("parseStatPercent always returns a finite non-negative number for any arbitrary string", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.string(),
          statValueArb,
          fc.constantFrom(
            "NaN",
            "Infinity",
            "-Infinity",
            "-12.3%",
            "+31,1%",
            "1e309",
            "-0",
            "  +7.8 % "
          )
        ),
        (raw) => {
          const parsed = parseStatPercent(raw);
          expect(Number.isFinite(parsed)).toBe(true);
          expect(parsed).toBeGreaterThanOrEqual(0);
        }
      ),
      { numRuns: 400 }
    );
  });

  it("parseStatPercent parses formatted positive decimals with comma or dot separators accurately", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 9999 }),
        fc.constantFrom(".", ","),
        fc.constantFrom("", "+", "  +"),
        fc.constantFrom("", "%", " % "),
        (tenths, sep, prefix, suffix) => {
          const expected = tenths / 10;
          const whole = Math.floor(tenths / 10);
          const frac = tenths % 10;
          const raw = `${prefix}${whole}${sep}${frac}${suffix}`;
          expect(parseStatPercent(raw)).toBeCloseTo(expected, 6);
        }
      ),
      { numRuns: 200 }
    );
  });

  it("classifyCritStat is case-, whitespace-, and punctuation-insensitive for canonical aliases", () => {
    fc.assert(
      fc.property(noisyAliasArb(CR_CANONICAL), (name) => {
        expect(classifyCritStat(name)).toBe("cr");
      }),
      { numRuns: 250 }
    );

    fc.assert(
      fc.property(noisyAliasArb(CD_CANONICAL), (name) => {
        expect(classifyCritStat(name)).toBe("cd");
      }),
      { numRuns: 250 }
    );

    fc.assert(
      fc.property(fc.constantFrom(...NON_CRIT_NAMES), (name) => {
        expect(classifyCritStat(name)).toBeNull();
      })
    );
  });

  it("computePieceCv yields non-negative finite CVs and is monotonic when adding positive CR/CD substats", () => {
    const pieceArb = gearPieceArb(fc.integer({ min: 1, max: 6 }));
    const positiveCritSubArb: fc.Arbitrary<HoyoStatPair> = fc.record({
      name: fc.oneof(noisyAliasArb(CR_CANONICAL), noisyAliasArb(CD_CANONICAL)),
      value: fc.integer({ min: 1, max: 400 }).map((t) => `${(t / 10).toFixed(1)}%`),
      rolls: fc.constant(1),
    });

    fc.assert(
      fc.property(pieceArb, gameArb, positiveCritSubArb, (piece, game, extraCrit) => {
        const base = computePieceCv(piece, game);
        expect(Number.isFinite(base.substatCv)).toBe(true);
        expect(Number.isFinite(base.mainStatCv)).toBe(true);
        expect(base.substatCv).toBeGreaterThanOrEqual(0);
        expect(base.mainStatCv).toBeGreaterThanOrEqual(0);
        if (base.substatCv === 0) {
          expect(base.tier).toBe("none");
        } else {
          expect(base.tier).not.toBe("none");
        }

        // Monotonicity: adding a positive CR or CD substat never decreases substatCv or degrades tier
        const upgradedPiece: HoyoGearPiece = {
          ...piece,
          sub_stats: [...piece.sub_stats, extraCrit],
        };
        const upgraded = computePieceCv(upgradedPiece, game);
        expect(upgraded.substatCv).toBeGreaterThanOrEqual(base.substatCv);
        expect(TIER_RANK[upgraded.tier]).toBeGreaterThanOrEqual(TIER_RANK[base.tier]);
        expect(upgraded.mainStatCv).toBe(base.mainStatCv);
      }),
      { numRuns: 250 }
    );
  });

  it("computeCharacterCv aggregates rounded sums accurately and is monotonic under positive crit substat additions", () => {
    const gearListArb = fc.uniqueArray(fc.integer({ min: 1, max: 6 }), {
      minLength: 1,
      maxLength: 6,
    }).chain((slots) => fc.tuple(...slots.map((s) => gearPieceArb(fc.constant(s)))));

    const positiveCritSubArb: fc.Arbitrary<HoyoStatPair> = fc.record({
      name: fc.oneof(fc.constant("CRIT Rate"), fc.constant("CRIT DMG")),
      value: fc.integer({ min: 1, max: 300 }).map((t) => `${(t / 10).toFixed(1)}%`),
    });

    fc.assert(
      fc.property(gearListArb, gameArb, positiveCritSubArb, fc.nat(), (gear, game, extraCrit, idxSeed) => {
        const char = makeCharacter(gear);
        const summary = computeCharacterCv(char, game);

        const expectedSub =
          Math.round(
            gear.reduce((acc, p) => acc + computePieceCv(p, game).substatCv, 0) * 10
          ) / 10;
        const expectedMain =
          Math.round(
            gear.reduce((acc, p) => acc + computePieceCv(p, game).mainStatCv, 0) * 10
          ) / 10;

        expect(summary.totalSubstatCv).toBeGreaterThanOrEqual(0);
        expect(summary.totalMainStatCv).toBeGreaterThanOrEqual(0);
        expect(summary.totalSubstatCv).toBe(expectedSub);
        expect(summary.totalMainStatCv).toBe(expectedMain);
        expect(Object.keys(summary.bySlot).length).toBe(gear.length);

        const targetIdx = idxSeed % gear.length;
        const upgradedGear = gear.map((p, i) =>
          i === targetIdx ? { ...p, sub_stats: [...p.sub_stats, extraCrit] } : p
        );
        const upgraded = computeCharacterCv(makeCharacter(upgradedGear), game);
        expect(upgraded.totalSubstatCv).toBeGreaterThanOrEqual(summary.totalSubstatCv);
        expect(TIER_RANK[upgraded.tier]).toBeGreaterThanOrEqual(TIER_RANK[summary.tier]);
      }),
      { numRuns: 200 }
    );
  });

  it("computeCharacterCv handles null/undefined/empty gear and tier presentation helpers cover all tiers", () => {
    for (const game of GAMES) {
      expect(computeCharacterCv(null, game)).toEqual({
        totalSubstatCv: 0,
        totalMainStatCv: 0,
        tier: "none",
        bySlot: {},
      });
      expect(computeCharacterCv(undefined, game)).toEqual({
        totalSubstatCv: 0,
        totalMainStatCv: 0,
        tier: "none",
        bySlot: {},
      });
      expect(computeCharacterCv(makeCharacter([]), game)).toEqual({
        totalSubstatCv: 0,
        totalMainStatCv: 0,
        tier: "none",
        bySlot: {},
      });
    }

    const tiers: CvTier[] = ["exceptional", "great", "solid", "low", "none"];
    for (const tier of tiers) {
      expect(cvTierColor(tier)).toMatch(/^var\(--/);
      const label = cvTierLabel(tier);
      if (tier === "none") {
        expect(label).toBe("");
      } else {
        expect(label.length).toBeGreaterThan(0);
      }
    }
  });
});
