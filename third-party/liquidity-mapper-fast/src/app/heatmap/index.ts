/**
 * Standalone heatmap renderer and colour-window helpers (`src/app/heatmap/`).
 * Free of app state, theme chrome, and i18n: feed any interleaved `[bid, ask]` `Float32Array`
 * grid (row 0 = lowest price) and viewport `Bounds` to `heatRenderer(canvas)`.
 */
export { HeatGL, type Bounds, type HeatRenderer, type HeatStyle } from './gl.ts';
export { HeatCanvas, cellColours, heatPlacement, heatRenderer, shade } from './canvas.ts';
export { buildLut, stopsFor, type HeatStyleId, type Stop } from './ramp.ts';
export {
  BLEND_MS, CONTRAST, SETTLE_MS,
  baselineFor, baselineInUnits, clampContrast, colourWindow, heldInUnits, nextBaseline,
  type Baseline, type HeldWindow, type SizeWindow,
} from './window.ts';
export { gridInCoins, gridRowPrice, rasterFloor } from './coins.ts';
