/**
 * Benchmarks the tray's pure hot paths: the odds of a pool (worked out after every change), the
 * formula, and the pool's state changes. No Foundry or DOM needed.
 *
 *   npm run bench                    # print a table
 *   npm run bench -- --json out.json # also save the results, to compare before and after
 *   npm run bench -- --compare a.json b.json
 */
import { readFileSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { poolDistribution, summarise } from "../scripts/odds.mjs";
import { buildFormula } from "../scripts/formula.mjs";
import { addDice, clearPool, removeDice, state } from "../scripts/state.mjs";
import { GENERIC_MODES } from "../scripts/systems.mjs";

const dice = (key, n) => Array(n).fill(key);
const kh = (key, count, type = "kh") => ({ [key]: { type, count } });
const MODES = {
  ...GENERIC_MODES,
  plusD6: { style: "extraDie", die: "1d6", op: "+" },
  wild: { style: "wildDie", die: "1dw" }
};

/** Pools from everyday play up to the tray's limits (99 dice of a type). */
const POOLS = [
  ["1d20", { pool: dice("d20", 1) }],
  ["1d20 advantage", { pool: dice("d20", 1), mode: "advantage" }],
  ["4d6kh3", { pool: dice("d6", 4), keep: kh("d6", 3) }],
  ["8d6 fireball", { pool: dice("d6", 8) }],
  ["mixed 10d10+5d8+3d6+2", { pool: [...dice("d10", 10), ...dice("d8", 5), ...dice("d6", 3)], modifier: 2 }],
  ["1d20 + 1d6 extra", { pool: dice("d20", 1), mode: "plusD6" }],
  ["3d8x wild die", { pool: dice("d8x", 3), mode: "wild" }],
  ["10d6x exploding", { pool: dice("d6x", 10) }],
  ["20d20kh10", { pool: dice("d20", 20), keep: kh("d20", 10) }],
  ["99d6", { pool: dice("d6", 99) }],
  ["99d20", { pool: dice("d20", 99) }],
  ["99d20 advantage", { pool: dice("d20", 99), mode: "advantage" }],
  ["99d100", { pool: dice("d100", 99) }],
  ["99d100 + 99d99", { pool: [...dice("d100", 99), ...dice("d99", 99)] }],
  ["7 types x 99", { pool: [4, 6, 8, 10, 12, 20, 100].flatMap(f => dice(`d${f}`, 99)) }],
  ["99d6x exploding", { pool: dice("d6x", 99) }],
  ["99d2x exploding", { pool: dice("d2x", 99) }],
  ["99d6kh3", { pool: dice("d6", 99), keep: kh("d6", 3) }],
  ["99d20kh50", { pool: dice("d20", 99), keep: kh("d20", 50) }],
  ["99d100kl10", { pool: dice("d100", 99), keep: kh("d100", 10, "kl") }],
  ["6d6xkh3", { pool: dice("d6x", 6), keep: kh("d6x", 3) }],
  ["99d10xkh5", { pool: dice("d10x", 99), keep: kh("d10x", 5) }],
  ["20d6xkl3", { pool: dice("d6x", 20), keep: kh("d6x", 3, "kl") }],
  ["4dF kh2", { pool: dice("dF", 4), keep: kh("dF", 2) }],
  ["99d300", { pool: dice("d300", 99) }],
  ["99d20 advantage + 99d100", { pool: [...dice("d20", 99), ...dice("d100", 99)], mode: "advantage" }]
];

/** Median time of fn over repeated runs, within a time budget. */
function time(fn, budgetMs = 400) {
  fn(); // warm up
  const samples = [];
  const start = performance.now();
  while ( (samples.length < 5) || ((performance.now() - start < budgetMs) && (samples.length < 2000)) ) {
    const t0 = performance.now();
    fn();
    samples.push(performance.now() - t0);
  }
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length / 2)];
}

function run() {
  const results = {};
  for ( const [name, partial] of POOLS ) {
    const s = { pool: [], mode: "normal", modifier: 0, keep: {}, ...partial };
    const d = poolDistribution(s, { modes: MODES });
    const odds = d && summarise(d, 10);
    results[`odds: ${name}`] = {
      ms: time(() => poolDistribution(s, { modes: MODES })),
      mean: odds?.mean ?? null,
      approximate: odds?.approximate ?? null
    };
  }
  const big = { pool: [4, 6, 8, 10, 12, 20, 100].flatMap(f => dice(`d${f}`, 99)), mode: "advantage", modifier: 5, keep: kh("d20", 2) };
  results["formula: 7 types x 99"] = { ms: time(() => buildFormula(big, { modes: MODES })) };
  results["state: add/remove 99 dice x 7 types"] = {
    ms: time(() => {
      clearPool();
      for ( const f of [4, 6, 8, 10, 12, 20, 100] ) for ( let i = 0; i < 99; i++ ) addDice(`d${f}`);
      for ( const f of [4, 6, 8, 10, 12, 20, 100] ) for ( let i = 0; i < 99; i++ ) removeDice(`d${f}`);
      return state.pool.length;
    })
  };
  return results;
}

const fmt = ms => (ms >= 1 ? `${ms.toFixed(2)} ms` : `${(ms * 1000).toFixed(1)} µs`);

function compare(beforeFile, afterFile) {
  const before = JSON.parse(readFileSync(beforeFile, "utf8"));
  const after = JSON.parse(readFileSync(afterFile, "utf8"));
  const rows = Object.keys(after).map(name => {
    const b = before[name];
    const a = after[name];
    const mean = r => ((r?.mean === null || r?.mean === undefined) ? "" : `${r.mean.toFixed(3)}${r.approximate ? " ≈" : ""}`);
    return {
      case: name,
      before: b ? fmt(b.ms) : "",
      after: fmt(a.ms),
      speedup: b ? `${(b.ms / a.ms).toFixed(1)}x` : "",
      "mean before": mean(b),
      "mean after": mean(a)
    };
  });
  console.table(rows);
}

const args = process.argv.slice(2);
if ( args[0] === "--compare" ) compare(args[1], args[2]);
else {
  const results = run();
  console.table(Object.fromEntries(Object.entries(results).map(([k, v]) => [k, {
    time: fmt(v.ms), mean: v.mean?.toFixed(3) ?? "", approximate: v.approximate ?? ""
  }])));
  const out = args.indexOf("--json");
  if ( out >= 0 ) writeFileSync(args[out + 1], JSON.stringify(results, null, 2));
}
