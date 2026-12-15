/**
 * The Depth pane's bands (`state.depthBands`): nested distances from the price, each band holding every one inside it, drawn as layers from the
 * strongest colour at the centre to the lightest outside. A preset or the person's own list; kept apart from the pane so the store and the tests
 * read it without the pane's weight.
 *
 * Each source has presets of its own (`SOURCE_PRESETS`). The order book's double from one band to the next (Balanced is ±0.31 % to ±5 %, Near
 * ±0.125 % to ±2 %, Wide ±1.25 % to ±20 %). On the recorded BTC book of 25 venues (2026-11-05) the ±0.31 % band was about a third of the ±5 % one,
 * so on a linear scale every layer has room; Detail (a square-root scale) gives a thin inner band more where one venue alone, or a thin coin,
 * leaves it a sliver.
 *
 * The liquidation levels' have six bands each (Karl, 2026-12-03: "I want these values to be the default for the liq depth map, and add a few
 * other ones that use all 6 levels"), every one on a bucket of the levels' history (multiples of 1/32 % to ±5 %, of 5/16 % on to ±25 %, the
 * last recorded: liq-history.ts). Standard, Karl's ±1, 5, 10, 15, 20, 25 %, is their default; the others were chosen with Neon from where the
 * money sat over five days (2026-11-26 to 12-03, the median within ±1 % $12M, ±5 % $151M, ±10 % $400M, ±25 % $943M): Narrow opens up ±1 % to
 * ±5 %, which Standard holds in one band; Medium splits ±5 % to ±10 %, the densest stretch; Log doubles from ±1.25 % to ±20 % (the order book's
 * Wide) and adds the recorded ±25 %. Log is the one whose six bands are all buckets of the 4-hour history that views wider than 120 days read
 * (`ROLLUP_EDGES` in the tests): there Standard lacks ±15 %, Medium ±3 and ±7.5 %, Narrow ±1.5, ±3 and ±4 %, each left out and said so.
 */
/**
 * The lens's kinds (Karl, 2026-11-23: Log curve at 0.1 by default): `log` heights on a logarithmic curve of the money, `width` each band's ring by
 * its money per width of price, `even` each ring as tall at its busiest in view (panes/depth-lens.ts).
 */
export const LENS_KINDS = ['log', 'width', 'even'] as const;
export type LensKind = (typeof LENS_KINDS)[number];
/** The lens's strongest setting. */
export const LENS_MAX = 2;

/** Every preset of both sources (`SOURCE_PRESETS` says whose), and Custom, the person's own. */
export const DEPTH_PRESETS = ['near', 'balanced', 'wide', 'narrow', 'medium', 'standard', 'log', 'custom'] as const;
export type DepthPreset = (typeof DEPTH_PRESETS)[number];
export const PRESET_BANDS: Readonly<Record<Exclude<DepthPreset, 'custom'>, readonly number[]>> = {
  near: [0.00125, 0.0025, 0.005, 0.01, 0.02],
  balanced: [0.003125, 0.00625, 0.0125, 0.025, 0.05],
  wide: [0.0125, 0.025, 0.05, 0.1, 0.2],
  narrow: [0.01, 0.015, 0.02, 0.03, 0.04, 0.05],
  medium: [0.01, 0.02, 0.03, 0.05, 0.075, 0.1],
  standard: [0.01, 0.05, 0.1, 0.15, 0.2, 0.25],
  log: [0.0125, 0.025, 0.05, 0.1, 0.2, 0.25],
};
/** At most this many bands, each from 0.05 % to 50 % of the price. */
export const MAX_BANDS = 6, MIN_BAND = 0.0005, MAX_BAND = 0.5;

export interface DepthSettings {
  preset: DepthPreset;
  /** The person's own bands (fractions, ascending), used with the Custom preset and kept while another preset is picked. */
  custom: number[];
  /** Linear: heights in proportion to the money. Detail: the square root of it, so a thin inner band shows; the figures stay in money. */
  scale: 'linear' | 'detail';
  // The units are the page's (units.ts, issue 9): the pane's own Units choice is gone, and a save's or a layout's `units` is ignored (store.ts
  // reads a save that chose the coin here as the page's coin). In coins each price bin's dollars are over its own price, never today's price
  // over old totals.
  /** The table of the bands' figures at the right of the pane. */
  table: boolean;
  /** The lens (panes/depth-lens.ts): the bands near the price drawn larger than the far ones; the figures stay the money. */
  lens: boolean;
  /** How the lens magnifies (`LENS_KINDS`), and how strongly, from 0 to `LENS_MAX`. */
  lensKind: LensKind;
  lensStrength: number;
  /** One band brought forward: drawn alone with the bands inside it, at its own scale, and the band Highlights judge. Null: all of them. */
  focus: number | null;
}

export const DEPTH_DEFAULT: DepthSettings = { preset: 'balanced', custom: [0.0025, 0.005, 0.01, 0.02, 0.05], scale: 'linear', table: true, lens: true, lensKind: 'log', lensStrength: 0.1, focus: null };

/** What the Depth pane adds up: the order book's resting orders, or the liquidation levels of Hyperliquid's BTC positions (liq-history.ts). */
export type DepthSource = 'book' | 'liq';
/**
 * The Liquidation levels view's own bands. Liquidation levels sit further from the price than resting orders (2026-11-01, two snapshots: nothing
 * within ±0.31 %, about $11M within ±1.25 %, $170M within ±5 %, $730M within ±20 %), so Wide was their default until 2026-12-03, when Standard,
 * six bands to ±25 %, took its place. Every save wrote its bands down, chosen or not, so a returning visitor keeps Wide (no revision: store.ts).
 */
export const LIQ_DEFAULT: DepthSettings = { ...DEPTH_DEFAULT, preset: 'standard', custom: [...PRESET_BANDS.standard] };

/** Each source's presets, as its Bands menu lists them: the order book's by reach; the levels' by reach, Standard (their default) before Log. */
export const SOURCE_PRESETS: Readonly<Record<DepthSource, readonly DepthPreset[]>> = {
  book: ['near', 'balanced', 'wide', 'custom'],
  liq: ['narrow', 'medium', 'standard', 'log', 'custom'],
};
/** The order book's presets, which the levels offered until 2026-12-03: a save of the levels may still hold one, and it is drawn as it was. */
const LIQ_LEGACY: readonly DepthPreset[] = ['near', 'balanced', 'wide'];

/** The presets a save of `source`'s bands may hold: its own, and for the levels the order book's they offered before (`LIQ_LEGACY`). */
export function presetReadable(source: DepthSource, preset: unknown): preset is DepthPreset {
  return (SOURCE_PRESETS[source] as readonly unknown[]).includes(preset) || (source === 'liq' && (LIQ_LEGACY as readonly unknown[]).includes(preset));
}

/**
 * The Bands menu of `source` with `current` chosen, in order: its presets, a preset of the levels' from before 2026-12-03 among them by reach
 * while it is the one chosen (so the menu shows what is drawn, and it goes once another is picked), then Custom.
 */
export function presetMenu(source: DepthSource, current: DepthPreset): DepthPreset[] {
  const own = SOURCE_PRESETS[source].filter((p): p is Exclude<DepthPreset, 'custom'> => p !== 'custom');
  if (current !== 'custom' && !own.includes(current) && presetReadable(source, current)) {
    const reach = (p: Exclude<DepthPreset, 'custom'>): number => PRESET_BANDS[p][PRESET_BANDS[p].length - 1]!;
    const at = own.findIndex(p => reach(p) > reach(current));
    own.splice(at < 0 ? own.length : at, 0, current);
  }
  return [...own, 'custom'];
}

/** A list of bands as fractions: finite, within MIN_BAND..MAX_BAND, ascending without repeats, one to MAX_BANDS of them; otherwise null. */
export function cleanBands(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_BANDS) return null;
  const out: number[] = [];
  for (const value of raw) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < MIN_BAND || value > MAX_BAND) return null;
    if (out.length && value <= out[out.length - 1]! * (1 + 1e-9)) return null;
    out.push(value);
  }
  return out;
}

/**
 * The settings of `source`'s bands in a save or a layout, field by field: anything missing or not one of the choices gets its default
 * (`fallback`'s), a preset of the other source too (`presetReadable`). A page from before 2026-12-03 reads a levels preset it does not know
 * (Standard) as its own default, Wide, and a sixth band brought forward as none.
 */
export function readDepthSettings(raw: unknown, source: DepthSource = 'book', fallback: DepthSettings = source === 'liq' ? LIQ_DEFAULT : DEPTH_DEFAULT): DepthSettings {
  const o = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const custom = cleanBands(o.custom) ?? [...fallback.custom];
  const preset = presetReadable(source, o.preset) ? o.preset : fallback.preset;
  const count = preset === 'custom' ? custom.length : PRESET_BANDS[preset].length;
  const focus = typeof o.focus === 'number' && Number.isInteger(o.focus) && o.focus >= 0 && o.focus < count ? o.focus : null;
  return {
    preset, custom, focus,
    scale: o.scale === 'detail' ? 'detail' : 'linear',
    table: typeof o.table === 'boolean' ? o.table : fallback.table,
    lens: typeof o.lens === 'boolean' ? o.lens : fallback.lens,
    lensKind: (LENS_KINDS as readonly unknown[]).includes(o.lensKind) ? o.lensKind as LensKind : fallback.lensKind,
    lensStrength: typeof o.lensStrength === 'number' && o.lensStrength >= 0 && o.lensStrength <= LENS_MAX ? o.lensStrength : fallback.lensStrength,
  };
}

/** The bands the pane draws (fractions, ascending). */
export function bandsOf(s: Pick<DepthSettings, 'preset' | 'custom'>): readonly number[] {
  return s.preset === 'custom' ? s.custom : PRESET_BANDS[s.preset];
}

/** The band Highlights judge and the header reads: the band brought forward, else the widest. */
export function watchedBand(s: DepthSettings): number {
  const count = bandsOf(s).length;
  return s.focus !== null && s.focus < count ? s.focus : count - 1;
}

/** A band as the pane writes it, without the ±: two significant figures under 1 % (0.31, 0.63, 0.13), else up to two decimals (1.25, 2.5, 5). */
export function bandText(r: number): string {
  const pct = r * 100;
  return String(pct < 1 ? Number(pct.toPrecision(2)) : Number(pct.toFixed(2)));
}

/** A band as the editor writes it, so it reads back exactly (0.3125, not the label's 0.31): the percentage without float noise. */
export function bandEditText(r: number): string {
  return String(Number((r * 100).toPrecision(12)));
}

/**
 * Bands typed as percentages ("0.25, 0.5, 1, 2, 5", spaces, commas or semicolons between them, a % allowed) into fractions, sorted; or a reason
 * it cannot be used.
 */
export function parseBands(text: string): { bands: number[] } | { error: 'empty' | 'number' | 'range' | 'count' | 'repeat' } {
  const parts = text.split(/[\s,;]+/).map(p => p.replace(/%$/, '')).filter(p => p !== '');
  if (!parts.length) return { error: 'empty' };
  const values: number[] = [];
  for (const p of parts) {
    if (!/^\d*\.?\d+$/.test(p)) return { error: 'number' };
    const value = Number(p) / 100;
    if (!(value >= MIN_BAND && value <= MAX_BAND)) return { error: 'range' };
    values.push(value);
  }
  if (values.length > MAX_BANDS) return { error: 'count' };
  values.sort((a, b) => a - b);
  for (let i = 1; i < values.length; i++) if (values[i]! <= values[i - 1]! * (1 + 1e-9)) return { error: 'repeat' };
  return { bands: values };
}
