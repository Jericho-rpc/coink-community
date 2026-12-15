// TypeScript adaptation of Flowsurface's eval_anchored_vwap and anchored_start,
// indicator-engine/src/intrinsic.rs @ 9b4a79fc827454598037c982be064e0cd1e5319b (Apache-2.0).
// Changes: one call site per instance, UTC seconds, typed arguments and null for Na.
// Coink's calendar helpers implement the same UTC midnight / Monday / first-of-month boundaries.
import { floorCandleTime } from '../../shared/market-intervals';

export type Anchor = '1d'|'1w'|'1M';

export class AnchoredVwap {
  private anchor = 0;
  private priceVolume = 0;
  private volume = 0;

  constructor(private readonly period: Anchor) {}

  update(time: number, source: number | null, volume: number | null): number | null {
    const anchor = floorCandleTime(time, this.period);
    if (this.anchor !== anchor) {
      this.anchor = anchor;
      this.priceVolume = 0;
      this.volume = 0;
    }
    if (source !== null && volume !== null) {
      const nextPriceVolume = this.priceVolume + source * volume;
      const nextVolume = this.volume + volume;
      if (!Number.isFinite(nextPriceVolume) || !Number.isFinite(nextVolume)) return null;
      this.priceVolume = nextPriceVolume;
      this.volume = nextVolume;
    }
    const value = this.priceVolume / this.volume;
    return this.volume > Number.EPSILON && Number.isFinite(value) ? value : null;
  }
}
