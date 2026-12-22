import { type FlowMinuteRow, type FlowMinutesFrame, type FlowMinutesSeries } from '../../shared/flow.ts';
import { decodeHour, HOUR_MS, readLatest, type HistoryLatest } from './history-import.ts';

const MINUTE = 60_000;
const MAX_HOURS = 48;
const hourOf = (value: number | null) => typeof value === 'number' && Number.isSafeInteger(value) && value % HOUR_MS === 0 ? value : null;
type Tuple = [buy: number, sell: number, px: number, lo: number, hi: number];

function totals(row: FlowMinuteRow): Tuple {
  let buy = 0, sell = 0, px = 0, lo = Infinity, hi = -Infinity;
  for (let i = 0; i < 60; i++) {
    buy += row.buy[i]!; sell += row.sell[i]!;
    const delta = buy - sell;
    lo = Math.min(lo, delta); hi = Math.max(hi, delta);
    if (row.px?.[i]) px = row.px[i]!;
  }
  return [buy, sell, px, lo, hi];
}

/** Fetch only public hours that intersect a requested view, and keep only the minute totals. */
export class PublicFlowArchive {
  #hours = new Map<number, Promise<Map<string, Map<number, Tuple>>>>();
  #manifest?: { at: number; data: HistoryLatest };
  constructor(private readonly base: string, private readonly http: typeof fetch = (input, init) => globalThis.fetch(input, init)) {}

  async merge(ids: string[], local: FlowMinutesFrame): Promise<FlowMinutesFrame> {
    const now = Date.now(), end = Math.min(local.to, Math.ceil(now / MINUTE) * MINUTE);
    const from = Math.max(local.from, Math.floor(now / HOUR_MS) * HOUR_MS - MAX_HOURS * HOUR_MS);
    const data = this.#manifest && now - this.#manifest.at < 60_000 ? this.#manifest.data : (await readLatest(this.base, { fetcher: this.http })).latest;
    if (!data) throw new Error('Public flow history is temporarily unavailable');
    this.#manifest = { at: this.#manifest?.data === data ? this.#manifest.at : now, data };
    const first = hourOf(data.first), last = hourOf(data.last);
    if (first === null || last === null || end <= from) return local;
    const startHour = Math.max(first, Math.floor(from / HOUR_MS) * HOUR_MS);
    // Only sealed hours are cached or requested here; the ordinary recording loads the current hour.
    const endHour = Math.min(last, Math.floor((end - 1) / HOUR_MS) * HOUR_MS, Math.floor(now / HOUR_MS) * HOUR_MS - HOUR_MS);
    if (endHour < startHour) return local;
    const rows = new Map(ids.map(id => [id, new Map<number, Tuple>()]));
    const put = (id: string, t: number, v: Tuple) => {
      const into = rows.get(id);
      if (!into || t < from || t >= end) return;
      const old = into.get(t);
      if (!old || v[0] + v[1] >= old[0] + old[1]) into.set(t, v);
    };
    let next = endHour;
    let failure: unknown;
    await Promise.all(Array.from({ length: Math.min(4, Math.floor((endHour - startHour) / HOUR_MS) + 1) }, async () => {
      for (;;) {
        const hour = next; next -= HOUR_MS;
        if (hour < startHour) return;
        try {
          const file = await this.#hour(hour);
          for (const id of ids) for (const [t, v] of file.get(id) ?? []) put(id, t, v);
        } catch (error) { failure ??= error; return; }
      }
    }));
    // A failed hour must remain eligible for a retry, rather than being cached as a quiet market.
    if (failure) throw failure;
    for (const s of local.instruments) for (let i = 0; i < s.buy.length; i++) {
      if (s.buy[i]! + s.sell[i]! > 0) put(s.id, s.t0 + i * MINUTE, [s.buy[i]!, s.sell[i]!, s.px[i]!, s.lo[i]!, s.hi[i]!]);
    }
    const instruments: FlowMinutesSeries[] = [];
    for (const [id, minutes] of rows) {
      if (!minutes.size) continue;
      const t0 = Math.min(...minutes.keys()), length = Math.ceil((end - t0) / MINUTE);
      const [buy, sell, px, lo, hi] = Array.from({ length: 5 }, () => new Float32Array(length)) as [Float32Array, Float32Array, Float32Array, Float32Array, Float32Array];
      for (const [time, row] of minutes) { const at = (time - t0) / MINUTE; [buy[at], sell[at], px[at], lo[at], hi[at]] = row; }
      instruments.push({ id, t0, buy, sell, px, lo, hi });
    }
    return { from: Math.max(from, first), to: end, instruments };
  }

  #hour(hour: number): Promise<Map<string, Map<number, Tuple>>> {
    const existing = this.#hours.get(hour);
    if (existing) return existing;
    const pending = (async () => {
      const response = await this.http(this.base + '/m1/' + String(hour).padStart(13, '0') + '.bin', { signal: AbortSignal.timeout(12_000) });
      if (response.status === 404) { await response.body?.cancel(); return new Map(); }
      if (!response.ok) { await response.body?.cancel(); throw new Error('Public flow hour unavailable'); }
      const file = decodeHour(await response.arrayBuffer(), Infinity, true);
      if (!file || file.hour !== hour) throw new Error('Unrecognised public flow hour');
      const output = new Map<string, Map<number, Tuple>>();
      for (const row of file.rows.flow) {
        if (row.t < hour || row.t >= hour + HOUR_MS) continue;
        let minutes = output.get(row.inst);
        if (!minutes) output.set(row.inst, minutes = new Map());
        minutes.set(row.t, totals(row));
      }
      return output;
    })().catch(error => { this.#hours.delete(hour); throw error; });
    this.#hours.set(hour, pending);
    if (this.#hours.size > MAX_HOURS + 1) this.#hours.delete(this.#hours.keys().next().value!);
    return pending;
  }
}
