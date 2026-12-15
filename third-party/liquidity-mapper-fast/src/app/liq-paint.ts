/**
 * How the liquidation column tells liquidations from stops where it adds them up (Karl's pick of 2026-12-09, Research_Findings.md "Signal
 * channels"): in each bar the liquidations' part solid and the stops' part pale (outlined where the row is tall enough for an outline to
 * read), and in the running total the liquidations' curve filled and the stops' part a pale band outside it. The column and each sub-column
 * of a split draw with these.
 */
import type { CurvePoint } from './liq-levels.ts';

/** The fill of a bar's liquidations (as every bar before the split) and of its stops' part. */
export const SOLID_ALPHA = 0.85, PALE_ALPHA = 0.3;
/** The fill under the liquidations' running total (as under every curve before the split) and under the stops' band outside it. */
export const CURVE_FILL = 0.16, BAND_FILL = 0.06;
/** Rows shorter than this keep the stops' part pale without an outline (at 3 px an outline's two lines read as a solid bar). */
const OUTLINE_MIN_H = 5;

/**
 * One bar `len` px long from `x0`: the share `liq` (0..1) of it solid, the rest (the stops) pale, outlined where the row is at least
 * `OUTLINE_MIN_H` tall and the part 3 px long. A share of 1 draws the bar every column drew before.
 */
export function paintKindBar(ctx: CanvasRenderingContext2D, x0: number, y0: number, len: number, h: number, color: string, liq: number): void {
  const share = Number.isFinite(liq) ? Math.max(0, Math.min(1, liq)) : 1, solid = share >= 1 ? len : len * share, rest = len - solid;
  ctx.fillStyle = color;
  if (solid > 0) { ctx.globalAlpha = SOLID_ALPHA; ctx.fillRect(x0, y0, solid, h); }
  if (rest < 0.5) return;
  ctx.globalAlpha = PALE_ALPHA; ctx.fillRect(x0 + solid, y0, rest, h);
  if (h >= OUTLINE_MIN_H && rest >= 3) {
    ctx.globalAlpha = SOLID_ALPHA; ctx.strokeStyle = color; ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(x0 + solid) + 0.5, Math.round(y0) + 0.5, Math.max(1, Math.round(rest) - 1), Math.max(1, Math.round(h) - 1));
  }
}

type Curves = { long: CurvePoint[]; short: CurvePoint[] };

/**
 * The fills under the running totals, before the bars: under each side's curve (`total`) at `CURVE_FILL`; where the liquidations' own curve
 * (`inner`) is given, under it at `CURVE_FILL` and the band between it and the whole curve (the stops' part) at `BAND_FILL`. Both curves are
 * made from profiles of the same rows (`liqCurves`), so their points stand at the same prices.
 */
export function paintCurveFills(ctx: CanvasRenderingContext2D, total: Curves, inner: Curves | null, colors: { long: string; short: string }, xOf: (q: CurvePoint) => number, x0: number, yOf: (p: number) => number): void {
  for (const side of ['long', 'short'] as const) {
    const pts = total[side], own = inner?.[side] ?? null;
    if (pts.length < 2) continue;
    ctx.fillStyle = colors[side];
    const under = own && own.length === pts.length ? own : pts;
    ctx.beginPath(); ctx.moveTo(x0, yOf(under[0]!.p));
    for (const q of under) ctx.lineTo(xOf(q), yOf(q.p));
    ctx.lineTo(x0, yOf(under[under.length - 1]!.p)); ctx.closePath();
    ctx.globalAlpha = CURVE_FILL; ctx.fill();
    if (under === pts) continue;
    ctx.beginPath(); ctx.moveTo(xOf(pts[0]!), yOf(pts[0]!.p));
    for (const q of pts) ctx.lineTo(xOf(q), yOf(q.p));
    for (let i = under.length - 1; i >= 0; i--) ctx.lineTo(xOf(under[i]!), yOf(under[i]!.p));
    ctx.closePath(); ctx.globalAlpha = BAND_FILL; ctx.fill();
  }
}

/** The liquidations' own curve (`inner`) as a thin line over the bars, where the whole curve is drawn as before. */
export function paintInnerCurves(ctx: CanvasRenderingContext2D, inner: Curves, xOf: (q: CurvePoint) => number, yOf: (p: number) => number, long: string, short: string): void {
  ctx.save(); ctx.globalAlpha = 0.95; ctx.lineWidth = 0.8; ctx.lineJoin = 'round';
  for (const [pts, color] of [[inner.long, long], [inner.short, short]] as const) {
    if (pts.length < 2) continue;
    ctx.beginPath(); ctx.moveTo(xOf(pts[0]!), yOf(pts[0]!.p));
    for (const q of pts) ctx.lineTo(xOf(q), yOf(q.p));
    ctx.strokeStyle = color; ctx.stroke();
  }
  ctx.restore();
}
