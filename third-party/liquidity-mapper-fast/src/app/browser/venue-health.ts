import { currentTrade } from '../../../../../shared/terminal-feed.ts';
import type { VenueStatus } from '../../shared/engine.ts';
import { venueOfInstrument } from '../../shared/families.ts';
import type { TickMessage, VenueEntry } from '../source.ts';
import type { CandleRow } from '../types.ts';
import type { LevelsFrame } from '../wire.ts';

const WAIT_MS = 12_000;

export function validCandle(row: CandleRow): boolean {
  const [at, open, high, low, close, volume] = row;
  return Number.isSafeInteger(at) && at > 0 && [open, high, low, close, volume].every(Number.isFinite) &&
    low > 0 && low <= Math.min(open, close) && high >= Math.max(open, close) && volume >= 0;
}

export function ownCandles(rows: CandleRow[], step: number, now: number): CandleRow[] {
  const bars = new Map<number, CandleRow>();
  for (const row of rows) if (validCandle(row) && row[0] <= now && row[0] % step === 0) bars.set(row[0], row);
  return [...bars.values()].sort((a, b) => a[0] - b[0]).slice(-500);
}

export const selectedVenue = (entries: readonly VenueEntry[], instrument: string) =>
  entries.find(entry => entry.selected && entry.id === venueOfInstrument(instrument));

// The worker can be healthy with no working exchanges. Never extend a quote's
// lifetime on another market's tick, a REST response, or a cached book.
export class VenueHealth {
  private since = new Map<string, number>();
  private stopped = new Map<string, number>();
  private down = new Set<string>();
  private online = new Set<string>();

  live(id: string, received?: number): boolean {
    const venue = venueOfInstrument(id);
    return this.online.has(venue) && (received === undefined || received > (this.stopped.get(venue) ?? 0));
  }

  refresh(venues: VenueStatus[], levels: LevelsFrame | null, tick: TickMessage | null, now: number, offline: boolean) {
    this.online.clear();
    const active = new Set<string>();
    for (const book of levels?.books ?? []) {
      if (book.timestamp > Math.max(now - WAIT_MS, this.stopped.get(book.venue) ?? 0) && book.timestamp <= now + 100 &&
          book.bids.usd.length && book.asks.usd.length) active.add(book.venue);
    }
    for (const [id, at] of Object.entries(tick?.tradeAt ?? {})) {
      const venue = venueOfInstrument(id), received = tick?.receivedAt?.[id], row = tick?.candles[id];
      if (received && received > (this.stopped.get(venue) ?? 0) && currentTrade(at, received, now) &&
          row && validCandle(row) && row[0] === Math.floor(at / 60_000) * 60_000) active.add(venue);
    }
    return venues.map((v): VenueStatus => {
      const off = !v.selected || !v.listed || v.state === 'off';
      if (off || offline || v.state === 'blocked' || v.state === 'error') {
        // The worker posts the first new book/tick *before* its live status. Keep
        // the cutoff fixed at disconnection, even while other markets keep ticking.
        if (!this.down.has(v.id)) this.stopped.set(v.id, now);
        this.down.add(v.id);
        if (off) this.since.delete(v.id);
        return !off && offline ? { ...v, state: 'error' } : v;
      }
      this.down.delete(v.id);
      if (!this.since.has(v.id)) this.since.set(v.id, now);
      if (v.state === 'live' && active.has(v.id)) {
        this.online.add(v.id);
        return v;
      }
      const waiting = now - this.since.get(v.id)! < WAIT_MS && (this.stopped.get(v.id) ?? 0) < this.since.get(v.id)!;
      return { ...v, state: waiting ? 'connecting' : 'error' };
    });
  }
}
