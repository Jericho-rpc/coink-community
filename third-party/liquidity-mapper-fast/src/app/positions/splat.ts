/**
 * The positions' dots drawn in script, where the graphics card cannot draw them (`gl-dots.ts`; 2026-12-02). Every dot is a translucent disc
 * with a slightly brighter rim, and its strength goes into its side's buffer as optical depth (-ln(1 - alpha): two dots of 20 % hide as much
 * as one of 36 %), so overlapping dots build up into a cloud. A canvas path filled once does not add up its overlaps, and a canvas draw per dot
 * costs far too much (9,000 arcs took 50 to 80 ms in Chrome). Close to the card's picture, not the same: depth adds, so where the two sides
 * meet their colours mix (the card lays each dot over the last, as the mock's canvas does), and the layer merges coinciding dots past
 * `MERGE_ABOVE` in view for this one's sake (some 25 ms for a week of +PnL dots at a ratio of 1 on this PC).
 *
 * In device pixels, with no page (the tests draw with it): `begin`, a `dot` per dot, then `finish` into `bytes` (RGBA, not premultiplied, as an
 * ImageData holds them), which returns the rectangle it wrote. For speed:
 * - a dot of up to `STAMP_MAX_R` px is laid from a stamp, its pixels' shares of disc and rim worked out once per size (in eighths of a pixel)
 *   and place within its pixel (in quarters), and kept; larger dots (few) and lit ones (with a halo) are worked out pixel by pixel;
 * - the buffers are kept from one picture to the next, and only the tiles of 16 by 16 px a picture touched are read and written (every pixel
 *   of them), and the last picture's other tiles cleared.
 */

/** The buffers' fixed point: units per unit of optical depth (16 bits hold a depth of 32, far past opaque). */
export const DEPTH_ONE = 2_048;
/** The depth, in units, of a layer of strength `alpha` (0 to 1; a full 1 is taken as 0.995). */
export const depthOf = (alpha: number): number => alpha > 0 ? -Math.log(1 - Math.min(alpha, 0.995)) * DEPTH_ONE : 0;

/** A dot's look: the depth (units) of its disc, of its rim (a ring on its edge) and of its halo (a ring further out, for a lit dot), 0 for none. */
export interface DotLook { fill: number; rim: number; halo: number }
export type Rgb = readonly [number, number, number];
export interface Rect { x: number; y: number; w: number; h: number }

/** The alpha (0 to 255) of a total depth in units, looked up (past the table's end a dot is opaque); and each total's reciprocal, for the mix. */
const ALPHA_STEPS = 16_384;
let alphas: Uint8Array | null = null, inverses: Float32Array | null = null;
function alphaTable(): Uint8Array {
  if (alphas) return alphas;
  alphas = new Uint8Array(ALPHA_STEPS); inverses = new Float32Array(ALPHA_STEPS);
  for (let u = 0; u < ALPHA_STEPS; u++) { alphas[u] = Math.round(255 * (1 - Math.exp(-u / DEPTH_ONE))); inverses[u] = u > 0 ? 1 / u : 0; }
  return alphas;
}
/** Where each byte of a pixel goes in its word (every browser in use is little-endian, RGBA from the low byte up; the check costs nothing). */
const LITTLE = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
const [SHIFT_R, SHIFT_G, SHIFT_B, SHIFT_A] = LITTLE ? [0, 8, 16, 24] : [24, 16, 8, 0];

const TILE_SHIFT = 4;
const TILE = 1 << TILE_SHIFT;
/** The largest radius (device px) laid from a stamp, and the steps a stamp is kept by: radius in eighths, place within the pixel in quarters. */
const STAMP_MAX_R = 10;
const R_STEPS = 8;
const XY_STEPS = 4;

/**
 * A dot's pixels relative to the pixel its centre lies in, by row (each row's first column and length) and one by one (each pixel's share of
 * disc and rim). Worked out once and kept with it: each pixel's offset in a picture of the width last drawn (`offsets`), and the depths per
 * pixel of the last two looks it was laid in (a radius has one size class, so its two sides' looks: `lookA`, `lookB`).
 */
interface Stamp {
  rows: number; dy: Int16Array; x0: Int16Array; n: Uint16Array; at: Uint32Array; fill: Float32Array; rim: Float32Array;
  left: number; right: number; top: number; bottom: number;
  offsets: Int32Array | null; offsetsW: number;
  lookA: DotLook | null; depthsA: Uint16Array; lookB: DotLook | null; depthsB: Uint16Array;
}
/** The stamps made, by key: at most 80 radii by 16 places by 7 rim widths (some 1,300 at one ratio in use, a few MB at most). */
const STAMP_KEYS = ((STAMP_MAX_R * R_STEPS * XY_STEPS + XY_STEPS) * XY_STEPS + XY_STEPS) * 8;
const stamps: (Stamp | null)[] = new Array<Stamp | null>(STAMP_KEYS).fill(null);

/**
 * The share of a pixel at distance `d` from the centre covered by a disc of radius `r` (`fillEdge` = r + 0.5) and by a ring `rimHalf` - 0.5 px
 * either side of its edge: the antialiased edges.
 */
const fillShare = (fillEdge: number, d: number): number => { const f = fillEdge - d; return f >= 1 ? 1 : f > 0 ? f : 0; };
const ringShare = (half: number, d: number, at: number): number => { const e = half - Math.abs(d - at); return e >= 1 ? 1 : e > 0 ? e : 0; };

function makeStamp(r: number, sx: number, sy: number, rimWidth: number): Stamp {
  const rimHalf = rimWidth / 2 + 0.5, fillEdge = r + 0.5, reach = r + rimHalf, reach2 = reach * reach;
  const dys: number[] = [], x0s: number[] = [], ns: number[] = [], ats: number[] = [], fills: number[] = [], rims: number[] = [];
  let left = Infinity, right = -Infinity;
  for (let dy = Math.floor(sy - reach); dy <= Math.ceil(sy + reach); dy++) {
    const py = dy + 0.5 - sy, py2 = py * py;
    let first = 0, n = 0;
    for (let dx = Math.floor(sx - reach); dx <= Math.ceil(sx + reach); dx++) {
      const px = dx + 0.5 - sx, d2 = px * px + py2;
      if (d2 >= reach2) continue;
      if (!n) first = dx;
      const d = Math.sqrt(d2);
      fills.push(fillShare(fillEdge, d)); rims.push(ringShare(rimHalf, d, r)); n++;
    }
    if (!n) continue;
    dys.push(dy); x0s.push(first); ns.push(n); ats.push(fills.length - n);
    left = Math.min(left, first); right = Math.max(right, first + n - 1);
  }
  return {
    rows: dys.length, dy: Int16Array.from(dys), x0: Int16Array.from(x0s), n: Uint16Array.from(ns), at: Uint32Array.from(ats),
    fill: Float32Array.from(fills), rim: Float32Array.from(rims), left, right, top: dys[0] ?? 0, bottom: dys[dys.length - 1] ?? -1,
    offsets: null, offsetsW: 0, lookA: null, depthsA: new Uint16Array(0), lookB: null, depthsB: new Uint16Array(0),
  };
}

/**
 * The two hot loops, apart from the class so the engine optimises each on its own (inside the methods, the code after a loop kept sending them
 * back to the interpreter). `lay`: a stamp's depths `q`, `k` times over, added at offsets `off` from `base`, saturating at the top.
 */
function lay(buf: Uint16Array, base: number, off: Int32Array, q: Uint16Array, k: number): void {
  for (let e = 0; e < off.length; e++) { const i = base + off[e]!, v = buf[i]! + q[e]! * k; buf[i] = v > 65_535 ? 65_535 : v; }
}
/** `paint`: every pixel of rows [y0, y1) and columns [x0, x1) from both sides' depths (cleared as they are read), in the colours `c` (buy rgb, sell rgb). */
function paint(b: Uint16Array, s: Uint16Array, px: Uint32Array, table: Uint8Array, inv: Float32Array, w: number, x0: number, y0: number, x1: number, y1: number, c: Int32Array): void {
  const br = c[0]!, bg = c[1]!, bb = c[2]!, sr = c[3]!, sg = c[4]!, sb = c[5]!;
  for (let y = y0; y < y1; y++) {
    for (let i = y * w + x0, end = y * w + x1; i < end; i++) {
      const u = b[i]!, v = s[i]!;
      if (u === 0 && v === 0) { px[i] = 0; continue; }
      b[i] = 0; s[i] = 0;
      const total = u + v, a = table[total < ALPHA_STEPS ? total : ALPHA_STEPS - 1]!;
      if (a === 0) { px[i] = 0; continue; }
      const f = total < ALPHA_STEPS ? u * inv[total]! : u / total, R = (sr + (br - sr) * f + 0.5) | 0, G = (sg + (bg - sg) * f + 0.5) | 0, B = (sb + (bb - sb) * f + 0.5) | 0;
      px[i] = ((a << SHIFT_A) | (B << SHIFT_B) | (G << SHIFT_G) | (R << SHIFT_R)) >>> 0;
    }
  }
}

export class Splat {
  w = 0;
  h = 0;
  /** The picture's pixels, as an ImageData wants them; transparent everywhere `finish` did not write. */
  bytes: Uint8ClampedArray<ArrayBuffer> = new Uint8ClampedArray(0);
  #px = new Uint32Array(0);
  #buy = new Uint16Array(0);
  #sell = new Uint16Array(0);
  /** The tiles across; which are touched since `begin`, listed; and the last picture's, whose pixels the next `begin` clears. */
  #tw = 0;
  #on = new Uint8Array(0);
  #tiles = new Int32Array(0);
  #count = 0;
  #old = new Int32Array(0);
  #oldCount = 0;

  /** Start a picture of `w` by `h` device pixels (at a new size, everything cleared). */
  begin(w: number, h: number): void {
    w = Math.max(1, Math.floor(w)); h = Math.max(1, Math.floor(h));
    if (w !== this.w || h !== this.h) {
      this.w = w; this.h = h;
      const buffer = new ArrayBuffer(w * h * 4);
      this.bytes = new Uint8ClampedArray(buffer); this.#px = new Uint32Array(buffer);
      this.#buy = new Uint16Array(w * h); this.#sell = new Uint16Array(w * h);
      this.#tw = Math.ceil(w / TILE);
      const tiles = this.#tw * Math.ceil(h / TILE);
      this.#on = new Uint8Array(tiles); this.#tiles = new Int32Array(tiles); this.#old = new Int32Array(tiles);
      this.#count = 0; this.#oldCount = 0;
      return;
    }
    // A picture begun and never finished leaves depth behind: cleared, with its tiles.
    const tw = this.#tw;
    for (let k = 0; k < this.#count; k++) {
      const t = this.#tiles[k]!, x0 = (t % tw) * TILE, y0 = Math.floor(t / tw) * TILE, x1 = Math.min(w, x0 + TILE), y1 = Math.min(h, y0 + TILE);
      for (let y = y0; y < y1; y++) { this.#buy.fill(0, y * w + x0, y * w + x1); this.#sell.fill(0, y * w + x0, y * w + x1); }
      this.#on[t] = 0;
    }
    this.#count = 0;
  }

  /** The tiles under the pixels [x0, x1] by [y0, y1] marked as touched. */
  #mark(x0: number, y0: number, x1: number, y1: number): void {
    const tw = this.#tw, on = this.#on, list = this.#tiles;
    for (let ty = y0 >> TILE_SHIFT, tyEnd = y1 >> TILE_SHIFT; ty <= tyEnd; ty++) {
      for (let tx = x0 >> TILE_SHIFT, txEnd = x1 >> TILE_SHIFT; tx <= txEnd; tx++) {
        const t = ty * tw + tx;
        if (!on[t]) { on[t] = 1; list[this.#count++] = t; }
      }
    }
  }

  /**
   * A dot centred at (`cx`, `cy`) of radius `r` (device px), on the buy side or the sell side: its disc, its rim (`rimWidth` px wide, centred on
   * the disc's edge) and its halo (`haloWidth` px wide at radius `haloR`), each `k` times over (a merged dot holds `k` positions). Edges are
   * antialiased by how much of each pixel they cover.
   */
  dot(cx: number, cy: number, r: number, buy: boolean, look: DotLook, rimWidth: number, haloR: number, haloWidth: number, k = 1): void {
    if (!(r > 0) || !Number.isFinite(cx) || !Number.isFinite(cy)) return;
    const w = this.w, h = this.h, qF = look.fill * k, qR = look.rim * k, qH = look.halo * k, buf = buy ? this.#buy : this.#sell;
    if (qH <= 0 && r <= STAMP_MAX_R && rimWidth >= 1 && rimWidth <= 7 && rimWidth === Math.floor(rimWidth)) {
      const ix = Math.floor(cx), iy = Math.floor(cy);
      const fx = Math.min(XY_STEPS - 1, Math.floor((cx - ix) * XY_STEPS)), fy = Math.min(XY_STEPS - 1, Math.floor((cy - iy) * XY_STEPS));
      const rq = Math.max(1, Math.round(r * R_STEPS)), key = ((rq * XY_STEPS + fy) * XY_STEPS + fx) * 8 + rimWidth;
      const st = stamps[key] ??= makeStamp(rq / R_STEPS, (fx + 0.5) / XY_STEPS, (fy + 0.5) / XY_STEPS, rimWidth);
      if (ix + st.left >= 0 && ix + st.right < w && iy + st.top >= 0 && iy + st.bottom < h) {
        let q: Uint16Array, off = st.offsets;
        if (st.lookA === look) q = st.depthsA;
        else if (st.lookB === look) q = st.depthsB;
        else {
          q = new Uint16Array(st.fill.length);
          for (let e = 0; e < q.length; e++) q[e] = Math.min(65_535, Math.round(st.fill[e]! * look.fill + st.rim[e]! * look.rim));
          st.lookB = st.lookA; st.depthsB = st.depthsA; st.lookA = look; st.depthsA = q;
        }
        if (!off || st.offsetsW !== w) {
          off = new Int32Array(st.fill.length);
          for (let j = 0; j < st.rows; j++) for (let m = 0, at = st.at[j]!, row = st.dy[j]! * w + st.x0[j]!; m < st.n[j]!; m++) off[at + m] = row + m;
          st.offsets = off; st.offsetsW = w;
        }
        lay(buf, iy * w + ix, off, q, k);
        this.#mark(ix + st.left, iy + st.top, ix + st.right, iy + st.bottom);
        return;
      }
    }
    // Pixel by pixel: a large dot, a lit one, or one at the picture's edge.
    const rimHalf = rimWidth / 2 + 0.5, haloHalf = haloWidth / 2 + 0.5, fillEdge = r + 0.5;
    const reach = qH > 0 ? Math.max(r + rimHalf, haloR + haloHalf) : r + rimHalf, reach2 = reach * reach;
    const x0 = Math.max(0, Math.floor(cx - reach)), x1 = Math.min(w - 1, Math.ceil(cx + reach));
    const y0 = Math.max(0, Math.floor(cy - reach)), y1 = Math.min(h - 1, Math.ceil(cy + reach));
    if (x0 > x1 || y0 > y1) return;
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - cy, dy2 = dy * dy, row = y * w;
      if (dy2 >= reach2) continue;
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx, d2 = dx * dx + dy2;
        if (d2 >= reach2) continue;
        const d = Math.sqrt(d2);
        let q = fillShare(fillEdge, d) * qF + ringShare(rimHalf, d, r) * qR;
        if (qH > 0) q += ringShare(haloHalf, d, haloR) * qH;
        if (q > 0) { const i = row + x, v = buf[i]! + q + 0.5; buf[i] = v >= 65_535 ? 65_535 : v; }
      }
    }
    this.#mark(x0, y0, x1, y1);
  }

  /**
   * The picture into `bytes`: each pixel's alpha from both sides' depth, its colour the mix of `buy` and `sell` by their depths. The buffers are
   * cleared as they are read. Returns the rectangle written (device px), or null when no dot was drawn.
   */
  finish(buy: Rgb, sell: Rgb): Rect | null {
    const w = this.w, h = this.h, tw = this.#tw, b = this.#buy, s = this.#sell, px = this.#px, table = alphaTable(), on = this.#on, list = this.#tiles;
    const colours = Int32Array.of(buy[0], buy[1], buy[2], sell[0], sell[1], sell[2]);
    let rx0 = w, ry0 = h, rx1 = -1, ry1 = -1;
    // The last picture's tiles this one leaves alone, cleared (those it touches are written whole below).
    for (let k = 0; k < this.#oldCount; k++) {
      const t = this.#old[k]!;
      if (on[t]) continue;
      const x0 = (t % tw) * TILE, y0 = Math.floor(t / tw) * TILE, x1 = Math.min(w, x0 + TILE), y1 = Math.min(h, y0 + TILE);
      for (let y = y0; y < y1; y++) px.fill(0, y * w + x0, y * w + x1);
    }
    for (let k = 0; k < this.#count; k++) {
      const t = list[k]!, x0 = (t % tw) * TILE, y0 = Math.floor(t / tw) * TILE, x1 = Math.min(w, x0 + TILE), y1 = Math.min(h, y0 + TILE);
      on[t] = 0;
      if (x0 < rx0) rx0 = x0;
      if (y0 < ry0) ry0 = y0;
      if (x1 - 1 > rx1) rx1 = x1 - 1;
      if (y1 - 1 > ry1) ry1 = y1 - 1;
      paint(b, s, px, table, inverses!, w, x0, y0, x1, y1, colours);
    }
    // This picture's tiles become the last picture's.
    const old = this.#old;
    this.#old = list; this.#tiles = old;
    this.#oldCount = this.#count; this.#count = 0;
    return rx1 < rx0 ? null : { x: rx0, y: ry0, w: rx1 - rx0 + 1, h: ry1 - ry0 + 1 };
  }
}
