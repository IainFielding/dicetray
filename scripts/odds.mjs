/**
 * The odds of a dice pool: its range, average, and chance of reaching a target.
 *
 * Pure, so it can be unit-tested. Distributions are worked out exactly wherever that is cheap —
 * plain sums one die at a time as a running (box) sum, other sums by convolution, advantage as the
 * best of two independent sets, keep-highest/lowest by order statistics, exploding dice until the
 * remaining chance is negligible, and kept exploding dice from how many explode — and estimated
 * where exact work would cost too much: wide sums from their exact mean and variance, anything else
 * from a fixed number of seeded simulated rolls. The seed comes from the pool itself, so the same
 * pool always shows the same numbers.
 *
 * Everything here runs on the main thread after each change to the pool, so each exact method has
 * a work budget of a few milliseconds; past it, the estimate is used instead.
 *
 * @typedef {object} Distribution
 * @property {number} min          The lowest total.
 * @property {Float64Array} p      p[i] is the chance of a total of min + i.
 * @property {boolean} approximate  Whether any part was estimated rather than worked out.
 * @property {boolean} unbounded    Whether the total has no maximum (exploding dice).
 * @property {boolean} unboundedBelow  Whether it has no minimum (an exploding die taken away).
 */

import { parseDieTerm } from "./dice.mjs";
import { getDiceGroups } from "./state.mjs";

/** Exploding dice are followed until the chance of going further is below this. */
const EXPLODE_EPSILON = 1e-7;
const MAX_EXPLOSIONS = 30;

/** Simulated rolls used when an exact answer would cost too much. */
const SAMPLES = 20000;

/**
 * Most steps keep-highest/lowest may take, about 3 ms, before it is simulated instead — unless
 * simulating n dice would take longer still (a step costs about an eighth of a simulated die).
 */
const MAX_EXACT_KEEP_WORK = 4e6;
const keepBudget = n => Math.max(MAX_EXACT_KEEP_WORK, 8 * n * SAMPLES);

/** Pools whose highest total could pass this aren't covered at all (simulated totals are 32-bit). */
const MAX_SIMULATED_TOTAL = 1e8;

/**
 * Most multiply-adds one convolution may take before the sum is approximated instead: a few ms.
 * Beyond it — many large dice — the total is near enough normal that its exact mean and variance
 * describe it well.
 */
const MAX_CONVOLUTION_WORK = 4e6;

/** Totals wider than this are approximated too, to bound memory. */
const MAX_SPAN = 20000;

/**
 * Chance below which a total is treated as impossible: keep-highest/lowest stops following the dice
 * it hasn't placed yet, and running sums stop carrying it. Well above the subnormal numbers, whose
 * arithmetic is many times slower.
 */
const NEGLIGIBLE = 1e-290;

const dist = (min, p, { approximate = false, unbounded = false, unboundedBelow = false } = {}) =>
  ({ min, p, approximate, unbounded, unboundedBelow });

/** A single die: 1 to faces, or -1/0/+1 for a Fate die. */
export function dieDistribution(faces) {
  if ( faces === "F" ) return dist(-1, Float64Array.of(1 / 3, 1 / 3, 1 / 3));
  return dist(1, new Float64Array(faces).fill(1 / faces));
}

/** A die that rolls again and adds whenever it shows its highest face. */
export function explodingDistribution(faces) {
  if ( faces < 2 ) return null;
  let depth = 0;
  while ( (depth < MAX_EXPLOSIONS) && (faces ** -(depth + 1) > EXPLODE_EPSILON) ) depth++;
  // Totals faces*k + r (r = 1..faces-1) after k explosions; the rest is lumped at the cut-off.
  const p = new Float64Array((faces * depth) + faces);
  for ( let k = 0; k <= depth; k++ ) {
    const chance = faces ** -(k + 1);
    for ( let r = 1; r < faces; r++ ) p[(faces * k) + r - 1] += chance;
  }
  p[(faces * (depth + 1)) - 1] += faces ** -(depth + 1);
  return dist(1, p, { unbounded: true });
}

/** The distribution of a + b for independent a and b. */
export function convolve(a, b) {
  // The shorter one outside: the inner loop is the long, contiguous one.
  if ( a.p.length > b.p.length ) [a, b] = [b, a];
  const p = new Float64Array(a.p.length + b.p.length - 1);
  const bp = b.p;
  const bn = bp.length;
  for ( let i = 0; i < a.p.length; i++ ) {
    const ai = a.p[i];
    if ( !ai ) continue;
    for ( let j = 0; j < bn; j++ ) p[i + j] += ai * bp[j];
  }
  return dist(a.min + b.min, p, merge(a, b));
}

const merge = (a, b) => ({
  approximate: a.approximate || b.approximate,
  unbounded: a.unbounded || b.unbounded,
  unboundedBelow: a.unboundedBelow || b.unboundedBelow
});

/** The sum of n independent copies of d, by repeated squaring. */
export function sumOf(d, n) {
  let result = null;
  let base = d;
  while ( n > 0 ) {
    if ( n & 1 ) result = result ? convolve(result, base) : base;
    n >>= 1;
    if ( n ) base = convolve(base, base);
  }
  return result ?? dist(0, Float64Array.of(1));
}

/**
 * The sum of plain dice, each equally likely to show any of `width` values from `low` up: d6 is
 * {width: 6, low: 1}, a Fate die {width: 3, low: -1}.
 *
 * Adding such a die averages each run of `width` neighbouring chances, which a running sum does in
 * one pass — far cheaper than convolving. The running sum is kept only up the rising half and the
 * other half mirrored (the sum is symmetric), so both tails keep their full precision rather than
 * collecting the rounding of the peak: the chance of every die showing its highest face is right
 * to the last digit, not lost to noise.
 * @param {{width: number, low: number, count: number}[]} dice
 * @returns {Distribution}
 */
export function uniformSum(dice) {
  const order = dice.filter(d => d.count > 0).sort((x, y) => x.width - y.width);
  let min = 0;
  let length = 1;
  for ( const { width, low, count } of order ) {
    min += low * count;
    length += (width - 1) * count;
  }
  // Two buffers of the final size, swapped after each die, rather than an array per die.
  let a = new Float64Array(length);
  let b = new Float64Array(length);
  a[0] = 1;
  let len = 1;
  for ( const { width, count } of order ) {
    if ( width === 1 ) continue;
    const inv = 1 / width;
    for ( let n = 0; n < count; n++ ) {
      const out = len + width - 1;
      const half = (out - 1) >> 1;
      let s = 0;
      // b[i] = (a[i-width+1] + … + a[i]) / width, reading only the a[0 … len-1] set so far.
      const rise = Math.min(half, width - 1);
      for ( let i = 0; i <= rise; i++ ) {
        if ( i < len ) s += a[i];
        b[i] = s * inv;
      }
      for ( let i = rise + 1; i <= half; i++ ) {
        if ( i < len ) s += a[i];
        s -= a[i - width];
        b[i] = s * inv;
      }
      for ( let i = half + 1; i < out; i++ ) b[i] = b[out - 1 - i];
      [a, b] = [b, a];
      len = out;
    }
  }
  return dist(min, a);
}

/**
 * The sum of `count` exploding dice, followed as far as {@link explodingDistribution} follows one.
 *
 * One exploding die shows 1 … faces-1 with chance 1/faces each, or explodes: faces plus another
 * such die, with chance 1/faces. So adding one to a running total is a short running sum plus a
 * look back at what was added `faces` totals earlier — a pass over the total per die rather than a
 * convolution. The running sum is rebuilt from scratch once per run of faces, so rounding never
 * piles up and the tails keep their precision. What lies past the cut-off is lumped at it, as for
 * a single die.
 * @returns {Distribution|null}
 */
export function explodingSum(faces, count) {
  const one = explodingDistribution(faces);
  if ( !one ) return null;
  const reach = one.p.length;
  const length = ((reach - 1) * count) + 1;
  let a = new Float64Array(length);
  let b = new Float64Array(length);
  a[0] = 1;
  let len = 1;
  const inv = 1 / faces;
  const window = faces - 1;
  for ( let n = 0; n < count; n++ ) {
    const out = len + reach - 1;
    let total = 0;
    let s = 0;
    for ( let i = 0; i < out; i++ ) {
      // s = a[i-window+1] + … + a[i]: the die shows one of its lower faces.
      if ( (i % window) === 0 ) {
        s = 0;
        for ( let j = Math.max(i - window + 1, 0); j <= Math.min(i, len - 1); j++ ) s += a[j];
      } else {
        if ( i < len ) s += a[i];
        if ( (i - window >= 0) && (i - window < len) ) s -= a[i - window];
      }
      // … or it explodes: faces more, and the rest is another exploding die.
      let v = (Math.max(s, 0) + ((i >= faces) ? b[i - faces] : 0)) * inv;
      if ( v < NEGLIGIBLE ) v = 0;
      b[i] = v;
      total += v;
    }
    b[out - 1] += Math.max(1 - total, 0);
    [a, b] = [b, a];
    len = out;
  }
  return dist(count, a, { unbounded: true });
}

export const shift = (d, k) => dist(d.min + k, d.p, d);

/** The distribution of -d. */
export const negate = d => dist(-(d.min + d.p.length - 1), d.p.slice().reverse(), {
  approximate: d.approximate, unbounded: d.unboundedBelow, unboundedBelow: d.unbounded
});

/** The distribution of the larger (or smaller) of independent a and b. */
export function extreme(a, b, larger = true) {
  const min = Math.min(a.min, b.min);
  const size = Math.max(a.min + a.p.length, b.min + b.p.length) - min;
  // P(d <= v), summed from the bottom, and P(d > v), summed from the top: each is precise in its
  // own tail, where 1 minus the other would be rounding noise.
  const below = d => {
    const c = new Float64Array(size);
    let run = 0;
    for ( let i = 0; i < size; i++ ) {
      const j = i + min - d.min;
      if ( (j >= 0) && (j < d.p.length) ) run += d.p[j];
      c[i] = Math.min(run, 1);
    }
    return c;
  };
  const above = d => {
    const c = new Float64Array(size);
    let run = 0;
    for ( let i = size - 1; i >= 0; i-- ) {
      c[i] = Math.min(run, 1);
      const j = i + min - d.min;
      if ( (j >= 0) && (j < d.p.length) ) run += d.p[j];
    }
    return c;
  };
  const fa = below(a);
  const sa = above(a);
  const fb = (b === a) ? fa : below(b);
  const sb = (b === a) ? sa : above(b);
  const p = new Float64Array(size);
  let lower = 0;                                                  // P(result <= previous total)
  let upper = 1;                                                  // P(result > previous total)
  for ( let i = 0; i < size; i++ ) {
    // The larger: P(<= v) = Fa·Fb, P(> v) = Sa + Sb - Sa·Sb. The smaller the other way round.
    const c = larger ? fa[i] * fb[i] : fa[i] + fb[i] - (fa[i] * fb[i]);
    const s = larger ? sa[i] + sb[i] - (sa[i] * sb[i]) : sa[i] * sb[i];
    p[i] = Math.max((c <= 0.5) ? c - lower : upper - s, 0);
    lower = c;
    upper = s;
  }
  return trim(dist(min, p, merge(a, b)));
}

/**
 * Drop impossible totals from both ends. Every method here keeps its tails precise, so anything
 * left above zero is a total the dice can really make, however unlikely.
 */
function trim(d) {
  let start = 0;
  let end = d.p.length;
  while ( (start < end - 1) && !(d.p[start] > 0) ) start++;
  while ( (end - 1 > start) && !(d.p[end - 1] > 0) ) end--;
  if ( (start === 0) && (end === d.p.length) ) return d;
  return dist(d.min + start, d.p.slice(start, end), d);
}

/** Roughly how many steps {@link keepDistribution} takes: the faces it passes, the totals and counts it follows. */
const keepWork = (faces, n, k) => ((faces * faces * k * k * k) / 12) + (faces * k * (n + k));

/**
 * The sum of the highest (or lowest) k of n fair dice of the given faces, exactly.
 *
 * Works down through the face values, highest first (lowest first for keep-lowest). Each die not
 * yet placed is equally likely to show any value still to come, so how many show this one is
 * binomial. Only the totals of the first k dice matter, so once k are placed the rest are not
 * followed: their chance goes straight to the final total. Each count of placed dice is followed
 * only over the totals it can have reached, and once the dice not yet resolved have a negligible
 * chance between them, the rest of the faces are skipped.
 * @returns {Distribution|null} null when that would take too many steps.
 */
export function keepDistribution(faces, n, k, highest = true) {
  k = Math.min(k, n);
  if ( (k <= 0) || (typeof faces !== "number") || (faces < 1) ) return null;
  if ( k === n ) return uniformSum([{ width: faces, low: 1, count: n }]);
  if ( keepWork(faces, n, k) > keepBudget(n) ) return null;
  const span = (k * faces) + 1;
  // cur[j*span + t]: chance that j dice (fewer than k) are placed so far, all kept, totalling t.
  let cur = new Float64Array(k * span);
  let next = new Float64Array(k * span);
  // Where each row's non-zero totals lie.
  let lo = new Int32Array(k).fill(span);
  let hi = new Int32Array(k).fill(-1);
  let nlo = new Int32Array(k);
  let nhi = new Int32Array(k);
  const final = new Float64Array(span);
  const pmf = new Float64Array(n + 1);
  cur[0] = 1;
  lo[0] = hi[0] = 0;
  for ( let step = 0; step < faces; step++ ) {
    const value = highest ? faces - step : step + 1;
    const remaining = faces - step;
    nlo.fill(span);
    nhi.fill(-1);
    let unresolved = 0;
    for ( let j = 0; j < k; j++ ) {
      const from = lo[j];
      const to = hi[j];
      if ( to < from ) continue;
      const row = j * span;
      const need = k - j;
      const end = need * value;
      if ( remaining === 1 ) {
        // Every die still unplaced shows this last value.
        for ( let t = from; t <= to; t++ ) final[end + t] += cur[row + t];
        continue;
      }
      // How many of the m unplaced dice show this value: binomial(m, 1/remaining).
      const m = n - j;
      const q = 1 / remaining;
      const ratio = q / (1 - q);
      pmf[0] = (1 - q) ** m;
      for ( let c = 1; c <= m; c++ ) pmf[c] = pmf[c - 1] * ((m - c + 1) / c) * ratio;
      // The chance that the rest of the kept dice show this value, summed from the far end so a
      // small chance isn't lost to rounding.
      let rest = 0;
      for ( let c = m; c >= need; c-- ) rest += pmf[c];
      for ( let t = from; t <= to; t++ ) final[end + t] += cur[row + t] * rest;
      for ( let c = 0; c < need; c++ ) {
        const chance = pmf[c];
        if ( !chance ) continue;
        const target = (j + c) * span;
        const offset = target + (c * value);
        for ( let t = from; t <= to; t++ ) next[offset + t] += cur[row + t] * chance;
        const r = j + c;
        if ( from + (c * value) < nlo[r] ) nlo[r] = from + (c * value);
        if ( to + (c * value) > nhi[r] ) nhi[r] = to + (c * value);
      }
      let mass = 0;
      for ( let t = from; t <= to; t++ ) mass += cur[row + t];
      unresolved += mass * (1 - rest);
      // Clear the row behind us, ready for the step after next.
      cur.fill(0, row + from, row + to + 1);
    }
    [cur, next] = [next, cur];
    [lo, nlo] = [nlo, lo];
    [hi, nhi] = [nhi, hi];
    if ( unresolved < NEGLIGIBLE ) break;
  }
  return trim(dist(0, final));
}

/**
 * The chance that `from` or more of n exploding dice's results explode, given the chance that
 * exactly `from` do. Summed onwards, not as 1 minus the rest, so a tiny chance survives.
 */
function explosionsFrom(from, chance, n, faces) {
  let sum = 0;
  for ( let e = from; (chance > NEGLIGIBLE) && (chance > sum * 1e-17) && (e < from + 100000); e++ ) {
    sum += chance;
    chance *= ((n + e) / (e + 1)) / faces;
  }
  return sum;
}

/**
 * Kept exploding dice, exactly. Like Foundry, each explosion is a result of its own and keeping
 * chooses among all the results. Every result that explodes shows the highest face; every die's
 * last result is equally likely to be any lower face, whatever happened before it. So the total is
 * some number of highest faces — how many dice exploded, a negative binomial count — and the rest
 * kept from the n last results, which are plain dice of one face fewer.
 * @returns {Distribution|null} null when the keeping would take too many steps.
 */
function explodingKeepDistribution(faces, n, keep) {
  const k = keep.count;
  const lower = faces - 1;
  // P(E = e) for the number of exploding results E: C(n+e-1, e) (1/faces)^e ((faces-1)/faces)^n.
  const explosions = e => {
    let p = (lower / faces) ** n;
    for ( let i = 0; i < e; i++ ) p *= ((n + i) / (i + 1)) / faces;
    return p;
  };
  if ( keep.type === "kl" ) {
    // The last results are all lower than an exploding one, so they are kept first.
    if ( k <= n ) return keepDistribution(lower, n, k, false);
    // All n of them, and highest faces for the rest, as many as exploded.
    const extra = k - n;
    const counts = new Float64Array((extra * faces) + 1);
    let p = explosions(0);
    for ( let e = 0; e < extra; e++ ) {
      counts[e * faces] = p;
      p *= ((n + e) / (e + 1)) / faces;
    }
    counts[extra * faces] = explosionsFrom(extra, p, n, faces);
    return trim(convolve(uniformSum([{ width: lower, low: 1, count: n }]), dist(0, counts)));
  }
  // Keep highest: e exploding results (e < k), then the best k - e of the n last results.
  const steps = Math.min(k, n);
  let work = 0;
  for ( let m = 1; m <= steps; m++ ) work += (m < n) ? keepWork(lower, n, m) : 0;
  if ( work > keepBudget(n) ) return null;
  const p = new Float64Array((k * faces) + 1);
  const best = new Map();
  let chance = explosions(0);
  for ( let e = 0; e < k; e++ ) {
    if ( chance > 0 ) {
      const m = Math.min(k - e, n);
      if ( !best.has(m) ) best.set(m, keepDistribution(lower, n, m, true));
      const d = best.get(m);
      if ( !d ) return null;
      const base = (e * faces) + d.min;
      for ( let i = 0; i < d.p.length; i++ ) p[base + i] += chance * d.p[i];
    }
    chance *= ((n + e) / (e + 1)) / faces;
  }
  // k or more exploded: the kept results are all highest faces.
  p[k * faces] += explosionsFrom(k, chance, n, faces);
  return trim(dist(0, p));
}

/* -------------------------------------------- */
/*  Simulation                                  */
/* -------------------------------------------- */

function hash(text) {
  let h = 2166136261;
  for ( let i = 0; i < text.length; i++ ) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Turn a list of simulated totals into a distribution. */
function fromSamples(totals, unbounded) {
  let min = Infinity;
  let max = -Infinity;
  for ( const v of totals ) {
    if ( v < min ) min = v;
    if ( v > max ) max = v;
  }
  // Totals spread over millions of values (a d1000000000) would need an array that size; the odds
  // of such a pool aren't worth showing.
  if ( (max - min + 1) > MAX_SPAN ) return null;
  const p = new Float64Array(max - min + 1);
  const each = 1 / totals.length;
  for ( const v of totals ) p[v - min] += each;
  return dist(min, p, { approximate: true, unbounded });
}

/**
 * Simulate one group: n dice, kept highest/lowest k, exploding or not.
 * @param {string} seedText  What the seed is made from, so the same group always gives the same result.
 */
function simulateGroup({ faces, n, keep, explode }, seedText) {
  // A small, fast seeded generator (mulberry32), written out in the loop rather than called.
  let seed = hash(seedText) >>> 0;
  const fate = faces === "F";
  const sides = fate ? 3 : faces;
  const top = fate ? -2 : faces;                                 // a Fate die never explodes
  const totals = new Int32Array(SAMPLES);
  // Like Foundry, each explosion is a result of its own, and keeping chooses among all the results.
  // Every result is a face value, so the kept ones are found by counting faces rather than sorting.
  const offset = fate ? 1 : -1;                                  // face value → index
  const shiftFace = fate ? -1 : 1;
  const counts = new Int32Array(sides);
  const high = keep?.type === "kh";
  for ( let s = 0; s < SAMPLES; s++ ) {
    if ( keep ) counts.fill(0);
    let rolled = 0;
    let total = 0;
    for ( let i = 0; i < n; i++ ) {
      let r;
      let explosions = 0;
      do {
        seed = (seed + 0x6D2B79F5) >>> 0;
        let t = seed;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        r = Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * sides) + shiftFace;
        counts[r + offset]++;
        rolled++;
        total += r;
      } while ( explode && (r === top) && (++explosions < MAX_EXPLOSIONS) );
    }
    if ( keep ) {
      let left = Math.min(keep.count, rolled);
      total = 0;
      for ( let i = high ? sides - 1 : 0; (left > 0) && (i >= 0) && (i < sides); i += high ? -1 : 1 ) {
        const take = Math.min(counts[i], left);
        total += take * (i - offset);
        left -= take;
      }
    }
    totals[s] = total;
  }
  return fromSamples(totals, explode && !keep);
}

/* -------------------------------------------- */
/*  Normal approximation                        */
/* -------------------------------------------- */

/** Mean and variance of a distribution. */
function moments(d) {
  let mean = 0;
  let square = 0;
  for ( let i = 0; i < d.p.length; i++ ) {
    const v = d.min + i;
    mean += v * d.p[i];
    square += v * v * d.p[i];
  }
  return { mean, variance: Math.max(square - (mean * mean), 0) };
}

/** The standard normal cumulative distribution (Abramowitz & Stegun 26.2.17; error below 1e-7). */
function normalCdf(z) {
  const t = 1 / (1 + (0.2316419 * Math.abs(z)));
  const poly = t * (0.319381530 + (t * (-0.356563782 + (t * (1.781477937 + (t * (-1.821255978 + (t * 1.330274429))))))));
  const tail = Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI) * poly;
  return (z >= 0) ? 1 - tail : tail;
}

/**
 * The sum of independent parts, approximated by a normal distribution with their exact mean and
 * variance, over whole totals, within the parts' true range. Each part is a distribution `d` taken
 * `n` times, or plain dice ({width, low, count}, see {@link uniformSum}) whose moments are known.
 * @param {({d: Distribution, n: number}|{width: number, low: number, count: number})[]} parts
 * @returns {Distribution|null}
 */
function normalSum(parts) {
  let mean = 0;
  let variance = 0;
  let lo = 0;
  let hi = 0;
  let flags = { approximate: true, unbounded: false, unboundedBelow: false };
  for ( const part of parts ) {
    if ( part.d ) {
      const { d, n } = part;
      const m = moments(d);
      mean += m.mean * n;
      variance += m.variance * n;
      lo += d.min * n;
      hi += (d.min + d.p.length - 1) * n;
      flags = { ...merge(flags, d), approximate: true };
    } else {
      const { width, low, count } = part;
      mean += (low + ((width - 1) / 2)) * count;
      variance += (((width * width) - 1) / 12) * count;
      lo += low * count;
      hi += (low + width - 1) * count;
    }
  }
  const sd = Math.sqrt(variance);
  if ( !sd ) return dist(Math.round(mean), Float64Array.of(1), flags);
  const from = Math.max(lo, Math.floor(mean - (8 * sd)));
  const to = Math.min(hi, Math.ceil(mean + (8 * sd)));
  if ( (to - from + 1) > MAX_SPAN ) return null;
  const p = new Float64Array(to - from + 1);
  let previous = normalCdf((from - 0.5 - mean) / sd);
  let sum = 0;
  for ( let v = from; v <= to; v++ ) {
    const next = normalCdf((v + 0.5 - mean) / sd);
    p[v - from] = next - previous;
    sum += p[v - from];
    previous = next;
  }
  // The curve is cut at the lowest and highest totals the dice can make; what lay beyond them
  // belongs inside, not nowhere.
  for ( let i = 0; i < p.length; i++ ) p[i] /= sum;
  return dist(from, p, flags);
}

/* -------------------------------------------- */
/*  Pools                                       */
/* -------------------------------------------- */

/** The distribution of one die as written in a mode ("1d6", "1dw"): the wild die explodes. */
function modeDie(formula) {
  const term = parseDieTerm(formula);
  if ( !term ) return null;
  if ( term.faces === "w" ) return explodingDistribution(6);
  if ( typeof term.faces !== "number" && term.faces !== "F" ) return null;
  if ( term.modifiers && (term.modifiers !== "x") ) return null;
  const one = (term.modifiers === "x") ? explodingDistribution(term.faces) : dieDistribution(term.faces);
  return one && sumOf(one, term.count);
}

/**
 * A plain die — no modifiers, no keeping — as {width, low} for {@link uniformSum}, or null.
 * Numbered dice too large for any useful odds (and for 32-bit simulated totals) are null too.
 */
function plainDie(term, count, keep, fateDice) {
  if ( !term || term.modifiers || (keep?.count > 0) ) return null;
  if ( term.faces === "F" ) return fateDice ? { width: 3, low: -1 } : null;
  if ( (typeof term.faces !== "number") || (term.faces > MAX_SPAN) || ((term.faces * count) > MAX_SIMULATED_TOTAL) ) return null;
  return { width: term.faces, low: 1 };
}

/**
 * One group of the pool: count dice of one kind, with its keep modifier.
 * @returns {Distribution|null} null for dice the odds can't be worked out for (a system's own dice,
 *   rerolls, success counting, …).
 */
function groupDistribution(key, count, keep, fateDice) {
  const term = parseDieTerm(key);
  if ( !term ) return null;
  const { faces, modifiers } = term;
  if ( (typeof faces !== "number") && !((faces === "F") && fateDice) ) return null;
  if ( modifiers && (modifiers !== "x") ) return null;
  const explode = modifiers === "x";
  if ( explode && ((faces === "F") || (faces < 2)) ) return null;
  const k = keep?.count > 0 ? keep : null;
  // Dice too large for any useful odds (and for 32-bit simulated totals, and for counting faces)
  // aren't covered.
  if ( (typeof faces === "number") && (((faces * count) > MAX_SIMULATED_TOTAL) || (faces > MAX_SPAN)) ) return null;
  // Work out the size before building anything: a d1000000 must not allocate its faces.
  const width = (faces === "F") ? 3 : faces;
  const plain = !k && !explode && plainDie(term, count, null, fateDice);
  if ( plain ) {
    const part = { ...plain, count };
    return ((width - 1) * count) < MAX_SPAN ? uniformSum([part]) : normalSum([part]);
  }
  if ( !k && ((width * count) <= MAX_SPAN) ) {
    const one = explodingDistribution(faces);
    if ( (((one.p.length - 1) * count) + 1) <= MAX_SPAN ) return explodingSum(faces, count);
    return normalSum([{ d: one, n: count }]);
  } else if ( k && ((width * k.count) <= MAX_SPAN) ) {
    let exact;
    if ( faces === "F" ) {
      // A Fate die is a d3 less 2: keeping picks the same dice either way.
      exact = keepDistribution(3, count, k.count, k.type === "kh");
      if ( exact ) exact = shift(exact, -2 * Math.min(k.count, count));
    }
    else if ( explode ) exact = explodingKeepDistribution(faces, count, k);
    else exact = keepDistribution(faces, count, k.count, k.type === "kh");
    if ( exact ) return exact;
  }
  return simulateGroup({ faces, n: count, keep: k, explode }, `${count}${key}${k ? k.type + k.count : ""}`);
}

/**
 * The distribution of a whole pool, built the same way the tray builds its formula.
 * @param {{pool: string[], mode: string, modifier: number, keep: object}} state
 * @param {object} [options]
 * @param {Record<string, object>} [options.modes]  The system's modes.
 * @param {boolean} [options.fateDice]  Whether dF is the core Fate die (-1/0/+1). Some systems use
 *   the letter for a die of their own, such as Star Wars FFG's Force die.
 * @returns {Distribution|null} null for an empty pool, or one with dice the odds can't cover.
 */
export function poolDistribution({ pool, mode, modifier, keep }, { modes = {}, fateDice = true } = {}) {
  if ( !pool.length ) return null;
  const groups = getDiceGroups(pool);
  const active = modes[mode];
  // Advantage and the wild die act on each group, so each is built on its own; otherwise plain
  // dice of every kind are summed together, one die at a time.
  const perGroup = (active?.style === "repeat") || (active?.style === "wildDie");
  const plain = [];
  const others = [];
  let span = 1;
  for ( const [key, count] of Object.entries(groups) ) {
    const die = !perGroup && plainDie(parseDieTerm(key), count, keep[key], fateDice);
    if ( die ) {
      plain.push({ ...die, count });
      span += (die.width - 1) * count;
      continue;
    }
    let d = groupDistribution(key, count, keep[key], fateDice);
    // groupDistribution may simulate, and a simulation too wide to keep gives null too.
    if ( !d ) return null;
    if ( active?.style === "repeat" ) d = extreme(d, d, active.keep !== "kl");
    else if ( active?.style === "wildDie" ) {
      const wild = modeDie(active.die);
      if ( !wild ) return null;
      d = extreme(d, wild, true);
    }
    others.push(d);
    span += d.p.length - 1;
  }
  // Smallest first, so each convolution is as cheap as it can be.
  others.sort((a, b) => a.p.length - b.p.length);
  let total = null;
  if ( span <= MAX_SPAN ) {
    total = plain.length ? uniformSum(plain) : null;
    for ( const d of others ) {
      // Check before convolving: the work is the product of the two widths. Past the budget, the
      // whole sum is approximated from the parts' exact means and variances.
      if ( total && ((total.p.length * d.p.length) > MAX_CONVOLUTION_WORK) ) {
        total = null;
        break;
      }
      total = total ? convolve(total, d) : d;
    }
  }
  if ( !total ) {
    total = normalSum([...plain, ...others.map(d => ({ d, n: 1 }))]);
    if ( !total ) return null;
  }
  if ( active?.style === "extraDie" ) {
    const extra = modeDie(active.die);
    if ( !extra ) return null;
    total = convolve(total, (active.op === "-") ? negate(extra) : extra);
  }
  return shift(total, modifier || 0);
}

/**
 * The numbers the tray shows.
 * @param {Distribution} d
 * @param {number|null} [target]  A total to reach (a DC); its chance is included when given.
 * @returns {{min: number, max: number, unbounded: boolean, mean: number, chance: number|null, approximate: boolean}}
 */
export function summarise(d, target = null) {
  let mean = 0;
  let atLeast = 0;
  for ( let i = 0; i < d.p.length; i++ ) {
    const value = d.min + i;
    mean += value * d.p[i];
    if ( (target !== null) && (value >= target) ) atLeast += d.p[i];
  }
  return {
    min: d.min,
    max: d.min + d.p.length - 1,
    unbounded: d.unbounded,
    unboundedBelow: !!d.unboundedBelow,
    mean,
    chance: (target === null) ? null : Math.min(Math.max(atLeast, 0), 1),
    approximate: d.approximate
  };
}
