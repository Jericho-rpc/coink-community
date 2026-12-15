import type { Bounds } from './gl.ts';
import { HEAT_SCALES, type HeatScale } from './scales.ts';

/**
 * Pure decision rules for instant colour-scale preview on the heatmap (`HeatPane`):
 * - which cached scale entry can serve a view without a worker round trip (`scaleViewKey`, `boundsCover`, `cachedForView`)
 * - pruning stale entries when the view changes or when the Heatmap panel closes / idles (`pruneScaleCache`, `keepOnlyScale`)
 * - which uncached scale to warm next in the background (`nextScaleToWarm`)
 * - how to route an arriving raster answer so warm rasters and late preview answers never clobber the active picture or Classic baseline (`routeRasterAnswer`).
 */

/** Free non-drawn cached scales after one minute without a preview or warm trigger. */
export const PREVIEW_CACHE_IDLE_MS = 60_000;

/** Why a raster was requested: to draw the active (committed or previewed) scale, or to warm an uncached scale in the background. */
export type RasterPurpose = 'draw' | 'warm';

/** Discrete raster inputs shared across colour scales for a view (bounds are checked separately via `boundsCover`). */
export interface ScaleViewInput {
  readonly ids: readonly string[];
  readonly plotW: number;
  readonly plotH: number;
  readonly smooth: boolean;
  readonly coins: boolean;
  readonly lit: number;
}

/** Minimal metadata carried by a cached scale raster for pure lookup, pruning and warming decisions. */
export interface CachedScaleMeta {
  readonly scale: HeatScale;
  readonly viewKey: string;
  readonly bounds: Bounds;
  readonly dataVersion: number;
}

/** View key shared by all three colour scales of one raster setup. */
export function scaleViewKey(input: ScaleViewInput): string {
  return `${input.ids.join(',')}|${input.plotW}x${input.plotH}|${input.smooth ? 's' : 'r'}|${input.coins ? 'coins' : 'usd'}|${input.lit}`;
}

/** Whether a raster covering `cov` serves `view` without needing a pan/zoom re-raster (same rule as `HeatPane.#manageRaster`). */
export function boundsCover(cov: Bounds | null, view: Bounds): boolean {
  if (!cov || !(view.t1 > view.t0) || !(view.p1 > view.p0)) return false;
  if (!(cov.t1 > cov.t0) || !(cov.p1 > cov.p0)) return false;
  return view.t0 >= cov.t0 && view.t1 <= cov.t1 && view.p0 >= cov.p0 && view.p1 <= cov.p1
    && (view.t1 - view.t0) / (cov.t1 - cov.t0) >= 0.55
    && (view.p1 - view.p0) / (cov.p1 - cov.p0) >= 0.55;
}

/** Return the cached entry for `scale` when it matches `viewKey` and still covers `view`, else null. */
export function cachedForView<T extends CachedScaleMeta>(
  cache: ReadonlyMap<HeatScale, T>, scale: HeatScale, viewKey: string, view: Bounds,
): T | null {
  const entry = cache.get(scale);
  if (!entry || entry.viewKey !== viewKey || !boundsCover(entry.bounds, view)) return null;
  return entry;
}

/** Drop every cached scale whose view key changed or whose bounds no longer cover `view`; returns the scales removed. */
export function pruneScaleCache<T extends CachedScaleMeta>(
  cache: Map<HeatScale, T>, viewKey: string, view: Bounds,
): HeatScale[] {
  const removed: HeatScale[] = [];
  for (const [scale, entry] of [...cache]) {
    if (entry.viewKey !== viewKey || !boundsCover(entry.bounds, view)) {
      cache.delete(scale);
      removed.push(scale);
    }
  }
  return removed;
}

/** Drop every cached scale except `keep` (used on Heatmap panel close or idle expiry); returns the scales removed. */
export function keepOnlyScale<T extends CachedScaleMeta>(
  cache: Map<HeatScale, T>, keep: HeatScale | null,
): HeatScale[] {
  const removed: HeatScale[] = [];
  for (const scale of [...cache.keys()]) {
    if (scale !== keep) {
      cache.delete(scale);
      removed.push(scale);
    }
  }
  return removed;
}

export interface WarmPlanInput<T extends CachedScaleMeta = CachedScaleMeta> {
  readonly phone: boolean;
  readonly style: 'size' | 'sides';
  readonly warming: boolean;
  readonly busy: boolean;
  readonly drawnNeedsRaster: boolean;
  readonly committed: HeatScale;
  readonly preview: HeatScale | null;
  readonly viewKey: string;
  readonly view: Bounds;
  readonly dataVersion: number;
  readonly cache: ReadonlyMap<HeatScale, T>;
}

/**
 * Which colour scale to warm in the background next, or null when nothing should be warmed now.
 * Never warms on a phone, under Sides style, while a raster is in flight, or while the active view needs a draw raster.
 * Only scales with nothing cached for the view are warmed, in dropdown order (`HEAT_SCALES`): one cached a few columns ago is swapped in as it
 * is and brought up to date by the pane's own cadence once it is drawn. Warming it again at every new column ran two more rasters behind
 * each live refresh while the panel was open (measured on 8787, 2026-12-10: the worker three times as busy for no visible gain).
 */
export function nextScaleToWarm<T extends CachedScaleMeta>(input: WarmPlanInput<T>): HeatScale | null {
  if (input.phone || input.style !== 'size' || !input.warming || input.busy || input.drawnNeedsRaster) return null;
  const drawn = input.preview ?? input.committed;
  for (const scale of HEAT_SCALES) {
    if (scale === drawn) continue;
    if (!cachedForView(input.cache, scale, input.viewKey, input.view)) return scale;
  }
  return null;
}

export interface RasterAnswerMeta {
  readonly scale: HeatScale;
  readonly purpose: RasterPurpose;
  readonly coins: boolean;
  readonly viewKey: string;
  readonly bounds: Bounds;
}

export interface RasterRouteState {
  readonly coins: boolean;
  readonly style: 'size' | 'sides';
  readonly committed: HeatScale;
  readonly preview: HeatScale | null;
  readonly drawnScale: HeatScale | null;
  readonly viewKey: string;
  readonly view: Bounds;
  /** Whether non-drawn scales should be retained in the cache (true while warming or previewing; false once the panel closed / idled). */
  readonly allowCacheOther: boolean;
}

export interface RasterDecision {
  /** Keep this raster in the per-scale cache (and upload to its background GPU slot if not drawn). */
  readonly cache: boolean;
  /** Present this raster on screen immediately. */
  readonly draw: boolean;
  /** Update the committed Classic colour window from this raster's quantiles (never true for warm or preview answers). */
  readonly updateCommittedBaseline: boolean;
}

/** Decide whether an arriving raster answer is cached, drawn, and allowed to move the committed Classic colour window. */
export function routeRasterAnswer(answer: RasterAnswerMeta, current: RasterRouteState): RasterDecision {
  if (answer.coins !== current.coins) return { cache: false, draw: false, updateCommittedBaseline: false };
  if (current.style !== 'size') {
    if (answer.purpose === 'draw' && answer.scale === 'classic') return { cache: false, draw: true, updateCommittedBaseline: true };
    return { cache: false, draw: false, updateCommittedBaseline: false };
  }
  const matchesView = answer.viewKey !== '' && answer.viewKey === current.viewKey && boundsCover(answer.bounds, current.view);
  if (current.preview !== null) {
    if (answer.scale === current.preview) {
      if (!matchesView) return { cache: false, draw: false, updateCommittedBaseline: false };
      return { cache: true, draw: true, updateCommittedBaseline: false };
    }
    // Late answer for another scale while hovering a different row: never draw it; cache it if it still fits this view.
    return { cache: matchesView && current.allowCacheOther, draw: false, updateCommittedBaseline: false };
  }
  if (answer.purpose === 'warm') {
    // If the user committed this scale while its warm raster was in flight and it is not drawn yet, draw it now.
    if (answer.scale === current.committed && current.drawnScale !== current.committed && matchesView) {
      return { cache: true, draw: true, updateCommittedBaseline: true };
    }
    return { cache: matchesView && current.allowCacheOther, draw: false, updateCommittedBaseline: false };
  }
  // Draw answer while not previewing: only draw if it matches the committed scale (never draw a late preview answer).
  if (answer.scale !== current.committed) {
    return { cache: matchesView && current.allowCacheOther, draw: false, updateCommittedBaseline: false };
  }
  return { cache: matchesView, draw: true, updateCommittedBaseline: true };
}
