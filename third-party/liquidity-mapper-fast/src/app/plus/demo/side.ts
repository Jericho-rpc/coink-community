/**
 * The phone sheet's picture of trader groups side by side (Karl, 2026-12-07: the Liq tab's four views "in the pop-up instead with an
 * animation"): the Liq tab's ladder with made-up numbers, one column that becomes two and then three, once, and stays; and the four views as
 * keys under it, which show theirs at once (a press ends the showing). Every column on one scale, the bars from the right, as the tab draws
 * them. The columns move by CSS alone and only when the view changes; with reduced motion, and from its second opening, it starts on all three.
 * Nothing is fetched, and the page's own settings are never read or written.
 */
import { t } from '../../i18n.ts';
import { SIDE_VIEWS, sideModel, type SideModel, type SideView } from './side-model.ts';
import { add, sv } from './svg.ts';

/** When the second and the third column come (ms after the sheet has). */
export const SIDE_STEPS: readonly (readonly [number, SideView])[] = [[500, 'groups'], [1600, 'cohorts']];
const W = 100, H = 174, f1 = (v: number): string => v.toFixed(1);
let shown = false;
/** For tests: as in a page that has not shown it yet. */
export const sideAgain = (): void => { shown = false; };

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text) e.textContent = text;
  return e;
};

/** A column of the ladder: the rows' bars from the right over their bands, and the running totals from the price outwards. */
function column(s: SVGSVGElement, rows: SideModel['groups'][number]['rows'], m: SideModel): void {
  for (const up of [true, false]) {
    const cls = up ? 'pd-b' : 'pd-a';
    let bars = '', bold = '', sum = 0, line = `M${W},${f1(m.price)}`;
    for (const r of rows) {
      if (r.up !== up) continue;
      const len = r.coins / m.row * W * 0.5, y = (r.y0 + r.y1) / 2, bar = r.coins > 0 ? `M${f1(W - len)},${f1(y - 1.4)}h${f1(len)}v2.8h${f1(-len)}z` : '';
      add(s, 'rect', { x: 0, y: f1(r.y0), width: W, height: f1(r.y1 - r.y0), class: `pd-side-band ${cls}`, 'fill-opacity': (0.22 * r.coins / m.row).toFixed(3) });
      if (r.marked) bold += bar; else bars += bar;
      sum += r.coins;
      line += `L${f1(W - sum / m.total * (W - 5))},${f1(y)}`;
    }
    add(s, 'path', { d: bars, class: `pd-side-bar ${cls}` });
    add(s, 'path', { d: bold, class: `pd-side-bar pd-side-bold ${cls}` });
    add(s, 'path', { d: line, class: `pd-side-cum ${cls}` });
  }
}

/** Put the picture and its keys in `host`; `destroy()` stops it and takes it out. `still` (reduced motion) starts on all three. */
export function mountSide(host: HTMLElement, opts: { still?: boolean } = {}): { destroy(): void } {
  const still = opts.still ?? matchMedia('(prefers-reduced-motion: reduce)').matches;
  const root = make('div', 'pd-side'), plot = make('div', 'pd-side-plot'), keys = make('div', 'pd-side-keys');
  const names = { all: t('Everyone'), profitable: t('+PnL'), losing: t('−PnL') } as const, m = sideModel(H);
  plot.setAttribute('role', 'img');
  keys.setAttribute('role', 'radiogroup'); keys.setAttribute('aria-label', t('Trader groups side by side'));
  const cols = m.groups.map(({ group, rows }) => {
    const col = make('div', 'pd-side-col'), svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    column(svg, rows, m);
    col.append(make('b', '', names[group]), svg);
    for (const r of rows) {
      if (!r.marked) continue;
      const mark = make('span', `pd-side-mark ${r.up ? 'pd-b' : 'pd-a'}`, `${r.coins} BTC`);
      mark.style.setProperty('--pd-at', ((r.y0 + r.y1) / 2 / H).toFixed(4));
      col.append(mark);
    }
    plot.append(col);
    return { group, col };
  });
  let timers: number[] = [];
  const stop = (): void => { for (const id of timers) window.clearTimeout(id); timers = []; };
  const buttons = SIDE_VIEWS.map(({ view, groups }) => {
    const b = make('button', 'pd-side-key', view === 'cohorts' ? t('All three') : groups.map(g => names[g]).join(' | '));
    b.type = 'button'; b.dataset.view = view;
    b.setAttribute('role', 'radio');
    b.addEventListener('click', () => { stop(); shown = true; show(view); });
    b.addEventListener('keydown', event => {
      const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
      if (!step) return;
      event.preventDefault();
      const next = buttons[(buttons.indexOf(b) + step + buttons.length) % buttons.length]!;
      stop(); shown = true; show(next.dataset.view as SideView); next.focus();
    });
    keys.append(b);
    return b;
  });
  const show = (view: SideView): void => {
    const groups = SIDE_VIEWS.find(v => v.view === view)?.groups ?? ['all'];
    plot.setAttribute('aria-label', groups.map(g => names[g]).join(' | '));
    for (const c of cols) c.col.classList.toggle('out', !groups.includes(c.group));
    buttons.forEach((b, i) => { const on = b.dataset.view === view; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); b.tabIndex = on || (view === 'all' && i === 0) ? 0 : -1; });
  };
  if (still || shown) show('cohorts');
  else {
    show('all');
    timers = SIDE_STEPS.map(([ms, view], i) => window.setTimeout(() => { if (i === SIDE_STEPS.length - 1) shown = true; show(view); }, ms));
  }
  root.append(plot, make('p', 'pd-vis-tag', t('Illustrative data')), keys);
  host.append(root);
  return { destroy() { stop(); root.remove(); } };
}
