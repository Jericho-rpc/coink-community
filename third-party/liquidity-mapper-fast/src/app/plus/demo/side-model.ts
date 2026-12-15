/**
 * What the side-by-side picture (side.ts) draws: made-up liquidation levels in coins, a row at a time from the price outwards, for the traders in
 * profit and the traders at a loss, who add up to everyone. Made to show what side by side is for: the two are exposed at different prices. Pure.
 */
export type SideGroup = 'all' | 'profitable' | 'losing';
/** A view of the picture: everyone alone (where it starts), or one of the Liq tab's four side-by-side views. */
export type SideView = 'all' | 'groups' | 'groupsLosing' | 'pnl' | 'cohorts';
export const SIDE_VIEWS: readonly { view: Exclude<SideView, 'all'>; groups: readonly SideGroup[] }[] = [
  { view: 'groups', groups: ['all', 'profitable'] }, { view: 'groupsLosing', groups: ['all', 'losing'] },
  { view: 'pnl', groups: ['profitable', 'losing'] }, { view: 'cohorts', groups: ['all', 'profitable', 'losing'] },
];

const PARTS = {
  up: { profitable: [0, 1, 1, 2, 1, 2, 3, 4, 3, 7, 5, 24, 9, 6], losing: [1, 3, 6, 5, 11, 38, 14, 9, 12, 6, 8, 4, 7, 5] },
  down: { profitable: [0, 0, 1, 2, 1, 3, 2, 4, 6, 5, 31, 12, 8, 4], losing: [2, 5, 9, 14, 52, 21, 12, 17, 8, 11, 6, 4, 7, 5] },
} as const;
/** The rows marked through every column, from the price outwards: where the traders at a loss are, then where those in profit are. */
const MARKED = { up: 5, down: 10 } as const;

/** A row: its place on the picture, its side of the price, its coins, and whether it is one of the marked ones. */
export interface SideRow { y0: number; y1: number; up: boolean; coins: number; marked: boolean }
export interface SideModel { price: number; /** The largest row and the largest running total of any column: one scale for all. */ row: number; total: number; groups: { group: SideGroup; rows: SideRow[] }[] }
/** The three groups' rows on a picture `height` high, each side's from the price outwards. */
export function sideModel(height: number): SideModel {
  const n = PARTS.up.losing.length, price = height / 2, h = height / (2 * n + 1);
  let row = 1, total = 1;
  const groups = (['all', 'profitable', 'losing'] as const).map(group => {
    const rows = (['up', 'down'] as const).flatMap(side => {
      const p = PARTS[side], up = side === 'up';
      let sum = 0;
      const out = p.losing.map((losing, i): SideRow => {
        const coins = group === 'all' ? losing + p.profitable[i]! : group === 'losing' ? losing : p.profitable[i]!, near = price + (up ? -1 : 1) * h * (i + 0.5), far = near + (up ? -h : h);
        sum += coins; row = Math.max(row, coins);
        return { y0: Math.min(near, far), y1: Math.max(near, far), up, coins, marked: i === MARKED[side] };
      });
      total = Math.max(total, sum);
      return out;
    });
    return { group, rows };
  });
  return { price, row, total, groups };
}
