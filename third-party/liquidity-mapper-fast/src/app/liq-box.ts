/**
 * What Liquidation levels' boxes and readings say, apart from where they are drawn (pure, tested in tests/app-liq-plus.test.mts): the stripe's
 * box for a row, the column's reading at the pointer, its Mirror box's parts and the phone Liq tab's finger. Every amount is in the page's
 * units (`dollars`: "$1.2M", or "13.2 BTC" in coins, app/units.ts), handed in so by the caller (in coins each bin over its own price:
 * liq-levels.ts `standingInCoins`, `rowInCoins`), and under each total of Liq + stops its two parts, which add up to the figure above them
 * as it is printed (`splitText` with that figure).
 */
import { INFO, type InfoLine } from './infobox.ts';
import { t, tn } from './i18n.ts';
import { distanceText } from './panes/ladder-info.ts';
import { binsIn, binsTotal, levelsInCoins, onTheWay, partsBetween, partsOnTheWay, partsSaid, rowInCoins, standingBelow, standingSaid, type LevelsKind, type LiqLevels, type LiqParts, type LiqProfile, type LiqRow, type LiqSet, type LiqStanding } from './liq-levels.ts';
import { countLabel, ordersAbsent, partsText, sideTitle, splitLabel, splitText, topLabel } from './liq-words.ts';
import { amount, inCoins } from './units.ts';

/** An amount as the boxes write it, in the page's units: "$1.2M", or "13.2 BTC" in coins (app/units.ts). */
export const dollars = (value: number): string => amount(value);

/**
 * Who sits at a liquidation level (one wallet holds one BTC position, so one liquidation level): one trader alone, or the largest wallet's
 * share and the rest of the crowd. Where the largest is not known (NaN, e.g. a subtracted cohort), the count alone. Share and remainder use
 * `basis` (the row's whole amount in the printed units); remainder is never negative. `share`: the largest one's share where it is worked out elsewhere (in coins, the dollars').
 */
export function liqWalletLines(wallets: number, top: number, basis: number, share: number = top / basis): InfoLine[] {
  if (wallets === 1) return [{ label: t('Wallets'), text: t('1 wallet holds all of it') }];
  if (wallets > 1 && Number.isFinite(top) && top > 0 && Number.isFinite(basis) && basis > 0) {
    const pct = Math.min(100, Math.round(share * 100));
    const rest = Math.max(0, basis - top);
    return [
      { label: t('Largest wallet'), text: `${dollars(top)} (${pct}%)` },
      { label: tn(wallets - 1, '{n} other wallet', '{n} other wallets'), text: dollars(rest) },
    ];
  }
  return [{ label: t('Wallets'), text: String(wallets) }];
}

/**
 * The stripe's box for a row under the pointer (`HeatPane.#liquidationLines` finds the row), for each side `shown` holds: what is at that
 * level (and how much of it still stands), how much is on the way there (the liquidation column's curve at the
 * level's far edge), how many positions or orders make it up and how big the largest is, and its two parts (isolated and cross margin;
 * whole-position orders and orders with their own size). Liq + stops (`parts`) gives both of its figures as their total and its two parts.
 * `whose` names the group of a lane that has one beside another group's (everyone beside the profitable traders, `stripePlan`), after each
 * side's title ("Long liquidations · Profitable"); null names none. `said`: the same row in the page's units (`rowInCoins` in coins), which
 * the amounts are written from, with `standing` and `parts` in those units too; the largest one's share of the level is the dollars'.
 */
export function stripeBoxLines(row: LiqRow, kind: LevelsKind, price: number, standing: LiqStanding | null, parts: LiqParts | null, shown: (side: 'long' | 'short') => boolean, whose: string | null = null, said: LiqRow = row): InfoLine[] {
  const lines: InfoLine[] = [];
  for (const side of ['long', 'short'] as const) {
    if (!shown(side)) continue;
    const share = row[side] > 0 ? row[`${side}Top`] / row[side] : 0, total = said[side], left = said[`${side}Left`], iso = said[`${side}Iso`], top = said[`${side}Top`];
    // In the colour it is drawn in: what sells in the falling colour, what buys in the rising one (take profits of shorts are buys).
    const sells = kind === 'takes' ? side === 'short' : side === 'long';
    lines.push({ text: whose ? `${sideTitle(kind, side)} · ${whose}` : sideTitle(kind, side), color: sells ? 'sell' : 'buy', bold: true, rule: true });
    // What still stands, said first wherever it prints differently from the whole (Sol's review, round 2: a level 0.4 % gone printed the whole
    // and its standing parts scaled back up to it); the split is of what still stands, so it adds up to the figure said first.
    const taken = dollars(left) !== dollars(total);
    lines.push({ label: t('At this level'), text: taken ? t('{left} of {total}', { left: dollars(left), total: dollars(total) }) : dollars(total), bold: true });
    if (parts) lines.push({ label: ' ', text: partsText(partsBetween(parts, side, row.p0, row.p1), left), color: 'muted' });
    // On the way there, everything that still stands between the price and this level.
    if (price > 0 && standing) {
      // To the edge price reaches last, so the level itself counts; the column's curve and its reading at the pointer use the same sum.
      const far = side === 'long' ? row.p0 : row.p1, way = onTheWay(standing, price, far), usdWay = way?.side === side ? way.usd : 0;
      lines.push({ label: t('If price gets here'), text: dollars(usdWay) });
      const split = parts && way?.side === side ? partsOnTheWay(parts, price, far) : null;
      if (split) lines.push({ label: ' ', text: partsText(split, usdWay), color: 'muted' });
    }
    if (kind === 'liq') {
      lines.push(...liqWalletLines(row[`${side}Wallets`], top, total, share));
    } else {
      lines.push({ label: countLabel(kind), text: String(row[`${side}Wallets`]) });
      if (top > 0) lines.push({ label: topLabel(kind), text: `${dollars(top)} (${Math.round(share * 100)}%)` });
    }
    if (!parts) lines.push({ label: splitLabel(kind), text: `${dollars(iso)} / ${dollars(total - iso)}` });
  }
  return lines;
}

/**
 * The stripe's box for a row of a lane drawn from a set of its own (a split's right lane: the stops of the chosen traders, or the profitable
 * traders' levels), as `stripeBoxLines` writes it from that set alone, its group named where `whose` gives one; where the set's stop and
 * take-profit orders are not on the server (the profitable traders'), it says so under them, never anything of everyone's in their place.
 */
export function setBoxLines(row: LiqRow, set: Pick<LiqSet, 'view' | 'levels' | 'standing' | 'partStandings' | 'ordersAbsent'> & Partial<Pick<LiqSet, 'taken'>>, price: number, shown: (side: 'long' | 'short') => boolean, whose: string | null = null): InfoLine[] {
  const kind = set.levels?.kind;
  if (!kind) return [];
  // In the page's units (app/units.ts): in coins the row, the standing and the parts each bin over its own price.
  const coins = inCoins(), standing = set.standing(), parts = kind === 'both' ? set.partStandings() : null;
  const said = coins && set.levels ? rowInCoins(set.levels, set.taken?.() ?? null, row) : row;
  const lines = stripeBoxLines(row, kind, price, standing ? standingSaid(standing, coins) : null, parts ? partsSaid(parts, coins) : null, shown, whose, said);
  return set.ordersAbsent() ? [...lines, { text: ordersAbsent(set.view.group), color: 'muted', wrap: true, rule: true }] : lines;
}

/**
 * The column's reading at `at` (`way`, what goes on the way there from `price`): the arrow, the distance and the amount (`full`), the arrow
 * and the amount where that does not fit (`short`), and for Liq + stops the total and its parts under them (`split`).
 */
export function readingTexts(way: { side: 'long' | 'short'; usd: number }, price: number, at: number, parts: LiqParts | null): { full: string; short: string; split: string | null } {
  const pct = Math.abs(at - price) / price * 100, arrow = way.side === 'long' ? '▼' : '▲', money = dollars(way.usd);
  const split = parts ? partsOnTheWay(parts, price, at) : null;
  return { full: `${arrow} ${pct < 1 ? pct.toFixed(2) : pct.toFixed(1)}% · ${money}`, short: `${arrow} ${money}`, split: split ? splitText(split, way.usd) : null };
}

/**
 * The column's Mirror box for Liq + stops: under each side's total (`below`, the longs from the price down `d`; `above`, the shorts as far up),
 * its two parts, adding up to that total as printed.
 */
export function mirrorSplits(parts: LiqParts, price: number, d: number, below: number, above: number): { long: string; short: string } {
  return { long: splitText(partsBetween(parts, 'long', price - d, price), below), short: splitText(partsBetween(parts, 'short', price, price + d), above) };
}

/** The least a finger's box says (`probeBoxLines`' `detail`). */
export const PROBE_LEAST = 3;
/**
 * How wide a line of a finger's box on the split ladder may run before it wraps, on a ladder `W` px wide: the ladder less the box's padding
 * and 2 px each side, between 120 and 300 px. The boxes' own 250 px made a 266 px box on a 320 px phone's 260 px ladder, and wrapped a group
 * title that fits a wider one.
 */
export const probeWrap = (W: number): number => Math.max(120, Math.min(300, W - 2 * INFO.pad - 4));
/**
 * What a finger reads at its price in one set: `probeBoxLines`' figures. `total`: the whole snapshot total of the row's bins (before price
 * took any of them), used as the basis for wallet shares and the remainder (falls back to `level` when absent). `takes`: the take profits on
 * the way there where they are shown beside the levels (above the price the sells that close longs, below the buys that close shorts), else null or absent.
 */
export interface ProbeFacts { kind: LevelsKind; side: 'long' | 'short'; at: number; price: number; way: number; other: number; level: number; total?: number; share?: number; lo: number; hi: number; positions: number; top: number; parts: LiqParts | null; takes?: number | null }

/**
 * Pure builder for the phone Liq tab's finger box (`LiqPane.#probeReading`): standing totals on the way, at the row and the same distance the
 * other way, plus the whole snapshot total (`total`) and wallet counts/largest of the row's bins in the requested units.
 */
export function phoneProbeFacts(
  s: LiqStanding,
  levels: LiqLevels,
  prof: LiqProfile,
  step: number,
  at: number,
  price: number,
  coins = inCoins(),
  heldParts: LiqParts | null = null,
  ts: LiqStanding | null = null,
): ProbeFacts {
  const side: 'long' | 'short' = at >= price ? 'short' : 'long', d = Math.abs(at - price);
  const cs = standingSaid(s, coins);
  const way = side === 'short' ? standingBelow(cs, 'short', at) - standingBelow(cs, 'short', price) : standingBelow(cs, 'long', price) - standingBelow(cs, 'long', at);
  const other = side === 'short' ? standingBelow(cs, 'long', price) - standingBelow(cs, 'long', price - d) : standingBelow(cs, 'short', price + d) - standingBelow(cs, 'short', price);
  const r = Math.floor(at / step) - prof.row0, a = (prof.row0 + r) * step;
  const level = r < 0 || r >= prof.long.length ? 0 : !coins ? (side === 'long' ? prof.long[r]! : prof.short[r]!) : Math.max(0, standingBelow(cs, side, a + step) - standingBelow(cs, side, a));
  const tcs = ts ? standingSaid(ts, coins) : null;
  const takes = tcs ? Math.max(0, side === 'short' ? standingBelow(tcs, 'short', at) - standingBelow(tcs, 'short', price) : standingBelow(tcs, 'long', price) - standingBelow(tcs, 'long', at)) : null;
  const said = coins ? levelsInCoins(levels) : levels;
  const { positions, top } = binsIn(levels, side, a, a + step, said);
  const total = binsTotal(levels, side, a, a + step, said);
  // In coins too, the largest one's share of the row is the dollars', as the stripe's box says it.
  const usd = coins ? binsTotal(levels, side, a, a + step) : total, share = usd > 0 ? (coins ? binsIn(levels, side, a, a + step).top : top) / usd : 0;
  const parts = heldParts ? partsSaid(heldParts, coins) : null;
  return { kind: levels.kind, side, at, price, way, other, level, total, share, lo: a, hi: a + step, positions, top, parts, takes };
}

/**
 * The phone Liq tab's box at a finger's price `at`: the side, the distance, what goes on the way there (`way`), what is at that level (`level`,
 * the row [lo, hi)), for Liq + stops each with its parts under it, how many and the largest, and the same distance the other way (`other`).
 * `whose` names the set's group after the title where the two halves of a split ladder are two groups ("Long liquidations · Profitable", as
 * the stripe's box says it), its last word, the dot and the group kept together where the title wraps. `detail` says less where a split
 * ladder is too short for both boxes (`probeDetail`): from 1 without the count, the largest and the other side; from 2 without the distance
 * too (the same in both boxes, and on the finger's tag); at 3 (`PROBE_LEAST`) without the level, keeping what goes on the way there. A total
 * of liquidations and stops keeps its two parts under it at every detail.
 */
/** Take profits on the way to a finger's price, with their share of the liquidations/stops on the same stretch ("1.14K BTC (12%)") so the
 * trader can judge at a glance whether resting TPs are thick enough to act as a brake against a cascade (Karl, 2026-12-06). */
export function takesWithShare(takes: number, way: number): string {
  const t0 = Math.max(0, takes), shown = dollars(t0);
  if (!(t0 > 0 && way > 0)) return shown;
  const pct = Math.round(t0 / way * 100);
  return pct > 0 ? `${shown} (${pct}%)` : `${shown} (<1%)`;
}

export function probeBoxLines(f: ProbeFacts, o: { detail?: number; whose?: string | null } = {}): InfoLine[] {
  const way = Math.max(0, f.way), waySplit = f.parts ? partsOnTheWay(f.parts, f.price, f.at) : null, sells = f.kind === 'takes' ? f.side === 'short' : f.side === 'long';
  const detail = o.detail ?? 0, title = sideTitle(f.kind, f.side);
  const lines: InfoLine[] = [
    // In the colour it is drawn in: what sells in the falling colour (take profits of longs, above), what buys in the rising one.
    o.whose ? { text: `${title}\u00a0·\u00a0${o.whose}`, color: sells ? 'sell' : 'buy', bold: true, wrap: true } : { text: title, color: sells ? 'sell' : 'buy', bold: true },
    ...(detail < 2 ? [{ label: t('Distance'), text: distanceText(f.at, f.price) } satisfies InfoLine] : []),
    { label: t('If price gets here'), text: dollars(way), bold: true },
    ...(waySplit ? [{ text: splitText(waySplit, way), color: 'muted', wrap: true } satisfies InfoLine] : []),
    // The take profits on the way, in the colour of what they do: sells above the price, buys below (the other way round from the levels).
    ...(typeof f.takes === 'number' ? [{ label: t('Take profits'), text: detail === 0 ? takesWithShare(f.takes, way) : dollars(Math.max(0, f.takes)), color: f.side === 'short' ? 'sell' : 'buy' } satisfies InfoLine] : []),
  ];
  if (detail < 3) {
    lines.push({ label: t('At this level'), text: dollars(f.level) });
    if (f.parts && f.level > 0) lines.push({ text: splitText(partsBetween(f.parts, f.side, f.lo, f.hi), f.level), color: 'muted', wrap: true });
  }
  if (detail > 0) return lines;
  const basis = f.total ?? f.level;
  if (f.kind === 'liq') {
    if (f.positions > 0) lines.push(...liqWalletLines(f.positions, f.top, basis, f.share));
  } else {
    if (f.positions > 0) lines.push({ label: countLabel(f.kind), text: String(f.positions) });
    if (f.top > 0 && basis > 0) lines.push({ label: topLabel(f.kind), text: dollars(f.top) });
  }
  lines.push({ label: t('Same distance, other side'), text: dollars(Math.max(0, f.other)), color: sells ? 'buy' : 'sell' });
  return lines;
}

/**
 * The phone Liq tab's box over two or three columns (Sol, review 2026-11-29: a box per column, or every figure under one another, did not fit
 * a phone's ladder): the side and the distance once, then one row per column under a header, what goes on the way to the finger's price
 * and what sits at that level, and the take profits on the way where a column shows them; a column that reads nothing says a dash. The
 * title names what the columns hold where they all hold the same (liquidations and stops added up, say); where they differ (a group whose
 * stops are not on the server draws its liquidations alone), the side alone, and each such row says its own kind (`byKind`: the columns are
 * the kinds, Liquidations | Stops, and their names say it already). `detail`: 0 every figure; 1 without what sits at the level; 2 what goes on
 * the way there alone (a ladder too narrow or too short for the whole table: Sol, review 2026-11-29).
 */
export function probeColumnsLines(cols: readonly { name: string; facts: ProbeFacts | null }[], byKind = false, detail = 0): InfoLine[] {
  const f = cols.find(c => c.facts)?.facts;
  if (!f) return [];
  const same = cols.every(c => !c.facts || c.facts.kind === f.kind), sells = f.kind === 'takes' ? f.side === 'short' : f.side === 'long', dash = '–';
  const takes = detail < 2 && cols.some(c => typeof c.facts?.takes === 'number'), here = detail < 1;
  const money = (v: number | null | undefined): string => typeof v === 'number' ? dollars(Math.max(0, v)) : dash;
  // Each column's figures, padded on the left to its widest with figure spaces, so the figures stand in right-aligned columns.
  // At full detail (detail === 0), include each column's TP-to-liq share ("1.14K (12%)"); drop the share when tight (detail >= 1).
  const tpCell = (x: ProbeFacts): string => typeof x.takes === 'number' ? (detail === 0 ? takesWithShare(x.takes, Math.max(0, x.way)) : money(x.takes)) : dash;
  const figures = cols.map(c => c.facts ? [money(c.facts.way), ...(here ? [money(c.facts.level)] : []), ...(takes ? [tpCell(c.facts)] : [])] : null);
  const widths = [0, 1, 2].map(i => Math.max(0, ...figures.map(f => f?.[i]?.length ?? 0)));
  const padded = (f: string[] | null): string => f ? f.map((x, i) => '\u2007'.repeat(Math.max(0, widths[i]! - x.length)) + x).join(' · ') : dash;
  const title = same ? sideTitle(f.kind, f.side) : f.side === 'long' ? t('Longs') : t('Shorts');
  return [
    { text: title, color: sells ? 'sell' : 'buy', bold: true },
    { label: t('Distance'), text: distanceText(f.at, f.price) },
    { label: '', text: [t('To price'), ...(here ? [t('Here')] : []), ...(takes ? [t('TP')] : [])].join(' · '), color: 'muted', rule: true },
    ...cols.map(c => {
      const x = c.facts, label = x && !same && !byKind ? `${c.name} · ${countKind(x.kind)}` : c.name;
      return { label, text: padded(figures[cols.indexOf(c)]!), bold: true } satisfies InfoLine;
    }),
  ];
}
/** A kind in a word, for a row of the columns' box that holds another than the rest. */
const countKind = (kind: LevelsKind): string => kind === 'liq' ? t('Liq') : kind === 'stops' ? t('Stops') : kind === 'takes' ? t('TP') : t('Liq + stops');
