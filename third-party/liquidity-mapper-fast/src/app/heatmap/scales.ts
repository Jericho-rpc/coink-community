import { bucketWidth } from '../../shared/merge.ts';

/** Heatmap colour scale for the Size style: Classic (one window), Spot and perps apart, or Walls (far-book ruler). */
export type HeatScale = 'classic' | 'apart' | 'walls';
export const HEAT_SCALES: readonly HeatScale[] = ['classic', 'apart', 'walls'];

/** The Walls lit knob, in percent of the far book (> 3 % from price) reaching orange. */
export const HEAT_LIT = { min: 0.3, max: 3, step: 0.1, default: 1 } as const;

/** Score value for cells not drawn (GPUs do not compare NaN reliably). */
export const SCORE_SENTINEL = -1e9;

/** Hashed draws taken by `wallsScores` across the raster plus any widened gap. */
export const WALLS_SAMPLES = 65_536;
/** Pixel columns sampled for the widened gap, and the row cap for each strip call. */
export const GAP_COLUMNS = 48;
export const GAP_MAX_ROWS = 65_536;

export function readHeatScale(raw: unknown): HeatScale {
  return raw === 'apart' || raw === 'walls' || raw === 'classic' ? raw : 'apart';
}

export function readHeatLit(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return HEAT_LIT.default;
  const clamped = Math.min(HEAT_LIT.max, Math.max(HEAT_LIT.min, raw));
  return Math.round(clamped * 10) / 10;
}

/** O(1) check whether a sorted column has any bin outside the merge's one-step width (`bucketWidth > step`). */
export function hasCombBins(bins: ArrayLike<number>, step: number, mid: number): boolean {
  const n = bins.length;
  if (n === 0 || !(step > 0) || !(mid > 0)) return false;
  return bucketWidth(Math.abs(bins[0]! * step - mid), step) > step
    || (n > 1 && bucketWidth(Math.abs(bins[n - 1]! * step - mid), step) > step);
}

/**
 * Undo the distance-adaptive merge's comb on one column of one instrument: each bin whose merge bucket (`bucketWidth(|b*step - mid|, step)`)
 * is wider than `step` spreads its bid and ask dollars evenly across the `k = round(width / step)` bins from
 * `b0 = round(floor(b * step / width) * width / step)`. Bins within one step stay as they are; total dollars are kept exactly.
 * Cost: linear in the column's bins (a few hundred to a few thousand); the worker keeps each column's result by instrument and time (`fixedColumn`).
 */
export function decombColumn(
  bins: ArrayLike<number>, bid: ArrayLike<number>, ask: ArrayLike<number>, step: number, mid: number,
): { bins: Int32Array; bid: Float32Array; ask: Float32Array } {
  const n = bins.length;
  if (n === 0 || !(step > 0) || !(mid > 0)) {
    return { bins: Int32Array.from(bins), bid: Float32Array.from(bid), ask: Float32Array.from(ask) };
  }
  const outBins: number[] = [], outBid: number[] = [], outAsk: number[] = [];
  let sorted = true, prev = -Infinity;
  const push = (b: number, bv: number, av: number): void => {
    if (b <= prev) sorted = false;
    prev = b;
    outBins.push(b); outBid.push(bv); outAsk.push(av);
  };
  for (let i = 0; i < n; i++) {
    const b = bins[i]!, bv = bid[i]!, av = ask[i]!, price = b * step;
    const width = bucketWidth(Math.abs(price - mid), step);
    const k = width > step ? Math.round(width / step) : 1;
    if (k > 1) {
      const b0 = Math.round(Math.floor(price / width) * width / step), db = bv / k, da = av / k;
      for (let j = 0; j < k; j++) push(b0 + j, db, da);
    } else {
      push(b, bv, av);
    }
  }
  const m = outBins.length;
  if (sorted) return { bins: Int32Array.from(outBins), bid: Float32Array.from(outBid), ask: Float32Array.from(outAsk) };
  const order = new Int32Array(m);
  for (let i = 0; i < m; i++) order[i] = i;
  order.sort((a, b) => outBins[a]! - outBins[b]!);
  const mBins: number[] = [], mBid: number[] = [], mAsk: number[] = [];
  let curBin = outBins[order[0]!]!, curBid = outBid[order[0]!]!, curAsk = outAsk[order[0]!]!;
  for (let j = 1; j < m; j++) {
    const idx = order[j]!, b = outBins[idx]!;
    if (b === curBin) { curBid += outBid[idx]!; curAsk += outAsk[idx]!; }
    else { mBins.push(curBin); mBid.push(curBid); mAsk.push(curAsk); curBin = b; curBid = outBid[idx]!; curAsk = outAsk[idx]!; }
  }
  mBins.push(curBin); mBid.push(curBid); mAsk.push(curAsk);
  return { bins: Int32Array.from(mBins), bid: Float32Array.from(mBid), ask: Float32Array.from(mAsk) };
}

/** Sum the interleaved bid/ask pairs of a kernel grid (`w * h * 2`) into one float per cell (`w * h`). Cost: ~0.5 ms per 1M cells. */
export function sumPairs(grid: Float32Array, out = new Float32Array(grid.length >>> 1)): Float32Array {
  const n = grid.length >>> 1;
  for (let i = 0; i < n; i++) out[i] = grid[i * 2]! + grid[i * 2 + 1]!;
  return out;
}

/**
 * Neutral-contrast log-window scores for one group under 'apart' (Spot and perps apart):
 * `s0 = (ln v - ln max(lo, 1)) / max(ln max(hi, lo * 1.0001 + 1) - ln max(lo, 1), 1e-6)` for `v > 0`, else `SCORE_SENTINEL`.
 * Scores may be negative (cells below `lo`, lifted when Contrast > 50). Cost: ~4 ms per 1M non-empty cells.
 */
export function apartScores(v: Float32Array, lo: number, hi: number, out = new Float32Array(v.length)): Float32Array {
  const lnLo = Math.log(Math.max(lo, 1));
  const span = Math.max(Math.log(Math.max(hi, lo * 1.0001 + 1)) - lnLo, 1e-6);
  for (let i = 0; i < v.length; i++) {
    const val = v[i]!;
    out[i] = val > 0 ? (Math.log(val) - lnLo) / span : SCORE_SENTINEL;
  }
  return out;
}

/** Combine two group score grids by taking the larger score at each cell (`SCORE_SENTINEL` loses to any drawn score). */
export function mergeScores(a: Float32Array, b: Float32Array, out = new Float32Array(a.length)): Float32Array {
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!, y = b[i]!;
    out[i] = x > y ? x : y;
  }
  return out;
}

export interface WallsGap { sv: ArrayLike<number>; sd: ArrayLike<number>; n: number }
export interface WallsInfo { m: number; Hfar: number }
export interface WallsResult { s: Float32Array; info: WallsInfo | null }
/** The part of the raster on screen, in cells (`x0 <= x < x1`, `y0 <= y < y1`): the view without the raster's margin. */
export interface WallsBox { x0: number; x1: number; y0: number; y1: number }

const D0 = 0.001, RATIO = 1.5, LN_RATIO = Math.log(RATIO), NB = 14, KAPPA = 2, FAR = 0.03;
const T_LEN = 256, D_MIN = 1e-4, D_MAX = 0.6, LN_LO = Math.log(D_MIN), LN_SPAN = Math.log(D_MAX) - LN_LO, INV_LN_SPAN_T = (T_LEN - 1) / LN_SPAN;

const bucketOf = (d: number): number => d < D0 ? 0 : Math.min(NB - 1, 1 + Math.floor(Math.log(d / D0) / LN_RATIO));

/** Reusable scratch buffers for `wallsScores` (zero per-cell allocation across rasters). */
const allBuf = new Float64Array(WALLS_SAMPLES);
const bucketCounts = new Uint32Array(NB);
const bucketOff = new Uint32Array(NB);
const bucketPos = new Uint32Array(NB);
const mArr = new Float64Array(NB);
const lnMArr = new Float64Array(NB);
const lnH = new Float64Array(T_LEN);
let sampleCap = 0;
let svBuf = new Float64Array(0);
let sdBuf = new Float64Array(0);
let sbBuf = new Uint8Array(0);
let inBuf = new Uint8Array(0);
let bucketBuf = new Float64Array(0);
let candBuf = new Float64Array(0);
let colCap = 0;
let ymidArr = new Float64Array(0);
let lnMidArr = new Float64Array(0);
let dyMinArr = new Float64Array(0);
let dyCutArr = new Float64Array(0);
let rowCap = 0;
let lnRow = new Float64Array(0);

function ensureSampleCap(need: number): void {
  if (need <= sampleCap) return;
  sampleCap = Math.max(need, WALLS_SAMPLES);
  svBuf = new Float64Array(sampleCap);
  sdBuf = new Float64Array(sampleCap);
  sbBuf = new Uint8Array(sampleCap);
  inBuf = new Uint8Array(sampleCap);
  bucketBuf = new Float64Array(sampleCap);
  candBuf = new Float64Array(sampleCap);
}

function ensureColCap(w: number): void {
  if (w <= colCap) return;
  colCap = w;
  ymidArr = new Float64Array(w);
  lnMidArr = new Float64Array(w);
  dyMinArr = new Float64Array(w);
  dyCutArr = new Float64Array(w);
}

function ensureRowCap(h: number): void {
  if (h + 1 <= rowCap) return;
  rowCap = h + 1;
  lnRow = new Float64Array(rowCap);
}

const quantile = (a: Float64Array, len: number, p: number): number => a[Math.min(len - 1, Math.floor(p * len))]!;

/**
 * The 'walls' colour scale for one group (spot or perpetual) in dollars:
 * 1. Sample 65,536 hashed cells (xorshift32, fixed seed) less `gap.n`, plus any widened gap samples (~1-2 ms).
 * 2. `m`: median of the raster sample (floor of the blue texture).
 * 3. `U(d)`: per-distance-bucket median (>= 40 samples, else 0), monotonically enveloped inward, interpolated in ln d (~1-2 ms for native typed sorts).
 * 4. `H_far`: among far samples (d > 3 %) clearing `2 * U(d)`, the value reached by a share `lit` of all far samples; floored at 4x the whole-sample median.
 *    With `box`, only samples on screen (and the widened band's) count here: a wall in the raster's off-screen margin spent the whole share
 *    and left the screen without orange (measured, Research_Findings.md).
 * 5. `H(d) = max(H_far, 2 * U(d))` tabulated over 256 ln d points in [1e-4, 0.6].
 * 6. Per-cell scoring: far cells (`dy >= dyCut`) skip `H(d)` completely (`ve = val`); near cells read `lnRow[k]` without `Math.log`;
 *    below `H_far`, `0.9 * r^1.4` with `r = ln(1 + ve/m) / ln(1 + H_far/m)`; above, soft tail `0.9 + 0.1 * z / (1.5 + z)` with `z = log2(ve / H_far)`.
 *    Scores <= 0.02 stay `SCORE_SENTINEL`. Cost: ~8-15 ms per 1M non-empty cells (~10-20 ms total per group).
 */
export function wallsScores(
  v: Float32Array, w: number, h: number, B: { p0: number; p1: number }, mids: Float64Array, lit: number, gap: WallsGap | null,
  box: WallsBox | null = null,
): WallsResult {
  const n = w * h;
  const s = new Float32Array(Math.max(0, n)).fill(SCORE_SENTINEL);
  if (!(w > 0) || !(h > 0) || !(B.p1 > B.p0)) return { s, info: null };
  const rowP = (B.p1 - B.p0) / h;

  // 1. Sample: N hashed cells less the draws the widened sample stands for; empty cells skipped.
  const draws = Math.max(0, Math.min(WALLS_SAMPLES, gap ? WALLS_SAMPLES - (gap.n || 0) : WALLS_SAMPLES));
  const gapLen = gap ? gap.sv.length : 0;
  ensureSampleCap(draws + gapLen);
  bucketCounts.fill(0);
  let allLen = 0, sLen = 0, hs = 2463534242;
  for (let j = 0; j < draws; j++) {
    hs ^= hs << 13; hs ^= hs >>> 17; hs ^= hs << 5;
    const i = (hs >>> 0) % n, val = v[i]!;
    if (!(val > 0)) continue;
    allBuf[allLen++] = val;
    const x = i % w, y = (i - x) / w, mid = mids[x]!;
    if (!(mid > 0)) continue;
    const d = Math.abs(B.p0 + (y + 0.5) * rowP - mid) / mid;
    const b = bucketOf(d);
    inBuf[sLen] = !box || (x >= box.x0 && x < box.x1 && y >= box.y0 && y < box.y1) ? 1 : 0;
    svBuf[sLen] = val; sdBuf[sLen] = d; sbBuf[sLen] = b; sLen++;
    bucketCounts[b]!++;
  }
  if (gap) {
    for (let j = 0; j < gapLen; j++) {
      const val = gap.sv[j]!, d = gap.sd[j]!;
      const b = bucketOf(d);
      inBuf[sLen] = 1;
      svBuf[sLen] = val; sdBuf[sLen] = d; sbBuf[sLen] = b; sLen++;
      bucketCounts[b]!++;
    }
  }
  if (allLen === 0) return { s, info: null };

  // 2. m: the raster sample's median.
  allBuf.subarray(0, allLen).sort();
  const m = Math.max(quantile(allBuf, allLen, 0.5), 1e-9);

  // 3. U(d): per-bucket medians packed into one contiguous buffer, enveloped inward.
  let off = 0;
  for (let k = 0; k < NB; k++) { bucketOff[k] = off; bucketPos[k] = off; off += bucketCounts[k]!; }
  for (let j = 0; j < sLen; j++) {
    const b = sbBuf[j]!;
    bucketBuf[bucketPos[b]!++] = svBuf[j]!;
  }
  let run = 0;
  for (let k = NB - 1; k >= 0; k--) {
    const len = bucketCounts[k]!;
    let md = 0;
    if (len >= 40) {
      const slice = bucketBuf.subarray(bucketOff[k]!, bucketOff[k]! + len);
      slice.sort();
      md = quantile(slice, len, 0.5);
    }
    if (md > run) run = md;
    mArr[k] = run;
  }
  for (let k = 0; k < NB; k++) lnMArr[k] = Math.log(Math.max(mArr[k]!, 1e-9));
  const usual = (d: number): number => {
    if (d < D0) return mArr[0]!;
    const f = Math.log(d / D0) / LN_RATIO + 0.5;
    const fl = Math.floor(f);
    const k0 = Math.min(NB - 1, Math.max(0, fl)), k1 = Math.min(NB - 1, k0 + 1), t = f - fl;
    return Math.exp(lnMArr[k0]! * (1 - t) + lnMArr[k1]! * t);
  };

  // 4. H_far: among far samples (on screen, with `box`) clearing KAPPA * U(d), the value reached by a share `lit` of all of them.
  let farN = 0, candLen = 0;
  for (let j = 0; j < sLen; j++) {
    const d = sdBuf[j]!;
    if (d > FAR && inBuf[j]) {
      farN++;
      const val = svBuf[j]!;
      if (val >= KAPPA * usual(d)) candBuf[candLen++] = val;
    }
  }
  const candSlice = candBuf.subarray(0, candLen);
  candSlice.sort();
  const want = Math.round(lit * farN);
  let Hfar = candLen > want && want > 0 ? candSlice[candLen - 1 - want]! : (candLen > 0 ? candSlice[0]! : quantile(allBuf, allLen, 0.997));
  let floorMedian = m;
  if (sLen > 1000) {
    const svSlice = svBuf.subarray(0, sLen);
    svSlice.sort();
    floorMedian = svSlice[sLen >> 1]!;
  }
  Hfar = Math.max(Hfar, 4 * floorMedian);

  // 5. H(d) = max(H_far, KAPPA * U(d)) tabulated over 256 ln d entries in [1e-4, 0.6].
  const lnHfar = Math.log(Hfar);
  let lastAbove = -1;
  for (let j = 0; j < T_LEN; j++) {
    const d = Math.exp(LN_LO + LN_SPAN * j / (T_LEN - 1));
    const vH = Math.log(Math.max(Hfar, KAPPA * usual(d)));
    lnH[j] = vH;
    if (vH > lnHfar) lastAbove = j;
  }
  const hAtMin = Math.max(Hfar, KAPPA * mArr[0]!);
  const hAtMax = Math.exp(lnH[T_LEN - 1]!);
  const dCut = lastAbove < 0 ? 0 : lastAbove >= T_LEN - 1 ? Infinity : Math.exp(LN_LO + LN_SPAN * (lastAbove + 1) / (T_LEN - 1));

  // 6. Per-cell scoring: precompute ln(k * rowP) for k = 0..h and per-column mid geometry.
  ensureColCap(w);
  ensureRowCap(h);
  lnRow[0] = -Infinity;
  for (let k = 1; k <= h; k++) lnRow[k] = Math.log(k * rowP);
  for (let x = 0; x < w; x++) {
    const mid = mids[x]!;
    if (mid > 0) {
      ymidArr[x] = (mid - B.p0) / rowP - 0.5;
      lnMidArr[x] = Math.log(mid);
      dyMinArr[x] = D_MIN * mid / rowP;
      dyCutArr[x] = Number.isFinite(dCut) ? dCut * mid / rowP : Infinity;
    } else {
      dyCutArr[x] = -1;
    }
  }
  const invM = 1 / m, invLnL = 1 / Math.log1p(Hfar / m), invHfar = 1 / Hfar;
  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const i = rowOff + x, val = v[i]!;
      if (!(val > 0)) continue;
      let ve = val;
      const cut = dyCutArr[x]!;
      if (cut > 0) {
        const dy = Math.abs(y - ymidArr[x]!);
        if (dy < cut) {
          let Hc: number;
          if (dy <= dyMinArr[x]!) {
            Hc = hAtMin;
          } else {
            let lnD: number;
            if (dy >= 8 && dy <= h) {
              const k = Math.round(dy), delta = (dy - k) / k;
              lnD = lnRow[k]! + delta * (1 - 0.5 * delta) - lnMidArr[x]!;
            } else {
              lnD = Math.log(dy * rowP) - lnMidArr[x]!;
            }
            const f = (lnD - LN_LO) * INV_LN_SPAN_T;
            if (f <= 0) Hc = hAtMin;
            else if (f >= T_LEN - 1) Hc = hAtMax;
            else { const j = f | 0, frac = f - j; Hc = Math.exp(lnH[j]! * (1 - frac) + lnH[j + 1]! * frac); }
          }
          if (Hc > Hfar) ve = val * Hfar / Hc;
        }
      }
      const r = Math.log1p(ve * invM) * invLnL;
      let t: number;
      if (r <= 1) t = 0.9 * Math.pow(r, 1.4);
      else { const z = Math.log2(ve * invHfar); t = 0.9 + 0.1 * z / (1.5 + z); }
      if (t > 0.02) s[i] = t;
    }
  }
  return { s, info: { m, Hfar } };
}

export interface GapSpan { eLo: number; eHi: number }

/**
 * Widened reference price span for one pixel column with price `mid` and raster bounds `[p0, p1]` (the view ±20 %):
 * `half = 0.7 * max((p1 - p0) / 1.4, 0.1 * C)`, `eLo = min(p0, mid, C - half)`, `eHi = max(p1, mid, C + half)` with `C = (p0 + p1) / 2`.
 */
export function gapSpan(p0: number, p1: number, mid: number): GapSpan {
  const c = (p0 + p1) / 2, halfSpan = (p1 - p0) * 0.5, minHalf = 0.07 * c;
  const loBase = minHalf > halfSpan ? c - minHalf : p0;
  const hiBase = minHalf > halfSpan ? c + minHalf : p1;
  return { eLo: mid > 0 ? Math.min(p0, mid, loBase) : Math.min(p0, loBase), eHi: mid > 0 ? Math.max(p1, mid, hiBase) : Math.max(p1, hiBase) };
}

export interface GapGeometry { eLo: Float64Array; eHi: Float64Array; gapRows: Float64Array; G: number; share: number; n: number }

/** Per-column widened bounds, total gap height `G` in raster rows, gap share of `w * h + G`, and sample draw count `n`. */
export function gapGeometry(p0: number, p1: number, w: number, h: number, mids: Float64Array): GapGeometry {
  const eLo = new Float64Array(Math.max(0, w)).fill(p0);
  const eHi = new Float64Array(Math.max(0, w)).fill(p1);
  const gapRows = new Float64Array(Math.max(0, w));
  if (!(w > 0) || !(h > 0) || !(p1 > p0)) return { eLo, eHi, gapRows, G: 0, share: 0, n: 0 };
  const rowP = (p1 - p0) / h;
  let G = 0;
  for (let x = 0; x < w; x++) {
    const mid = mids[x]!;
    if (!(mid > 0)) continue;
    const span = gapSpan(p0, p1, mid);
    eLo[x] = span.eLo; eHi[x] = span.eHi;
    const rows = ((p0 - span.eLo) + (span.eHi - p1)) / rowP;
    if (rows > 0) { gapRows[x] = rows; G += rows; }
  }
  if (!(G > 0)) return { eLo, eHi, gapRows, G: 0, share: 0, n: 0 };
  const share = G / (w * h + G);
  return { eLo, eHi, gapRows, G, share, n: Math.round(WALLS_SAMPLES * share) };
}

/** Deterministic hashed draws (xorshift32) of `count` pixel columns weighted by `gapRows` (never picks a zero-gap column). */
export function pickGapColumns(gapRows: Float64Array, count = GAP_COLUMNS, seed = 2463534242): Int32Array {
  if (!(count > 0) || gapRows.length === 0) return new Int32Array(0);
  const xs: number[] = [], cdf: number[] = [];
  let total = 0;
  for (let x = 0; x < gapRows.length; x++) {
    const r = gapRows[x]!;
    if (r > 0) { total += r; xs.push(x); cdf.push(total); }
  }
  const m = xs.length;
  if (m === 0 || !(total > 0)) return new Int32Array(0);
  const out = new Int32Array(count);
  let hs = seed;
  for (let j = 0; j < count; j++) {
    hs ^= hs << 13; hs ^= hs >>> 17; hs ^= hs << 5;
    const target = ((hs >>> 0) / 4294967296) * total;
    let lo = 0, hi = m - 1;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (cdf[mid]! <= target) lo = mid + 1; else hi = mid; }
    out[j] = xs[lo]!;
  }
  return out;
}
