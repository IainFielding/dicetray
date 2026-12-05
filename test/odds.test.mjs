import { describe, expect, it } from "vitest";
import {
  convolve, dieDistribution, explodingDistribution, explodingSum, extreme, keepDistribution, negate, poolDistribution, sumOf,
  summarise, uniformSum
} from "../scripts/odds.mjs";
import { GENERIC_MODES } from "../scripts/systems.mjs";

const pool = (overrides = {}) => ({ pool: [], mode: "normal", modifier: 0, keep: {}, ...overrides });
const odds = (state, target = null, modes = GENERIC_MODES) => summarise(poolDistribution(pool(state), { modes }), target);
const total = d => d.p.reduce((a, b) => a + b, 0);

/**
 * The kept total of n dice by trying every way they can fall: { total → chance }. Exploding dice
 * are followed until the chance of a branch is below 1e-12, each explosion a result of its own.
 */
function keptByEnumeration(faces, n, k, highest, explode) {
  const totals = new Map();
  const place = (i, results, chance) => {
    if ( chance < 1e-12 ) return;
    if ( i === n ) {
      const sorted = results.toSorted((a, b) => (highest ? b - a : a - b));
      const kept = sorted.slice(0, k).reduce((a, b) => a + b, 0);
      totals.set(kept, (totals.get(kept) ?? 0) + chance);
      return;
    }
    const roll = (chain, p) => {
      if ( p < 1e-12 ) return;
      for ( let r = 1; r <= faces; r++ ) {
        if ( explode && (r === faces) ) roll([...chain, r], p / faces);
        else place(i + 1, [...results, ...chain, r], p / faces);
      }
    };
    roll([], chance);
  };
  place(0, [], 1);
  return totals;
}

describe("distributions", () => {
  it("sums dice exactly", () => {
    const twoD6 = sumOf(dieDistribution(6), 2);
    expect(twoD6.min).toBe(2);
    expect(twoD6.p[7 - 2]).toBeCloseTo(6 / 36, 12);
    expect(total(sumOf(dieDistribution(10), 7))).toBeCloseTo(1, 12);
  });

  it("takes the larger or smaller of two rolls", () => {
    const d20 = dieDistribution(20);
    const adv = extreme(d20, d20, true);
    expect(adv.p[20 - 1]).toBeCloseTo(39 / 400, 12);
    expect(extreme(d20, d20, false).p[0]).toBeCloseTo(39 / 400, 12);
  });

  it("keeps the highest or lowest dice exactly", () => {
    expect(summarise(keepDistribution(6, 4, 3, true)).mean).toBeCloseTo(15869 / 1296, 9);
    const d20 = dieDistribution(20);
    const kh = keepDistribution(20, 2, 1, true);
    const adv = extreme(d20, d20, true);
    expect(kh.min).toBe(adv.min);
    expect(Array.from(kh.p)).toEqual(Array.from(adv.p, v => expect.closeTo(v, 12)));
    expect(total(keepDistribution(8, 5, 2, false))).toBeCloseTo(1, 12);
  });

  it("follows exploding dice until the rest is negligible", () => {
    const d6x = explodingDistribution(6);
    expect(total(d6x)).toBeCloseTo(1, 9);
    expect(summarise(d6x).mean).toBeCloseTo(4.2, 4);
    expect(d6x.p[6 - 1]).toBe(0);
    expect(d6x.unbounded).toBe(true);
  });

  it("negates and convolves", () => {
    const d = convolve(dieDistribution(20), negate(dieDistribution(6)));
    expect(d.min).toBe(-5);
    expect(summarise(d).mean).toBeCloseTo(7, 12);
  });
});

describe("pool odds", () => {
  it("covers a plain d20 against a DC", () => {
    expect(odds({ pool: ["d20"], modifier: 0 }, 15)).toMatchObject({ min: 1, max: 20, mean: 10.5, approximate: false });
    expect(odds({ pool: ["d20"] }, 15).chance).toBeCloseTo(0.3, 12);
    expect(odds({ pool: ["d20"], modifier: 5 }, 15).chance).toBeCloseTo(0.55, 12);
  });

  it("covers advantage, disadvantage and keep modifiers", () => {
    expect(odds({ pool: ["d20"], mode: "advantage" }, 11).chance).toBeCloseTo(0.75, 12);
    expect(odds({ pool: ["d20"], mode: "advantage" }).mean).toBeCloseTo(13.825, 9);
    expect(odds({ pool: ["d20"], mode: "disadvantage" }).mean).toBeCloseTo(7.175, 9);
    expect(odds({ pool: ["d6", "d6", "d6", "d6"], keep: { d6: { type: "kh", count: 3 } } }).mean).toBeCloseTo(12.2446, 3);
  });

  it("covers Fate dice", () => {
    expect(odds({ pool: ["dF", "dF", "dF", "dF"] })).toMatchObject({ min: -4, max: 4 });
    expect(odds({ pool: ["dF", "dF", "dF", "dF"] }).mean).toBeCloseTo(0, 12);
  });

  it("covers extra-die and wild-die modes", () => {
    const modes = {
      plus: { style: "extraDie", die: "1d6", op: "+" },
      minus: { style: "extraDie", die: "1d6", op: "-" },
      wild: { style: "wildDie", die: "1dw" }
    };
    expect(odds({ pool: ["d20"], mode: "plus" }, null, modes).mean).toBeCloseTo(14, 12);
    expect(odds({ pool: ["d20"], mode: "minus" }, null, modes).mean).toBeCloseTo(7, 12);
    const wild = odds({ pool: ["d4x"], mode: "wild" }, 4, modes);
    expect(wild.unbounded).toBe(true);
    // Fail to reach 4 only if both the d4 and the wild d6 come up short: (3/4)·(3/6).
    expect(wild.chance).toBeCloseTo(1 - (0.75 * 0.5), 6);
  });

  it("simulates what is too costly to work out, the same way every time", () => {
    const state = { pool: Array(99).fill("d100"), keep: { d100: { type: "kh", count: 60 } } };
    const first = odds(state, 4000);
    expect(first.approximate).toBe(true);
    expect(odds(state, 4000)).toEqual(first);
    expect(first.mean).toBeGreaterThan(3500);
  });

  it("works kept exploding dice out exactly, matching every way they can fall", () => {
    // 6d6xkh3 used to be simulated (≈14.7).
    const kept = odds({ pool: Array(6).fill("d6x"), keep: { d6x: { type: "kh", count: 3 } } }, 15);
    expect(kept.approximate).toBe(false);
    expect(kept.mean).toBeCloseTo(14.7, 1);
    for ( const [faces, n, k, high] of [[6, 3, 2, true], [4, 3, 2, false], [4, 2, 3, true], [3, 2, 4, false]] ) {
      const key = `d${faces}x`;
      const d = poolDistribution(pool({ pool: Array(n).fill(key), keep: { [key]: { type: high ? "kh" : "kl", count: k } } }));
      for ( const [total, p] of keptByEnumeration(faces, n, k, high, true) ) expect(d.p[total - d.min] ?? 0).toBeCloseTo(p, 7);
    }
  });

  it("works kept Fate dice out exactly", () => {
    const d = poolDistribution(pool({ pool: Array(4).fill("dF"), keep: { dF: { type: "kh", count: 2 } } }));
    expect(d.approximate).toBe(false);
    // A Fate die is a d3 less 2.
    for ( const [total, p] of keptByEnumeration(3, 4, 2, true, false) ) expect(d.p[total - 4 - d.min]).toBeCloseTo(p, 12);
  });

  it("works large keeps out exactly, matching every way they can fall", () => {
    for ( const [faces, n, k, high] of [[6, 5, 2, true], [6, 5, 3, false], [10, 4, 2, true]] ) {
      const d = keepDistribution(faces, n, k, high);
      for ( const [total, p] of keptByEnumeration(faces, n, k, high, false) ) expect(d.p[total - d.min]).toBeCloseTo(p, 12);
    }
    expect(odds({ pool: Array(99).fill("d100"), keep: { d100: { type: "kl", count: 10 } } }).approximate).toBe(false);
    expect(odds({ pool: Array(99).fill("d20"), keep: { d20: { type: "kh", count: 50 } } }).approximate).toBe(false);
  });

  it("sums many large dice exactly, down to the least likely total", () => {
    const d = odds({ pool: Array(99).fill("d20") }, 1980);
    expect(d).toMatchObject({ min: 99, max: 1980, approximate: false });
    // Every die on 20: 20^-99, not rounding noise.
    expect(d.chance / (20 ** -99)).toBeCloseTo(1, 9);
    const mixed = poolDistribution(pool({ pool: [...Array(99).fill("d100"), ...Array(99).fill("d99"), ...Array(5).fill("dF")] }));
    expect(mixed.approximate).toBe(false);
    expect(total(mixed)).toBeCloseTo(1, 12);
    expect(summarise(mixed).mean).toBeCloseTo((99 * 50.5) + (99 * 50), 6);
    expect(Array.from(uniformSum([{ width: 6, low: 1, count: 7 }]).p)).toEqual(
      Array.from(sumOf(dieDistribution(6), 7).p, v => expect.closeTo(v, 15)));
  });

  it("keeps the better of two rolls precise at both ends", () => {
    // Advantage on 99d20 reaches 1980 if either set is all 20s: 2·20^-99 − 20^-198.
    const adv = odds({ pool: Array(99).fill("d20"), mode: "advantage" }, 1980);
    expect(adv.chance / (2 * (20 ** -99))).toBeCloseTo(1, 9);
  });

  it("sums many exploding dice exactly", () => {
    const d = odds({ pool: Array(99).fill("d6x") });
    expect(d.approximate).toBe(false);
    expect(d.mean).toBeCloseTo(99 * 4.2, 3);
    expect(Array.from(explodingSum(6, 3).p)).toEqual(Array.from(sumOf(explodingDistribution(6), 3).p, v => expect.closeTo(v, 7)));
  });

  it("keeps among every result when exploding dice are kept, as Foundry does", () => {
    // 2d6xkh: each explosion is its own result, so the kept die can never be more than 6.
    const kept = odds({ pool: ["d6x", "d6x"], keep: { d6x: { type: "kh", count: 1 } } }, 7);
    expect(kept.max).toBeLessThanOrEqual(6);
    expect(kept.chance).toBe(0);
    expect(kept.unbounded).toBe(false);
  });

  it("doesn't build distributions for absurdly large dice", () => {
    expect(poolDistribution(pool({ pool: ["d1000000000"] }))).toBeNull();
    expect(poolDistribution(pool({ pool: Array(99).fill("d1000000") }))).toBeNull();
    // Totals spread wider than can be kept give up too, rather than allocating.
    expect(poolDistribution(pool({ pool: ["d100000"] }))).toBeNull();
  });

  it("approximates sums too wide to keep, with the right mean and spread", () => {
    const big = odds({ pool: [...Array(99).fill("d100"), ...Array(99).fill("d99"), ...Array(99).fill("d98")] }, 14850);
    expect(big.approximate).toBe(true);
    expect(big.mean).toBeCloseTo(99 * (50.5 + 50 + 49.5), 0);
    expect(big.chance).toBeGreaterThan(0.45);
    expect(big.chance).toBeLessThan(0.55);
    expect(total(poolDistribution(pool({ pool: [...Array(99).fill("d100"), ...Array(99).fill("d99"), ...Array(99).fill("d98")] })))).toBeCloseTo(1, 12);
  });

  it("approximates a sum too costly to convolve, and still totals 1", () => {
    // Advantage builds each group on its own, so these two wide groups would have to be convolved.
    const d = poolDistribution(pool({ pool: [...Array(99).fill("d20"), ...Array(99).fill("d100")], mode: "advantage" }), { modes: GENERIC_MODES });
    expect(total(d)).toBeCloseTo(1, 12);
  });

  it("knows a subtracted exploding die has no minimum", () => {
    const modes = { minus: { style: "extraDie", die: "1d6x", op: "-" } };
    const d = summarise(poolDistribution(pool({ pool: ["d20"], mode: "minus" }), { modes }));
    expect(d.unboundedBelow).toBe(true);
    expect(d.unbounded).toBe(false);
  });

  it("gives up on dice it can't cover", () => {
    expect(poolDistribution(pool({ pool: ["dp"] }))).toBeNull();
    expect(poolDistribution(pool({ pool: ["d10r1"] }))).toBeNull();
    expect(poolDistribution(pool({ pool: ["dFx", "dFx"] }))).toBeNull();
    expect(poolDistribution(pool({ pool: ["dF"] }), { fateDice: false })).toBeNull();
    expect(poolDistribution(pool())).toBeNull();
  });
});
