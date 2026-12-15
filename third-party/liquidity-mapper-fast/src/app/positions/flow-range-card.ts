/**
 * The Market orders lanes in the Range panel: one element the pane's summary holds (live-lanes-words.ts `laneRangeLines` puts it after the title),
 * written again in place, never rebuilt, so a live selection's refresh every ten seconds keeps the pointer's row, a pin and the keyboard.
 *
 * - A row a lane: its name, what it bought and sold at market (the buy and the sell colour: what the orders did) and its net, signed and in the
 *   colour of its sign, with a bar from a zero line on one scale for every lane shown (the largest net reaches the end).
 * - Under them a fixed area for one lane, as tall for every lane: its bought and sold, each split into what opened and what closed positions
 *   (estimates, ≈) and what could not be told apart, with a bar for each side on one scale.
 * - Pointing at a row (or the keyboard on it) shows that lane there and lights its bars in the pane over the selection, the others faint; a press
 *   (Enter, Space) keeps it there (the pane lights only what is pointed at: the card can leave the panel without a word to it), a second press lets it go. Otherwise the lane shown alone in the pane, else Everyone.
 * - One motion: when a selection is made, the net bars grow from the zero line and the sides fill, together in 240 ms; never on a refresh, a
 *   pointer or a press, and none with reduced motion.
 */
import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { setTip } from '../tip.ts';
import { amount, signedAmount } from '../units.ts';
import { laneFigures, type FlowLane, type FlowSlot, type LaneFigures } from '../live-lanes.ts';

const put = (node: HTMLElement, text: string): void => { if (node.textContent !== text) node.textContent = text; };
const pct = (part: number, whole: number): string => whole > 0 && part > 0 ? `${Math.max(1, Math.min(99, Math.round(part / whole * 100)))}%` : part > 0 ? '100%' : '—';
const tone = (n: number): string => n > 0 ? 'buy' : n < 0 ? 'sell' : '';

interface Row { id: string; root: HTMLElement; name: HTMLElement; bought: HTMLElement; sold: HTMLElement; bar: HTMLElement; net: HTMLElement }
interface Part { root: HTMLElement; value: HTMLElement; share: HTMLElement; seg: HTMLElement }
interface Side { head: HTMLElement; total: HTMLElement; bar: HTMLElement; parts: Part[] }

export interface FlowRangeInput {
  /** What the selection's bars add up to, and the lanes as the pane draws them. */
  slot: FlowSlot;
  lanes: readonly FlowLane[];
  hidden: ReadonlySet<string>;
  /** The lane the pane shows alone, or null. */
  solo: string | null;
  coins: boolean;
  /** The selection's identity (its pane, start and end): a new one plays the motion; a draft never does. */
  key: string;
  draft: boolean;
  /** The line under the lanes ("Recorded 7 h · Labelled 82% of the volume"). */
  foot: string;
}

export class FlowRangeCard {
  readonly root = el('section', { class: 'mo-range' });
  readonly #head = el('div', { class: 'mo-row mo-head' });
  readonly #rows = el('div', { class: 'mo-rows', role: 'list' });
  readonly #detail = el('div', { class: 'mo-detail' });
  readonly #detailHead = el('div', { class: 'mo-detail-head' });
  readonly #foot = el('div', { class: 'mo-foot' });
  readonly #sides: Side[];
  #lanes: Row[] = [];
  #laneKey = '';
  #input: FlowRangeInput | null = null;
  #figs: LaneFigures[] = [];
  /** The row pointed at or focused (shown below and lit in the pane), and the row kept by a press. */
  #preview: string | null = null;
  #pinned: string | null = null;
  #played = '';
  /** The selection the card speaks for: another one lets a kept lane go. */
  #key = '';
  /** Called when the lane lit in the pane changes (the pane draws again). */
  onFocus: () => void = () => {};

  constructor() {
    this.#head.append(el('span', { class: 'mo-name', textContent: t('Market orders') }), el('span', { class: 'mo-num', textContent: t('Bought') }),
      el('span', { class: 'mo-num', textContent: t('Sold') }), el('span'), el('span', { class: 'mo-num', textContent: t('Net') }));
    this.#sides = [this.#side(t('Bought'), 'buy', [t('≈ Opened longs'), t('≈ Closed shorts'), t('Not known')]),
      this.#side(t('Sold'), 'sell', [t('≈ Opened shorts'), t('≈ Closed longs'), t('Not known')])];
    this.#detail.append(this.#detailHead, ...this.#sides.flatMap(s => [s.head, ...s.parts.map(p => p.root)]));
    this.root.append(this.#head, this.#rows, this.#detail, this.#foot);
    // How to use the rows, on the header above them: a tip on a row would cover the rows under it.
    setTip(this.#head, t('Point at a lane to read it below and light it in the pane; press to keep it below.'));
    this.root.addEventListener('pointerleave', () => this.#previewLane(null));
    this.root.addEventListener('focusout', e => { if (!this.root.contains(e.relatedTarget as Node | null)) this.#previewLane(null); });
  }

  /** The lane lit in the pane over the selection while a row is pointed at or focused; null otherwise, or once the card is off the page. */
  get lit(): string | null { return this.root.isConnected ? this.#preview : null; }

  update(input: FlowRangeInput): void {
    this.#input = input;
    // Taken off the page under the pointer (Esc, Show switched away), the card got no pointerleave: what was pointed at then is not now.
    if (!this.root.isConnected) this.#preview = null;
    if (input.key !== this.#key) { this.#key = input.key; this.#pinned = null; }
    const laneKey = input.lanes.map(l => `${l.id}:${l.name}:${l.muted ? 1 : 0}`).join('|');
    if (laneKey !== this.#laneKey) this.#build(input.lanes, laneKey);
    this.#figs = input.lanes.map(l => laneFigures(input.slot, l, input.coins));
    const shown = this.#figs.filter((_, i) => !input.hidden.has(input.lanes[i]!.id));
    const most = Math.max(0, ...shown.map(f => Math.abs(f.net)));
    input.lanes.forEach((lane, i) => {
      const row = this.#lanes[i]!, f = this.#figs[i]!, off = input.hidden.has(lane.id);
      row.root.classList.toggle('off', off);
      row.root.classList.toggle('pinned', this.#pinned === lane.id);
      row.root.setAttribute('aria-pressed', String(this.#pinned === lane.id));
      put(row.bought, amount(f.bought)); put(row.sold, amount(f.sold)); put(row.net, signedAmount(f.net));
      row.net.className = `mo-num mo-net ${tone(f.net)}${off || lane.muted ? ' soft' : ''}`;
      const share = most > 0 && !off ? Math.min(1, Math.abs(f.net) / most) : 0;
      row.bar.style.setProperty('--net', share.toFixed(3));
      row.bar.className = `mo-bar ${f.net > 0 ? 'up' : f.net < 0 ? 'down' : ''}${lane.muted ? ' muted' : ''}`;
    });
    put(this.#foot, input.foot);
    if (this.#pinned !== null && !input.lanes.some(l => l.id === this.#pinned)) this.#pinned = null;
    if (this.#preview !== null && !input.lanes.some(l => l.id === this.#preview)) this.#previewLane(null);
    this.#showDetail();
    // The motion: once a selection, when it is made (not a draft, nor its refreshes); while one is dragged the bars wait at the zero line.
    if (input.draft) { if (input.key !== this.#played) this.root.classList.remove('grown'); }
    else if (input.key !== this.#played) {
      this.#played = input.key;
      this.root.classList.remove('grown');
      const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduced) this.root.classList.add('grown');
      else {
        // Two frames on, so the bars are drawn at the zero line first; not if another selection has begun meanwhile.
        const key = input.key;
        requestAnimationFrame(() => requestAnimationFrame(() => { if (this.#played === key && !this.#input?.draft) this.root.classList.add('grown'); }));
      }
    }
  }

  #side(title: string, cls: string, names: string[]): Side {
    const total = el('span', { class: `mo-num ${cls}` }), bar = el('span', { class: `mo-stack ${cls}` });
    const head = el('div', { class: 'mo-side' }, el('span', { class: 'mo-side-name', textContent: title }), total, bar);
    const parts = names.map((name, i) => {
      const value = el('span', { class: 'mo-num' }), share = el('span', { class: 'mo-num mo-share' }), seg = el('i', { class: `p${i}` });
      bar.append(seg);
      const root = el('div', { class: `mo-part ${cls} p${i}` }, el('span', { class: 'mo-part-name', textContent: name }), value, share);
      root.addEventListener('pointerenter', () => bar.dataset.part = String(i));
      root.addEventListener('pointerleave', () => { delete bar.dataset.part; });
      return { root, value, share, seg };
    });
    return { head, total, bar, parts };
  }

  #build(lanes: readonly FlowLane[], key: string): void {
    this.#laneKey = key;
    this.#lanes = lanes.map((lane, i) => {
      const name = el('span', { class: 'mo-name', textContent: lane.name }), bought = el('span', { class: 'mo-num buy' }), sold = el('span', { class: 'mo-num sell' });
      const bar = el('span', { class: 'mo-bar' }, el('i')), net = el('span', { class: 'mo-num mo-net' });
      const root = el('div', { class: `mo-row mo-lane${lane.muted ? ' muted' : ''}${lane.muted && i > 0 && !lanes[i - 1]!.muted ? ' rule' : ''}`, role: 'button', tabIndex: 0 }, name, bought, sold, bar, net);
      root.addEventListener('pointerenter', () => this.#previewLane(lane.id));
      root.addEventListener('focus', () => this.#previewLane(lane.id));
      root.addEventListener('click', () => this.#press(lane.id));
      root.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.#press(lane.id); }
        else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const rows = this.#lanes, at = rows.findIndex(r => r.id === lane.id), next = rows[at + (e.key === 'ArrowDown' ? 1 : -1)];
          next?.root.focus();
        }
      });
      return { id: lane.id, root, name, bought, sold, bar, net };
    });
    this.#rows.replaceChildren(...this.#lanes.map(r => r.root));
  }

  #press(id: string): void {
    this.#pinned = this.#pinned === id ? null : id;
    for (const r of this.#lanes) { r.root.classList.toggle('pinned', r.id === this.#pinned); r.root.setAttribute('aria-pressed', String(r.id === this.#pinned)); }
    this.#showDetail();
  }

  #previewLane(id: string | null): void {
    if (this.#preview === id) return;
    this.#preview = id;
    this.#showDetail();
    this.onFocus();
  }

  /** The lane said below: the one pointed at, else the one kept, else the pane's lone lane, else Everyone. */
  #showDetail(): void {
    const input = this.#input;
    if (!input || !this.#figs.length) return;
    const lanes = input.lanes, find = (id: string | null): number => id === null ? -1 : lanes.findIndex(l => l.id === id);
    let i = find(this.#preview);
    if (i < 0) i = find(this.#pinned);
    if (i < 0) i = find(input.solo);
    if (i < 0) i = Math.max(0, find('all'));
    const lane = lanes[i]!, f = this.#figs[i]!, c = f.cell;
    const notes = [lane.name, this.#pinned === lane.id ? t('Pinned') : '', input.hidden.has(lane.id) ? t('Hidden') : ''].filter(Boolean);
    put(this.#detailHead, `${notes.join(' · ')} · ${t('Estimated opened and closed')}`);
    for (const r of this.#lanes) r.root.classList.toggle('shown', r.id === lane.id);
    // Each side's parts: opened, closed, not known; both bars on one scale, so a side that traded less is shorter.
    const sides = [[c[0], c[3], c[4]], [c[2], c[1], c[5]]] as const, totals = [f.bought, f.sold], most = Math.max(f.bought, f.sold);
    this.#sides.forEach((side, s) => {
      put(side.total, amount(totals[s]!));
      side.bar.style.setProperty('--side', (most > 0 ? totals[s]! / most : 0).toFixed(3));
      side.parts.forEach((p, k) => {
        const v = sides[s]![k]!;
        put(p.value, amount(v)); put(p.share, pct(v, totals[s]!));
        p.seg.style.flexGrow = String(Math.max(0, v));
        p.root.classList.toggle('none', !(v > 0));
      });
    });
  }
}
