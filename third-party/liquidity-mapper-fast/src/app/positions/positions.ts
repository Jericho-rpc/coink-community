/**
 * The +PnL positions as one thing the page holds under the tiers (`PLUS_TIERS`): the visitor's setting, the files read for it, the dots drawn
 * on the map and the block lit in the pane. Made only under the tiers (main.ts), so a page without them builds, asks and draws nothing of it.
 */
import { price as priceText } from '../format.ts';
import { t } from '../i18n.ts';
import { coinkSurface } from '../coink-surface.ts';
import { paletteOf, type Palette } from '../theme.ts';
import type { Bounds } from '../view.ts';
import type { Box } from '../placement.ts';
import { blockBars, dotsFrom, unlabelledShare, type BlockBar } from './model.ts';
import { PositionsLayer, type LitPick, type LitSpan } from './layer.ts';
import { PositionsPrefs } from './settings.ts';
import { PositionsSource } from './source.ts';
import { positionsAbsent, positionsStand, positionsSwitch, type PositionsAbsent, type PositionsSwitch } from './switch.ts';
import type { PositionsDots } from './format.ts';
import { positionsLegend, type LegendBlock } from './legend.ts';
import { paintGroupStrip, type GroupStrip } from './group-strip.ts';
import { DotRun, RUN_MS, RUN_WAIT_MS, dotAt, dotLines, paintDotRun, runAt, type DotHit } from './hover.ts';
import type { InfoLine } from '../infobox.ts';

export interface PositionsEnv {
  /** Whether the tiers are in force (`plusTiers`), whether a levels service is there to read from, whether the page is laid out as a phone's. */
  tiers: () => boolean; service: () => boolean; phone: () => boolean;
  /** The level of the pass in force (`plusEnt`), the coin on screen, whether a replay is on. */
  ent: () => number; coin: () => string; replay: () => boolean;
}

/** The longs' and the shorts' average entry over a stretch (null: that side has none). */
export interface RangeAverages { t0: number; t1: number; long: number | null; short: number | null }
/** The averages as dashed lines across the stretch, the longs' named at its left end and the shorts' at its right (their prices alone where it is narrow), so the two never meet. */
function paintAverages(ctx: CanvasRenderingContext2D, a: RangeAverages, v: Bounds, pw: number, ph: number, p: Palette): void {
  const x = (t: number): number => (t - v.t0) / (v.t1 - v.t0) * pw, x0 = Math.max(0, x(a.t0)), x1 = Math.min(pw, x(a.t1));
  if (!(x1 - x0 > 8)) return;
  ctx.save();
  ctx.beginPath(); ctx.rect(x0, 0, x1 - x0, ph); ctx.clip();
  ctx.font = '600 10.5px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.lineWidth = 1.5;
  const words = (long: boolean, at: number): string => { const price = priceText(Math.round(at), 1); return long ? t('Longs\' average entry {price}', { price }) : t('Shorts\' average entry {price}', { price }); };
  const named = [a.long === null ? '' : words(true, a.long), a.short === null ? '' : words(false, a.short)].reduce((sum, s) => sum + (s ? ctx.measureText(s).width : 0), 60) <= x1 - x0;
  for (const long of [true, false]) {
    const at = long ? a.long : a.short;
    if (at === null) continue;
    const y = Math.round((v.p1 - at) / (v.p1 - v.p0) * ph) + 0.5;
    if (y < 0 || y > ph) continue;
    const text = named ? words(long, at) : priceText(Math.round(at), 1), w = ctx.measureText(text).width, left = long ? x0 + 4 : x1 - w - 12;
    ctx.strokeStyle = ctx.fillStyle = long ? p.bid : p.ask;
    ctx.setLineDash([6, 4]); ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke(); ctx.setLineDash([]);
    if (!named && x1 - x0 < 2 * w + 40) continue;
    ctx.fillStyle = p.panel; ctx.fillRect(left, y - 8, w + 8, 16); ctx.lineWidth = 1; ctx.strokeRect(Math.round(left) + 0.5, Math.round(y - 8) + 0.5, Math.round(w + 8) - 1, 15); ctx.lineWidth = 1.5;
    ctx.fillStyle = p.text; ctx.textAlign = 'left'; ctx.fillText(text, left + 4, y);
  }
  ctx.restore();
}

/** A day's bars and how much of it the record did not see, for the pane. */
export interface DayBars { day: string; dayStart: number; bars: BlockBar[]; provisional: boolean; unlabelled: number }

export class Positions {
  readonly layer = new PositionsLayer();
  #palette: Palette = paletteOf('light');
  /** What the pane lights (a block hovered or pinned, a side of its table): for the map's dots. */
  #active: LitSpan | null = null;
  /** What the Range panel lights (range-card.ts): over what the pane does, which sets its own at every drawing. */
  #pick: LitPick | null = null;
  /** The averages the Range panel draws across its selection. */
  #averages: RangeAverages | null = null;
  #strip: GroupStrip | null = null;
  /** Where the map draws a stretch's strip, in window pixels, or null where it does not show (main.ts): the Groups pop-up opens beside it. */
  stripBox: ((from: number, to: number) => Box | null) | null = null;
  readonly #run = new DotRun();
  /** The price at a day's snapshot (main.ts: the Range panel's reader), null while it is being read: the dots' box says what a position had made by it. */
  priceAt: (at: number) => number | null = () => null;
  readonly #listeners = new Set<() => void>();
  #sizes = new WeakMap<PositionsDots, { minUsd: number; dots: PositionsDots }>();
  #barsKey = '';
  #barsHeld: DayBars[] = [];

  constructor(readonly env: PositionsEnv, readonly prefs: PositionsPrefs, readonly source: PositionsSource) {
    source.listen(() => { this.layer.clear(); });
  }

  get switchState(): PositionsSwitch { return positionsSwitch({ tiers: this.env.tiers(), service: this.env.service(), phone: this.env.phone(), ent: this.env.ent(), on: this.prefs.value.on }); }
  /** Whether the pane stands under the map (`positionsStand`): switched on, on BTC, wherever the button is offered (a locked one says why it draws nothing). */
  get shown(): boolean {
    return !(coinkSurface() && this.switchState === 'locked') && positionsStand({ state: this.switchState, on: this.prefs.value.on, absent: this.absent });
  }
  /** Whether a member could have them here or on BTC: what the coin picker says is BTC's alone. */
  get offered(): boolean { const state = this.switchState; return state === 'on' || state === 'off'; }
  /** Why nothing is drawn although shown, or null. */
  get absent(): PositionsAbsent { return positionsAbsent({ coin: this.env.coin(), replay: this.env.replay(), ent: this.env.ent() }); }
  /** Whether the dots and the bars are drawn. */
  get drawn(): boolean { return this.shown && this.absent === null; }

  setPalette(name: string): void { this.#palette = paletteOf(name); this.layer.clear(); this.#told(); }
  get palette(): Palette { return this.#palette; }

  get active(): LitSpan | null { return this.#active; }
  /** What the pane lights: the map draws again (its dots lit, the rest dimmed) only when it changes. */
  setActive(next: LitSpan | null): void {
    if (next?.from === this.#active?.from && next?.to === this.#active?.to && next?.side === this.#active?.side) return;
    this.#active = next;
    this.#told();
  }
  /** What the Range panel lights; null: nothing. */
  setPick(next: LitPick | null): void {
    const was = this.#pick;
    if (next === was || (next && was && next.key === was.key && next.back === was.back)) return;
    this.#pick = next;
    this.#told();
  }
  /** The group the Groups pop-up has chosen, along the map's foot; null: none. */
  setStrip(next: GroupStrip | null): void {
    if (next?.key === this.#strip?.key) return;
    this.#strip = next;
    this.#told();
  }
  setAverages(next: RangeAverages | null): void {
    const was = this.#averages;
    if (was === next || (was && next && was.t0 === next.t0 && was.t1 === next.t1 && was.long === next.long && was.short === next.short)) return;
    this.#averages = next;
    this.#told();
  }
  /** Something the map draws changed: the block lit, the palette. */
  listen(listener: () => void): () => void { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; }
  #told(): void { for (const listener of this.#listeners) listener(); }

  /** Today's pair as drawn: held, and not replaced by its day's sealed pair (at the rollover the two can both be held for a while). */
  #todayDrawn(): PositionsDots | null {
    const today = this.source.today;
    return today && !this.source.days().some(d => d.totals.day === today.totals.day) ? today.dots : null;
  }

  /**
   * The dots held, the sealed days' and then today's, of the smallest size shown and up (`prefs.minUsd`): the one list the map, the Range panel
   * and a block's entry prices read, so they always speak of the same positions. A day's are picked out once (its object is told apart by).
   */
  sets(): PositionsDots[] {
    const out = this.source.days().map(d => this.#sized(d.dots)), today = this.#todayDrawn();
    if (today) out.push(this.#sized(today));
    return out;
  }
  #sized(dots: PositionsDots): PositionsDots {
    const minUsd = this.prefs.value.minUsd, held = this.#sizes.get(dots);
    if (held?.minUsd === minUsd) return held.dots;
    const made = dotsFrom(dots, minUsd);
    this.#sizes.set(dots, { minUsd, dots: made });
    return made;
  }

  /** Every held day's bars for the chosen traders, oldest first, today's provisional; kept while neither the files nor the choice change. */
  days(): DayBars[] {
    const group = this.prefs.value.group, key = `${this.source.version}|${group}`;
    if (key === this.#barsKey) return this.#barsHeld;
    const held: DayBars[] = this.source.days().map(d => ({ day: d.totals.day, dayStart: d.totals.dayStart, bars: blockBars(d.totals, group, false), provisional: false, unlabelled: unlabelledShare(d.totals) }));
    const today = this.source.today;
    if (today && !held.some(d => d.day === today.totals.day)) held.push({ day: today.totals.day, dayStart: today.totals.dayStart, bars: blockBars(today.totals, group, true), provisional: true, unlabelled: unlabelledShare(today.totals) });
    this.#barsKey = key; this.#barsHeld = held;
    return held;
  }

  /** The map legend's hook (HeatPane `positionsLegend`): the rows while dots are drawn, in the legend's `room`. */
  legend(ctx: CanvasRenderingContext2D, room: number): LegendBlock | null {
    if (!this.drawn || !this.sets().length) return null;
    return positionsLegend(ctx, { room, palette: this.#palette, group: this.prefs.value.group, minUsd: this.prefs.value.minUsd });
  }

  /** The map's hook (HeatPane `positionsLayer`): the dots of the chosen traders, before the candles, and what the view needs asked for. */
  paintOnMap(ctx: CanvasRenderingContext2D, view: Bounds, pw: number, ph: number, dpr: number): void {
    if (!this.drawn) return;
    // The graphics card's program is built beside the page while the files come (gl-build.ts): asked now, it is ready by the first picture.
    this.layer.prepare();
    this.source.want(view.t0, view.t1);
    const sets = this.sets();
    if (!sets.length) return;
    this.layer.paint(ctx, { view, pw, ph, palette: this.#palette, dpr, sets, group: this.prefs.value.group, version: `${this.source.version}|${this.prefs.value.minUsd}`, active: this.#pick ? null : this.#active });
  }
  /** The dot drawn under (`x`, `y`) of the plot, or null. */
  dotAt(x: number, y: number, view: Bounds, pw: number, ph: number, touch: boolean): DotHit | null {
    return this.drawn ? dotAt(this.sets(), { t0: view.t0, t1: view.t1, p0: view.p0, p1: view.p1, pw, ph }, this.prefs.value.group, x, y, touch ? 8 : 1) : null;
  }
  /**
   * The map's pointer hook (HeatPane `positionsHover`): the dot under (`x`, `y`) as its box and its line, drawn on the pointer's layer; null where
   * there is none. `moving`: the line is still running, so the layer is to be drawn again.
   */
  hover(x: number, y: number, view: Bounds, pw: number, ph: number, touch: boolean): { lines: InfoLine[]; edge: string; y: number; r: number; over: boolean; moving: boolean; paint(ctx: CanvasRenderingContext2D): void } | null {
    const hit = this.dotAt(x, y, view, pw, ph, touch);
    if (!hit) { this.#run.off(); return null; }
    const p = this.#palette, at = this.priceAt(hit.dots.anchor.asOf), still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ms = this.#run.on(hit, performance.now()), end = { x: (hit.dots.anchor.asOf - view.t0) / (view.t1 - view.t0) * pw, y: at === null ? null : (view.p1 - at) / (view.p1 - view.p0) * ph };
    return {
      lines: dotLines(hit, at), edge: hit.dots.side[hit.i]! > 0 ? p.bid : p.ask, y: hit.y, r: hit.r, over: end.y === null || end.y >= hit.y, moving: !still && ms < RUN_WAIT_MS + RUN_MS,
      paint: ctx => { paintDotRun(ctx, hit, end, runAt(ms, still), pw, ph, p); },
    };
  }
  /** The map's other hook (HeatPane `positionsOver`): what the Range panel lights and the averages it draws, over everything else on the plot. */
  paintOver(ctx: CanvasRenderingContext2D, view: Bounds, pw: number, ph: number, dpr: number, foot = ph): void {
    if (this.#strip) paintGroupStrip(ctx, this.#strip, view, pw, foot, this.#palette);
    if (!this.drawn || (!this.#pick && !this.#averages)) return;
    const sets = this.sets();
    if (!sets.length) return;
    if (this.#pick) this.layer.spot(ctx, { view, pw, ph, palette: this.#palette, dpr, sets, pick: this.#pick });
    if (this.#averages) paintAverages(ctx, this.#averages, view, pw, ph, this.#palette);
  }
}
