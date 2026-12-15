/**
 * Exchanges as families of markets. Binance spot is a venue of its own in the feeds ("binancespot") but one exchange with "binance", and it
 * comes over two feeds (`binance:…:spot` and `binancespot:…`). The page's flow column and Delta pane and the recorder's AI tools
 * (server/v2/mcp-tools.mts) add up one spot and one perpetual market per exchange by this one rule, so no market is counted twice.
 */
export type MarketKind = 'spot' | 'perp';
/** One instrument's flow line in a family: spot or perpetual. */
export interface Lane { id: string; kind: MarketKind }
/** An exchange: its spot and its perpetual market together, as one row of the column. */
export interface Family { key: string; lanes: Lane[] }

/** The exchange a venue belongs to: Binance spot is a venue of its own in the feeds but one row here ("binancespot" and "binance"). */
export const familyKey = (venue: string): string => venue.length > 4 && venue.endsWith('spot') ? venue.slice(0, -4) : venue;
export const venueOfInstrument = (id: string): string => id.split(':')[0] ?? id;

/**
 * Group instruments into families. A family holds at most one spot and one perpetual lane (the first of each kind, in the order given),
 * a market whose kind the market list does not say counts as a perpetual (the exchanges that list only one kind are mostly perps), and
 * families come out in the order they were first met so a stable input gives a stable result.
 */
export function buildFamilies(ids: readonly string[], kindOf: (id: string) => MarketKind | null): Family[] {
  const families = new Map<string, Family>();
  for (const id of ids) {
    const key = familyKey(venueOfInstrument(id)), kind: MarketKind = kindOf(id) === 'spot' ? 'spot' : 'perp';
    let family = families.get(key); if (!family) { family = { key, lanes: [] }; families.set(key, family); }
    if (!family.lanes.some(lane => lane.kind === kind)) family.lanes.push({ id, kind });
  }
  return [...families.values()];
}
