/**
 * The Levels control's Scales section (Karl, 2026-12-09: "different math options ... for advanced users"; the choices and their names
 * settled with Astra and Neon over two rounds): how the levels' dollars become length and shade, folded under one row that says what is
 * chosen. Three choices, each a row of buttons, a small picture that moves from the old look to the new when one is pressed (at once with
 * reduced motion), and the chosen one's line under it:
 *
 * - Bar length: Steady (the default: liq-math.ts `steadyScale`) or Fit view (`fitScale`); its picture's top row, over a dashed edge, is a row
 *   off screen, which Steady counts and Fit view does not;
 * - Lane shading: Balanced (the default: `laneHeat`), Steps (`stepStrength`) or Local (`localStrengths`); Find gaps, a brighter Balanced,
 *   was retired the day it shipped (saved, it reads as Steps);
 * - Take-profit curve: Own scale (the default) or Same scale, while they stand beside liquidations or stops.
 *
 * The pictures are drawn from fixed sample rows through the same rules the map uses, so they look the same whatever the levels hold, while
 * those load too. Every choice is free, with Plus or without.
 */
import { el } from './dom.ts';
import { t, tc } from './i18n.ts';
import { laneHeat, localStrengths, positiveMedian, RULER_SHARE, stepStrength, type LaneShading } from './liq-math.ts';
import type { LiqLevelSettings } from './liq-url.ts';
import type { LiqChoice } from './liq-view.ts';

/** The three choices, each its saved field and its values (the first the default, saved as absent). */
export type LookChoice = 'bars' | 'lanes' | 'takes';
const FIELD = { bars: 'barLength', lanes: 'laneShading', takes: 'takesScale' } as const satisfies Record<LookChoice, keyof LiqLevelSettings>;
const VALUES = { bars: ['steady', 'fit'], lanes: ['balanced', 'steps', 'local'], takes: ['own', 'same'] } as const satisfies Record<LookChoice, readonly string[]>;
/** A value of a choice: `steady` or `fit`; `balanced`, `steps` or `local`; `own` or `same`. */
export type LookValue = (typeof VALUES)[LookChoice][number];

/** A choice's values, the default first. */
export const lookValues = (choice: LookChoice): readonly LookValue[] => VALUES[choice];
/** The value a choice is at: the saved one where it is one of the choice's, else the default. */
export function lookValue(s: Partial<LiqChoice>, choice: LookChoice): LookValue {
  const saved = s[FIELD[choice]], values: readonly LookValue[] = VALUES[choice];
  return values.find(v => v === saved) ?? values[0]!;
}
/** The change a press writes: the value, or absent for the default. */
export const lookChange = (choice: LookChoice, value: LookValue): Partial<LiqLevelSettings> => ({ [FIELD[choice]]: value === VALUES[choice][0] ? undefined : value });

/** A value's name and the line that says what it gives; `lookTitle` names the choice. */
export const lookTitle = (choice: LookChoice): string => choice === 'bars' ? t('Bar length') : choice === 'lanes' ? t('Lane shading') : t('Take-profit curve');
export function lookWords(value: LookValue): { name: string; hint: string } {
  switch (value) {
    case 'fit': return { name: t('Fit view'), hint: t('The largest row on screen sets the scale, so zoomed in the bars use the room. Bars change as rows come into view.') };
    case 'steady': return { name: t('Steady'), hint: t('The largest row on screen or near it sets the scale, so the bars keep their length as you move the chart.') };
    case 'balanced': return { name: t('Balanced'), hint: t('Large amounts stand out; small ones stay faint, and the smallest are not drawn.') };
    case 'steps': return { name: t('Steps'), hint: t('Six shades, each three times the dollars of the one before, counted from the ordinary row on screen: a shade means the same at every zoom.') };
    case 'local': return { name: tc('Local', 'lane shading'), hint: t('Each row against the rows around it: a level lights where it stands above its neighbours, however large they all are.') };
    case 'same': return { name: t('Same scale'), hint: t('Take profits on the levels\' scale, so you see where they outweigh the liquidations and stops.') };
    case 'own': return { name: t('Own scale'), hint: t('Take profits stretched to the column\'s width, to see where they gather.') };
  }
}

/** The folded row's words: what each choice shown is set to. */
export const lookSummary = (s: Partial<LiqChoice>, shown: readonly LookChoice[]): string => shown.map(choice => lookWords(lookValue(s, choice)).name).join(' · ');

/** The bars' sample: a row just out of view, larger than any in it, then four rows in view (dollars). */
export const BAR_SAMPLE = { out: 18, in: [12, 7, 4, 1] } as const;
/**
 * Each sample bar's length as a share of the width under a bar length: Steady counts the row out of view (it is near), Fit view only the rows
 * in view; the row out of view is drawn faint under Fit view, which does not count it, and never longer than the width.
 */
export function barSample(fit: boolean): { out: number; in: number[] } {
  const ruler = (fit ? Math.max(...BAR_SAMPLE.in) : Math.max(BAR_SAMPLE.out, ...BAR_SAMPLE.in)) / RULER_SHARE;
  return { out: Math.min(1, BAR_SAMPLE.out / ruler), in: BAR_SAMPLE.in.map(v => v / ruler) };
}
/**
 * The lanes' sample, a lane of 24 rows 0.12 % of the price apart (dollars, the price falling from left to right): a stretch of ordinary rows
 * with one large row among them, a block of rows all large, then small rows, some under the floor, and an empty one. Balanced lights the large
 * block, Steps grades every row by its multiple of the median, Local lights only the row that stands above its neighbours.
 */
export const LANE_SAMPLE = [2.2e6, 2.6e6, 2.0e6, 2.4e7, 2.8e6, 2.3e6, 2.5e6, 2.1e6, 1.1e7, 9.5e6, 1.3e7, 1.0e7, 1.4e7, 1.2e7, 9.0e6, 1.05e7,
  6e5, 3e5, 8e5, 2e5, 0, 7e5, 4e5, 2.5e5] as const;
/** Where the sample rows stand: 0.12 % of the price apart, so Local finds four neighbours either side of each. */
export const LANE_SAMPLE_AT = LANE_SAMPLE.map((_, i) => 100_000 * (1 - 0.0012 * i));
/** Each sample cell's strength under a shading, by the map's own rules (Local with each row's neighbours). */
export function laneSample(shading: LaneShading): number[] {
  const med = positiveMedian(LANE_SAMPLE);
  if (shading === 'steps') return LANE_SAMPLE.map(v => stepStrength(v, med));
  if (shading === 'local') return Array.from(localStrengths(LANE_SAMPLE.map((v, i) => ({ p: LANE_SAMPLE_AT[i]!, long: v, short: 0 })), med).long);
  const heat = laneHeat(LANE_SAMPLE, Math.max(...LANE_SAMPLE));
  return LANE_SAMPLE.map(v => heat(v));
}
/** The take profits' sample: the levels' curve and theirs, a quarter of it, each a share of the width under a take-profit scale (own, or the levels'). */
export function takeSample(same: boolean): { levels: number; takes: number } {
  return { levels: 0.9, takes: same ? 0.9 * 0.27 : 0.94 };
}

export interface LookSection { root: HTMLElement; sync(s: LiqChoice, shown: readonly LookChoice[]): void }

/** Whether the section is unfolded: kept for the page's life, so a reopened control shows it as it was left. */
let unfolded = false;

/**
 * The Scales section: `set` writes a change to the levels' setting (the control's own `set`); `open`, opened for it (unfolded at once);
 * `guide`, where its "More in the guide" goes (the guide's own section, "Scales: how the levels are drawn").
 */
export function createLookSection(set: (change: Partial<LiqLevelSettings>) => void, idBase: string, open = false, guide?: () => void): LookSection {
  if (open) unfolded = true;
  const bodyId = `${idBase}-look`;
  const sum = el('span', { class: 'lv-fold-sum' });
  // A button that looks like one (Karl, 2026-12-09: "more visible and more appealing"; Astra and Neon): a bordered card the pop-up's width, a
  // ruler at its left, its name over what is chosen, the chevron in a key of its own at its right; the same box folded and unfolded.
  const icon = el('span', { class: 'lv-fold-icon', ariaHidden: 'true' }, el('i'), el('i'), el('i'));
  const head = el('button', { type: 'button', class: 'lv-fold' }, icon, el('span', { class: 'lv-fold-text' }, el('span', { class: 'lv-fold-name', textContent: t('Scales') }), sum),
    el('span', { class: 'lv-fold-mark', ariaHidden: 'true' }));
  head.setAttribute('aria-controls', bodyId);
  const body = el('div', { class: 'lv-look', id: bodyId });
  const rows = new Map<LookChoice, { row: HTMLElement; pic: HTMLElement; buttons: HTMLButtonElement[]; hint: HTMLElement; paint: (value: LookValue) => void }>();
  let held: LiqChoice | null = null, shownNow: readonly LookChoice[] = [];
  const timers: number[] = [];
  for (const choice of ['bars', 'lanes', 'takes'] as const) {
    const titleId = `${bodyId}-${choice}`;
    const seg = el('div', { class: 'lv-seg', role: 'radiogroup' });
    seg.setAttribute('aria-labelledby', titleId);
    const values = lookValues(choice);
    // A radio group: the arrow keys move the choice along it, round at either end (one tab stop).
    const buttons = values.map((value, i) => {
      const b = el('button', { type: 'button', class: 'lv-radio', role: 'radio', textContent: lookWords(value).name });
      b.dataset.look = `${choice}-${value}`; b.dataset.focus = `lv-look-${choice}-${i}`;
      b.addEventListener('click', () => set(lookChange(choice, value)));
      b.addEventListener('keydown', e => {
        const by = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0;
        if (!by) return;
        e.preventDefault();
        const next = (i + by + values.length) % values.length;
        set(lookChange(choice, values[next]!)); buttons[next]!.focus();
      });
      seg.append(b);
      return b;
    });
    const { pic, paint } = picture(choice);
    const hint = el('p', { class: 'lv-hint lv-look-hint' });
    const row = el('div', { class: 'lv-look-row' }, el('p', { class: 'lv-sub', id: titleId, textContent: lookTitle(choice) }), seg, pic, hint);
    row.dataset.look = choice;
    body.append(row);
    rows.set(choice, { row, pic, buttons, hint, paint });
  }
  if (guide) body.append(el('button', { type: 'button', class: 'more lv-look-more', textContent: t('More in the guide →'), onclick: guide }));
  const root = el('div', { class: 'lv-sec lv-look-sec' }, head, body);
  const fold = (open: boolean): void => {
    unfolded = open; body.hidden = !open; head.setAttribute('aria-expanded', String(open)); head.classList.toggle('unfolded', open);
  };
  // Unfolded by a press, each picture shows another value for a moment (the next one along) and moves to the one chosen, one after another,
  // so what a choice changes is seen before it is read; with reduced motion they stand as chosen.
  const demo = (): void => {
    for (const id of timers.splice(0)) window.clearTimeout(id);
    if (!held || reducedMotion()) return;
    shownNow.forEach((choice, i) => {
      const r = rows.get(choice);
      if (!r || !held) return;
      const values = lookValues(choice), at = values.indexOf(lookValue(held, choice));
      r.pic.classList.add('jump'); r.paint(values[(at + 1) % values.length]!); void r.pic.offsetWidth; r.pic.classList.remove('jump');
      timers.push(window.setTimeout(() => { if (held) r.paint(lookValue(held, choice)); }, 420 + i * 260));
    });
  };
  // Unfolded at the foot of a short window, the section is scrolled into sight first, so its pictures move where they are seen.
  head.addEventListener('click', () => {
    fold(!unfolded);
    if (!unfolded) return;
    root.scrollIntoView?.({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
    demo();
  });
  fold(unfolded);
  return {
    root,
    sync(s, shown) {
      held = s; shownNow = shown;
      root.hidden = shown.length === 0;
      const said = lookSummary(s, shown);
      if (sum.textContent !== said) sum.textContent = said;
      for (const [choice, r] of rows) {
        const show = shown.includes(choice), value = lookValue(s, choice), values = lookValues(choice);
        r.row.hidden = !show;
        r.buttons.forEach((b, i) => { const chosen = values[i] === value; b.classList.toggle('sel', chosen); b.setAttribute('aria-checked', String(chosen)); b.tabIndex = chosen ? 0 : -1; });
        const hint = lookWords(value).hint;
        if (r.hint.textContent !== hint) r.hint.textContent = hint;
        r.paint(value);
      }
    },
  };
}

/**
 * A choice's picture: bars of a sample with a row out of view above a dashed edge (bar length), a lane of sample cells (shading), or the
 * levels' curve over the take profits' (take profits), each moved to the value chosen by `paint`. The stylesheet moves them (a width or an
 * opacity transition), so a press shows the old look becoming the new; with reduced motion they are set at once.
 */
function picture(choice: LookChoice): { pic: HTMLElement; paint: (value: LookValue) => void } {
  const pic = el('div', { class: `lv-pic lv-pic-${choice}`, ariaHidden: 'true' });
  if (choice === 'bars') {
    const out = el('i', { class: 'lv-pic-bar lv-pic-out' }), bars = BAR_SAMPLE.in.map(() => el('i', { class: 'lv-pic-bar' }));
    pic.append(el('span', { class: 'lv-pic-beyond' }, el('span', { class: 'lv-pic-note', textContent: t('Off screen') }), el('span', { class: 'lv-pic-row' }, out)), el('span', { class: 'lv-pic-view' }, ...bars.map(b => el('span', { class: 'lv-pic-row' }, b))));
    return { pic, paint: value => { const fit = value === 'fit', w = barSample(fit); out.style.width = pct(w.out); out.classList.toggle('faint', fit); bars.forEach((b, i) => { b.style.width = pct(w.in[i]!); }); } };
  }
  if (choice === 'lanes') {
    const cells = LANE_SAMPLE.map(v => el('i', { class: v > 0 ? 'lv-pic-cell' : 'lv-pic-cell empty' }));
    pic.append(...cells);
    const shadingOf = (value: LookValue): LaneShading => value === 'steps' || value === 'local' ? value : 'balanced';
    return { pic, paint: value => { laneSample(shadingOf(value)).forEach((a, i) => { cells[i]!.style.opacity = a.toFixed(3); }); } };
  }
  // The take profits: two running totals from the price (at the top) outward, as the column draws them, the levels' filled and solid, the take
  // profits' dashed with two bumps; under Same scale the dashed one is squeezed toward the edge, where its bumps are hard to see.
  const s = svg('svg', { viewBox: `0 0 100 ${TAKE_ROWS * TAKE_ROW}`, preserveAspectRatio: 'none', class: 'lv-pic-svg' });
  const levelsPath = stairs(TAKE_LEVELS), area = `${levelsPath}H0Z`;
  const tg = svg('g', { class: 'lv-pic-tpg' });
  tg.append(svg('path', { d: stairs(TAKE_TAKES), class: 'lv-pic-tpline' }));
  s.append(svg('path', { d: area, class: 'lv-pic-area' }), svg('path', { d: levelsPath, class: 'lv-pic-lvline' }), tg);
  pic.append(s);
  return { pic, paint: value => { const w = takeSample(value === 'same'); tg.style.transform = `scaleX(${(w.takes / TAKE_TAKES[TAKE_TAKES.length - 1]!).toFixed(4)})`; } };
}

/** The take profits' picture: eight rows from the price out, the running totals at each row's edge (shares of the width, the levels' at 0.9). */
const TAKE_ROWS = 8, TAKE_ROW = 5.5;
const TAKE_LEVELS = [0, 0.1, 0.16, 0.34, 0.42, 0.58, 0.66, 0.8, 0.9] as const;
const TAKE_TAKES = [0, 0, 0.06, 0.06, 0.48, 0.52, 0.54, 0.94, 0.94] as const;
/** A running total as the column draws it: each row's amount a step across at the row's top, then down the row. */
const stairs = (at: readonly number[]): string => `M0 0${at.slice(1).map((x, r) => `H${(x * 100).toFixed(1)}V${((r + 1) * TAKE_ROW).toFixed(1)}`).join('')}`;
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>): SVGElementTagNameMap[K] => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
};

const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const pct = (share: number): string => `${(Math.max(0, Math.min(1, share)) * 100).toFixed(1)}%`;
