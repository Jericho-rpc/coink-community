/**
 * The heatmap's cell details (Karl, 2026-12-08: "enrich them with more information and perhaps add animations"; redesigned 2026-12-10 with
 * the advisers): the card of a cell of the map, opened from the map's menu (a right click, heatmap/cell-menu.ts) and pinned to that cell, or with
 * the setting On hover once the pointer has rested on it (`REST_MS` within `REST_PX`; a click pins it). The small box at its top says the cell's price band and time interval and what rests there, both sides where both do; the drawer under it says
 *
 * - this price over the chart: the bids above and the asks below one zero line, on one linear scale for both (the largest of either side over
 *   the window), the time after the pointer dimmed, the window's start, the pointer's moment and its end under it, and the most it held, with
 *   its side and when;
 * - the exchanges behind the cell's larger side, each as its share of what the recording holds there on a track of 0 to 100 %: four rows and
 *   the rest together (a venue under 1 % always with the rest). Never their dollars: the cell's own figure is the picture's, smoothed, and the
 *   recording's sums are not; only their shares are said;
 * - how many of the markets counted had a book reaching that band (`CellReach`, the worker's answer, read in the same pass as the shares).
 *
 * It shows whole, at once, with one short outline along the cell's price band on the map (`OUTLINE_MS`, none with reduced motion). Pinned, it
 * stays at its cell through pans and zooms until its close key, Esc or a click on the map that no tool takes lets it go; on hover it folds as
 * soon as the pointer moves on. The setting Cell details (`cellDetails`: Off, Right click, On hover) says which opens it.
 *
 * Nothing is asked for it but the worker's answer about the cell (`hub.cell`, which the small box's Source asks anyway): the price's history is
 * a row of the picture on screen, cut at a replay's moment.
 */
import { clock } from '../format.ts';
import { t, tn } from '../i18n.ts';
import type { Palette } from '../theme.ts';
import { amount, inUnits } from '../units.ts';
import { venueLabel } from '../venues.ts';
import { drawVenueMark } from '../venue-marks.ts';
import { chromeOf } from '../infobox.ts';
import type { CellReach, CellShare } from '../cell-sources.ts';
import type { Kind } from '../types.ts';

/** How long the pointer rests before the card opens, how far it may stray meanwhile, and how long the outline along the band runs. */
export const REST_MS = 380, REST_PX = 4, OUTLINE_MS = 150;
/**
 * The narrowest the card is: wide enough for every language's words in it (measured 2026-12-10 in headless Chrome over the twelve languages,
 * Research_Findings.md); a card whose words or venues need more is as wide as they need, so no word is ever cut.
 */
export const CARD_MIN_W = 268;
const PAD = 8, SPARK_H = 52, TICKS_H = 13, ROW = 16, CAP = 15, GAP = 5, MOST_VENUES = 4, TRACK_MIN = 56;
/** A venue under this share of the side is always counted with the others. */
export const SHARE_FLOOR = 0.01;
const SANS = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
const FONT = `11px ${SANS}`, SMALL = `10px ${SANS}`, BOLD = `600 11px ${SANS}`;

/** One row of the picture: bid and ask dollars a column, as drawn. */
export interface RowHistory { t0: number; t1: number; bid: Float64Array; ask: Float64Array }

/** The picture's row `y` between two times, in at most `n` parts of equal length, each the mean of its columns. */
export function rowHistory(g: { w: number; h: number; data: ArrayLike<number>; bounds: { t0: number; t1: number } }, y: number, from: number, to: number, n: number, k: number): RowHistory | null {
  const dt = (g.bounds.t1 - g.bounds.t0) / g.w, a = Math.max(0, Math.floor((from - g.bounds.t0) / dt)), b = Math.min(g.w, Math.ceil((to - g.bounds.t0) / dt));
  if (!(b > a) || y < 0 || y >= g.h) return null;
  const parts = Math.min(n, b - a), bid = new Float64Array(parts), ask = new Float64Array(parts), count = new Float64Array(parts);
  for (let x = a; x < b; x++) {
    const i = Math.min(parts - 1, Math.floor((x - a) * parts / (b - a))), at = (y * g.w + x) * 2;
    bid[i]! += g.data[at]! * k; ask[i]! += g.data[at + 1]! * k; count[i]!++;
  }
  for (let i = 0; i < parts; i++) { bid[i] = bid[i]! / count[i]!; ask[i] = ask[i]! / count[i]!; }
  return { t0: g.bounds.t0 + a * dt, t1: g.bounds.t0 + b * dt, bid, ask };
}

/** The most that price held over the window, on either side, when, and on which side (null where both held the same then). */
export interface Peak { t: number; usd: number; side: 'bid' | 'ask' | null }

/** When that price held the most, and how much, on which side: null where it never held anything. */
export function peakOf(r: RowHistory): Peak | null {
  let best = -1, usd = 0;
  for (let i = 0; i < r.bid.length; i++) { const v = Math.max(r.bid[i]!, r.ask[i]!); if (v > usd) { usd = v; best = i; } }
  if (best < 0) return null;
  const bid = r.bid[best]!, ask = r.ask[best]!;
  return { t: r.t0 + (best + 0.5) * (r.t1 - r.t0) / r.bid.length, usd, side: bid > ask ? 'bid' : ask > bid ? 'ask' : null };
}

/**
 * The history's two halves around one zero line, `half` pixels each: every part's bids up and asks down, on one linear scale for both sides
 * (the largest of either over the window), so neither half ever runs past its edge and a bid and an ask of the same size are as tall.
 */
export function historyBars(r: RowHistory, half: number): { up: Float64Array; down: Float64Array; scale: number } {
  let scale = 0;
  for (let i = 0; i < r.bid.length; i++) scale = Math.max(scale, r.bid[i]!, r.ask[i]!);
  const up = new Float64Array(r.bid.length), down = new Float64Array(r.ask.length);
  if (scale > 0) for (let i = 0; i < r.bid.length; i++) { up[i] = half * r.bid[i]! / scale; down[i] = half * r.ask[i]! / scale; }
  return { up, down, scale };
}

/** One row of the exchanges: a venue (`id`) or the others together (`id` null, `n` of them), as its share (0..1) of the side. */
export interface ShareRow { id: string | null; share: number; n: number }

/**
 * The exchanges behind a cell's side as shares of what the recording holds there: the largest first, at most `most` of them named, each at
 * least `SHARE_FLOOR`, and the rest together (`id` null). One venue left over that would be named is named rather than called "1 other" (the row
 * is there either way).
 */
export function venueShares(shares: readonly CellShare[], side: 'bid' | 'ask', most = MOST_VENUES): ShareRow[] {
  const list = shares.map(x => ({ id: x.id, usd: x[side] })).filter(x => x.usd > 0).sort((a, b) => b.usd - a.usd);
  const total = list.reduce((s, x) => s + x.usd, 0);
  if (!(total > 0)) return [];
  const named = list.filter((x, i) => i < most && x.usd / total >= SHARE_FLOOR), rest = list.slice(named.length);
  if (rest.length === 1 && rest[0]!.usd / total >= SHARE_FLOOR) named.push(rest.pop()!);
  const rows: ShareRow[] = named.map(x => ({ id: x.id, share: x.usd / total, n: 1 }));
  if (rest.length) rows.push({ id: null, share: rest.reduce((s, x) => s + x.usd, 0) / total, n: rest.length });
  return rows;
}

/** A share as a whole percent, "<1%" where it rounds to nothing but is not. */
export const shareText = (share: number): string => { const pct = Math.round(share * 100); return pct === 0 && share > 0 ? '<1%' : `${pct}%`; };

/** The coverage line: how many of the markets counted had a book reaching the band, a range where the cell's columns differ. */
export function reachText(r: CellReach | null): string {
  if (!r || !(r.of > 0)) return '';
  if (r.atLeast) return tn(r.of, 'Depth reached here on at least {x} of {n} market', 'Depth reached here on at least {x} of {n} markets', { x: r.lo });
  return tn(r.of, 'Depth reached here on {x} of {n} market', 'Depth reached here on {x} of {n} markets', { x: r.lo === r.hi ? String(r.lo) : `${r.lo}–${r.hi}` });
}

/** The words over the venues' shares, for the side they are of. */
export const sharesTitle = (side: 'bid' | 'ask'): string => side === 'ask' ? t('Share of recorded asks') : t('Share of recorded bids');

/**
 * The peak's caption in three pieces, the amount apart so it can be drawn in its side's colour: "Most: " + "≈380 BTC" + " of asks at 13:24", the
 * order each language's sentence puts them in.
 */
export function peakCaption(side: 'bid' | 'ask' | null, amountText: string, time: string): { before: string; amount: string; after: string } {
  const mark = '\u0001', text = side === 'ask' ? t('Most: {amount} of asks at {time}', { amount: mark, time }) : side === 'bid' ? t('Most: {amount} of bids at {time}', { amount: mark, time }) : t('Most: {amount} at {time}', { amount: mark, time });
  const at = text.indexOf(mark);
  return at < 0 ? { before: text, amount: '', after: '' } : { before: text.slice(0, at), amount: amountText, after: text.slice(at + mark.length) };
}

/** Whether a window crosses midnight on the page's clock (its labels then carry the date). */
export const spansDays = (t0: number, t1: number): boolean => clock(t0, true).slice(0, -6) !== clock(t1, true).slice(0, -6);

/**
 * Labels at the window's start, the pointer and its end (`at` x of each, `w` its width), as drawn: the pointer's always, an end's only where it
 * stays clear of it by `room` pixels.
 */
export function tickLabels(x0: number, x1: number, at: number, w: { start: number; pointer: number; end: number }, room = 6): { start: boolean; end: boolean; pointerX: number } {
  const pointerX = Math.min(x1 - w.pointer / 2, Math.max(x0 + w.pointer / 2, at)), left = pointerX - w.pointer / 2, right = pointerX + w.pointer / 2;
  return { start: x0 + w.start + room <= left, end: x1 - w.end - room >= right, pointerX };
}

export interface RestCard {
  /** The dollars price of the row, for a figure in coins. */
  price: number;
  /** The cell's larger side, whose exchanges are listed. */
  side: 'bid' | 'ask';
  /** The pointer's moment (the pin's, for a pinned card). */
  at: number;
  history: RowHistory | null;
  /** The exchanges, null until the worker has answered about the cell. */
  venues: ShareRow[] | null;
  /** Each venue's kind of market, where the market list says. */
  kinds: ReadonlyMap<string, Kind>;
  reach: CellReach | null;
}

/** The words a card shows, in the language now (what its width is measured from). */
interface Words { title: string; caption: ReturnType<typeof peakCaption> | null; ticks: { start: string; pointer: string; end: string } | null; shares: string; reach: string; names: string[] }

function wordsOf(c: RestCard): Words {
  const r = c.history, peak = r ? peakOf(r) : null, days = r ? spansDays(r.t0, r.t1) : false;
  return {
    title: t('This price over the chart'),
    caption: peak ? peakCaption(peak.side, `≈${amount(inUnits(peak.usd, c.price))}`, clock(peak.t, days)) : null,
    ticks: r ? { start: clock(r.t0, days), pointer: clock(c.at, days), end: clock(r.t1, days) } : null,
    shares: c.venues?.length ? sharesTitle(c.side) : '',
    reach: reachText(c.reach),
    names: (c.venues ?? []).map(v => v.id ? venueName(v.id) : tn(v.n, '{n} other', '{n} others')),
  };
}

/** A venue's name without its kind, which the row says apart ("Binance spot" is Binance, then Spot). */
const venueName = (id: string): string => venueLabel(id).replace(/ spot$/i, '');
const kindWord = (k: Kind | undefined): string => k === 'spot' ? t('Spot') : k === 'perp' ? t('Perp') : '';

/** The drawer's height (the box above it is the caller's). */
export function cardHeight(c: RestCard): number {
  let h = PAD / 2;
  if (c.history) h += CAP + SPARK_H + TICKS_H + CAP;
  if (c.venues?.length) h += (c.history ? GAP : 0) + CAP + c.venues.length * ROW;
  if (c.reach && c.reach.of > 0) h += (c.history || c.venues?.length ? 2 : 0) + CAP;
  return h + PAD / 2;
}

/** How wide the card must be for its words and rows, at least `CARD_MIN_W`. */
export function cardWidth(ctx: CanvasRenderingContext2D, c: RestCard): number {
  const w = wordsOf(c), m = (text: string, font = FONT): number => { ctx.font = font; return ctx.measureText(text).width; };
  ctx.save();
  let need = Math.max(m(w.title), m(w.shares), m(w.reach));
  if (w.caption) need = Math.max(need, m(w.caption.before) + m(w.caption.amount, BOLD) + m(w.caption.after));
  if (w.ticks) need = Math.max(need, m(w.ticks.start, SMALL) + m(w.ticks.pointer, SMALL) + m(w.ticks.end, SMALL) + 24);
  need = Math.max(need, nameColumn(ctx, c, w) + TRACK_MIN + 8 + m('100%', BOLD));
  ctx.restore();
  return Math.max(CARD_MIN_W, Math.ceil(need + 2 * PAD));
}

/** The width of the venue rows' names: the mark, the widest name and its kind's word. */
function nameColumn(ctx: CanvasRenderingContext2D, c: RestCard, w: Words): number {
  let most = 0;
  (c.venues ?? []).forEach((v, i) => {
    ctx.font = FONT; let need = 16 + ctx.measureText(w.names[i]!).width;
    const kind = v.id ? kindWord(c.kinds.get(v.id)) : '';
    if (kind) { ctx.font = SMALL; need += 5 + ctx.measureText(kind).width; }
    most = Math.max(most, need);
  });
  return most ? most + 10 : 0;
}

/** The drawer at `box`: the history, the exchanges, the coverage line. */
export function paintRestCard(ctx: CanvasRenderingContext2D, c: RestCard, box: { x: number; y: number; w: number; h: number }, p: Palette): void {
  const chrome = chromeOf(p), w = wordsOf(c);
  ctx.save();
  ctx.fillStyle = chrome.shadow; ctx.globalAlpha = 1; ctx.fillRect(box.x + 2, box.y + 2, box.w, box.h);
  ctx.globalAlpha = 0.97; ctx.fillStyle = p.panel; ctx.fillRect(box.x, box.y, box.w, box.h);
  ctx.globalAlpha = 1; ctx.strokeStyle = chrome.edge; ctx.lineWidth = 1; ctx.setLineDash([]); ctx.strokeRect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1);
  const x0 = box.x + PAD, x1 = box.x + box.w - PAD, wide = x1 - x0;
  let y = box.y + PAD / 2;
  ctx.textBaseline = 'middle';
  if (c.history) {
    const r = c.history, n = r.bid.length, half = (SPARK_H - 3) / 2, bars = historyBars(r, half), span = r.t1 - r.t0;
    ctx.font = FONT; ctx.textAlign = 'left'; ctx.fillStyle = p.muted; ctx.fillText(w.title, x0, y + CAP / 2);
    y += CAP;
    const zero = Math.round(y + SPARK_H / 2) + 0.5, xOf = (at: number): number => x0 + wide * Math.min(1, Math.max(0, (at - r.t0) / span)), at = xOf(c.at);
    for (let i = 0; i < n; i++) {
      const a = x0 + wide * i / n, bw = Math.max(0.75, wide / n + 0.3), after = r.t0 + i * span / n >= c.at;
      ctx.globalAlpha = after ? 0.45 : 0.85;
      const up = bars.up[i]!, down = bars.down[i]!;
      if (up > 0) { ctx.fillStyle = p.bid; ctx.fillRect(a, zero - 0.5 - up, bw, up); }
      if (down > 0) { ctx.fillStyle = p.ask; ctx.fillRect(a, zero + 0.5, bw, down); }
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = p.line; ctx.beginPath(); ctx.moveTo(x0, zero); ctx.lineTo(x1, zero); ctx.stroke();
    const px = Math.round(at) + 0.5;
    ctx.strokeStyle = p.text; ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.moveTo(px, y); ctx.lineTo(px, y + SPARK_H); ctx.stroke(); ctx.globalAlpha = 1;
    y += SPARK_H;
    if (w.ticks) {
      ctx.font = SMALL; const tw = { start: ctx.measureText(w.ticks.start).width, pointer: ctx.measureText(w.ticks.pointer).width, end: ctx.measureText(w.ticks.end).width };
      const place = tickLabels(x0, x1, at, tw), mid = y + TICKS_H / 2;
      ctx.fillStyle = p.muted;
      if (place.start) { ctx.textAlign = 'left'; ctx.fillText(w.ticks.start, x0, mid); }
      if (place.end) { ctx.textAlign = 'right'; ctx.fillText(w.ticks.end, x1, mid); }
      ctx.fillStyle = p.text; ctx.textAlign = 'center'; ctx.fillText(w.ticks.pointer, place.pointerX, mid);
    }
    y += TICKS_H;
    if (w.caption) {
      const peak = peakOf(r), mid = y + CAP / 2;
      let cx = x0;
      ctx.textAlign = 'left'; ctx.font = FONT; ctx.fillStyle = p.muted; ctx.fillText(w.caption.before, cx, mid); cx += ctx.measureText(w.caption.before).width;
      ctx.font = BOLD; ctx.fillStyle = peak?.side === 'ask' ? p.ask : peak?.side === 'bid' ? p.bid : p.text; ctx.fillText(w.caption.amount, cx, mid); cx += ctx.measureText(w.caption.amount).width;
      ctx.font = FONT; ctx.fillStyle = p.muted; ctx.fillText(w.caption.after, cx, mid);
    }
    y += CAP;
  }
  if (c.venues?.length) {
    if (c.history) { y += GAP; ctx.strokeStyle = p.line; ctx.beginPath(); ctx.moveTo(x0, Math.round(y - GAP / 2) + 0.5); ctx.lineTo(x1, Math.round(y - GAP / 2) + 0.5); ctx.stroke(); }
    ctx.font = FONT; ctx.textAlign = 'left'; ctx.fillStyle = p.muted; ctx.fillText(w.shares, x0, y + CAP / 2);
    y += CAP;
    const ink = c.side === 'ask' ? p.ask : p.bid, nameW = nameColumn(ctx, c, w);
    ctx.font = BOLD; const pctW = ctx.measureText('100%').width + 8, barX = x0 + nameW, barW = Math.max(TRACK_MIN, wide - nameW - pctW);
    c.venues.forEach((v, i) => {
      const mid = y + ROW / 2;
      ctx.font = FONT; ctx.textAlign = 'left'; ctx.fillStyle = v.id ? p.text : p.muted;
      if (v.id) drawVenueMark(ctx, v.id, x0 + 6, mid, 12);
      const name = w.names[i]!, nameX = v.id ? x0 + 16 : x0;
      ctx.fillText(name, nameX, mid);
      const kind = v.id ? kindWord(c.kinds.get(v.id)) : '';
      if (kind) { const kx = nameX + ctx.measureText(name).width + 5; ctx.font = SMALL; ctx.fillStyle = p.muted; ctx.fillText(kind, kx, mid); }
      // The track is the whole side (100 %), so a share reads against it, not against the largest venue.
      ctx.fillStyle = p.line; ctx.globalAlpha = 0.5; ctx.fillRect(barX, mid - 3.5, barW, 7);
      ctx.fillStyle = ink; ctx.globalAlpha = v.id ? 0.85 : 0.45; ctx.fillRect(barX, mid - 3.5, Math.max(1, barW * Math.min(1, v.share)), 7); ctx.globalAlpha = 1;
      ctx.textAlign = 'right'; ctx.fillStyle = p.text; ctx.font = BOLD; ctx.fillText(shareText(v.share), x1, mid);
      y += ROW;
    });
  }
  if (w.reach) {
    if (c.history || c.venues?.length) y += 2;
    ctx.font = FONT; ctx.textAlign = 'left'; ctx.fillStyle = p.muted; ctx.fillText(w.reach, x0, y + CAP / 2);
  }
  ctx.restore();
}

/** The pinned card's close key: a small tab standing on the card's top right corner, out of the way of its figures. */
export const CLOSE_TAB = 16;
export function paintCloseTab(ctx: CanvasRenderingContext2D, x: number, y: number, p: Palette): void {
  const chrome = chromeOf(p), s = CLOSE_TAB;
  ctx.save();
  ctx.fillStyle = chrome.shadow; ctx.fillRect(x + 2, y + 2, s, s - 2);
  ctx.fillStyle = p.panel; ctx.fillRect(x, y, s, s);
  ctx.strokeStyle = chrome.edge; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, s - 1, s);
  ctx.strokeStyle = p.text; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(x + 5, y + 5); ctx.lineTo(x + s - 5, y + s - 5); ctx.moveTo(x + s - 5, y + 5); ctx.lineTo(x + 5, y + s - 5); ctx.stroke();
  ctx.restore();
}

/**
 * The cell's price band on the map, `share` (0..1) of the way through its outline: two hairlines just outside the band run out from the pointer
 * to the plot's edges, then stay, fainter, while the card is open, so the card's history reads as that row of the map.
 */
export function paintBandOutline(ctx: CanvasRenderingContext2D, x: number, yTop: number, yFoot: number, pw: number, share: number, p: Palette): void {
  const e = 1 - (1 - Math.min(1, Math.max(0, share))) ** 3, left = x - x * e, right = x + (pw - x) * e;
  const top = Math.floor(Math.min(yTop, yFoot)) - 1.5, foot = Math.ceil(Math.max(yTop, yFoot)) + 1.5;
  ctx.save();
  ctx.strokeStyle = p.text; ctx.lineWidth = 1; ctx.setLineDash([]); ctx.globalAlpha = 0.45 + 0.4 * (1 - e);
  ctx.beginPath(); ctx.moveTo(left, top); ctx.lineTo(right, top); ctx.moveTo(left, foot); ctx.lineTo(right, foot); ctx.stroke();
  ctx.restore();
}
